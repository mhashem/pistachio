import { createAnthropic } from '@ai-sdk/anthropic';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { createVertex } from '@ai-sdk/google-vertex';
import { createOpenAI } from '@ai-sdk/openai';
import {
  generateId,
  wrapLanguageModel,
  type LanguageModel,
  type LanguageModelMiddleware,
} from 'ai';
import { createOllama } from 'ollama-ai-provider-v2';

export type ProviderName = 'claude' | 'openai' | 'gemini' | 'ollama';

export interface ModelConfig {
  provider: ProviderName;
  model?: string;
  apiKey?: string;
  ollamaHost?: string;
  gemini?: {
    baseURL?: string;
    project?: string;
    location?: string;
    tokenUrl?: string;
    clientId?: string;
    clientSecret?: string;
  };
}

export const DEFAULT_MODELS: Record<ProviderName, string> = {
  claude: 'claude-sonnet-4-6',
  openai: 'gpt-4o',
  gemini: 'gemini-3.8-flash',
  ollama: 'qwen3-coder:30b',
};

/** Context window per provider, for compaction. Ollama's is what we send as num_ctx. */
export function contextWindow(provider: ProviderName): number {
  if (provider === 'ollama') return Number(process.env.OLLAMA_CONTEXT_LENGTH) || 32_768;
  return { claude: 200_000, openai: 128_000, gemini: 1_000_000 }[provider];
}

export function createModel(cfg: ModelConfig): LanguageModel {
  const model = cfg.model || DEFAULT_MODELS[cfg.provider];
  switch (cfg.provider) {
    case 'claude':
      return wrapLanguageModel({
        model: createAnthropic({ apiKey: cfg.apiKey })(model),
        middleware: anthropicCache,
      });
    case 'openai':
      return createOpenAI({ apiKey: cfg.apiKey })(model);
    case 'ollama': {
      const ollama = createOllama({
        baseURL: ollamaApiBase(cfg.ollamaHost),
        fetch: surfaceOllamaErrors(),
      });
      return wrapLanguageModel({ model: ollama(model), middleware: ollamaMiddleware });
    }
    case 'gemini': {
      // An API key means the Gemini Developer API; otherwise Vertex AI behind OAuth2 (enterprise proxy).
      if (cfg.apiKey) return createGoogleGenerativeAI({ apiKey: cfg.apiKey })(model);
      const g = cfg.gemini ?? {};
      if (!g.tokenUrl || !g.clientId || !g.clientSecret) {
        throw new Error(
          'Gemini needs GEMINI_API_KEY, or GEMINI_OAUTH2_TOKEN_URL, GEMINI_OAUTH2_CLIENT_ID and GEMINI_OAUTH2_CLIENT_SECRET for Vertex AI',
        );
      }
      const token = oauthToken(g.tokenUrl, g.clientId, g.clientSecret);
      const authFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const headers = new Headers(init?.headers);
        headers.delete('x-goog-api-key');
        headers.set('Authorization', `Bearer ${await token()}`);
        return fetch(input, { ...init, headers });
      }) as typeof fetch;
      return createVertex({
        project: g.project ?? 'custom',
        location: g.location ?? 'custom',
        baseURL: g.baseURL,
        fetch: authFetch,
        // Keep google-auth-library from looking for ADC; auth is the bearer token above.
        googleAuthOptions: {
          authClient: {
            getAccessToken: async () => ({ token: 'unused' }),
            getRequestHeaders: async () => ({}),
          } as any,
        },
      })(model);
    }
    default:
      throw new Error(`Unknown provider "${cfg.provider}" (claude, openai, gemini, ollama)`);
  }
}

/** Ollama runs local models at 4,096 tokens of context unless num_ctx is sent with each request. */
export function providerOptions(cfg: ModelConfig) {
  const model = cfg.model || DEFAULT_MODELS[cfg.provider];
  if (cfg.provider !== 'ollama' || model.endsWith('-cloud')) return undefined;
  return { ollama: { options: { num_ctx: contextWindow('ollama') } } };
}

/** OAuth2 client_credentials, cached until a minute before expiry; concurrent callers share one fetch. */
function oauthToken(tokenUrl: string, clientId: string, clientSecret: string) {
  let cached: { token: string; expiresAt: number } | undefined;
  let inflight: Promise<string> | undefined;
  return async (): Promise<string> => {
    if (cached && Date.now() < cached.expiresAt) return cached.token;
    inflight ??= (async () => {
      const res = await fetch(tokenUrl, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: 'grant_type=client_credentials',
      });
      if (!res.ok)
        throw new Error(
          `OAuth2 token fetch failed: ${res.status} ${await res.text().catch(() => '')}`,
        );
      const data = (await res.json()) as { access_token?: string; expires_in?: number };
      if (!data.access_token) throw new Error('OAuth2 token response has no access_token');
      cached = {
        token: data.access_token,
        expiresAt: Date.now() + (data.expires_in ?? 3600) * 1000 - 60_000,
      };
      return cached.token;
    })().finally(() => (inflight = undefined));
    return inflight;
  };
}

// ── Anthropic: prompt caching ─────────────────────────────────────────────────

const ephemeral = { anthropic: { cacheControl: { type: 'ephemeral' } } };

/** Caches the system prompt and the conversation up to the last message (Anthropic allows 4 breakpoints). */
export const anthropicCache: LanguageModelMiddleware = {
  specificationVersion: 'v3',
  async transformParams({ params }) {
    const prompt = params.prompt.map((m, i) =>
      m.role === 'system' || i === params.prompt.length - 1
        ? { ...m, providerOptions: { ...m.providerOptions, ...ephemeral } }
        : m,
    ) as typeof params.prompt;
    return { ...params, prompt };
  },
};

// ── Ollama quirks ─────────────────────────────────────────────────────────────

/** Ollama's HTTP API lives under /api; accepts "127.0.0.1:11434", "http://host:11434" or ".../api". */
export function ollamaApiBase(host = 'http://127.0.0.1:11434'): string {
  const url = (host.includes('://') ? host : `http://${host}`).replace(/\/+$/, '');
  return url.endsWith('/api') ? url : `${url}/api`;
}

/**
 * ollama-ai-provider-v2 drops `{"error": …}` lines Ollama sends mid-stream, so the step ends
 * without saying why. Rewrite such a line into a final chunk whose text shows the error.
 */
export const surfaceOllamaErrors = (baseFetch: typeof fetch = fetch): typeof fetch =>
  (async (input: RequestInfo | URL, init?: RequestInit) => {
    const response = await baseFetch(input, init);
    if (!response.ok || !response.body) return response;
    const decoder = new TextDecoder();
    const encoder = new TextEncoder();
    let buffer = '';
    const rewrite = (line: string): string => {
      let error: unknown;
      try {
        const v = JSON.parse(line);
        if (!('message' in v)) error = v?.error;
      } catch {
        // not JSON
      }
      if (typeof error !== 'string') return line;
      const done = {
        model: '',
        created_at: new Date().toISOString(),
        done: true,
        done_reason: 'stop',
      };
      return `${JSON.stringify({ ...done, message: { role: 'assistant', content: `\n\n[Ollama error: ${error}]` } })}\n`;
    };
    const body = response.body.pipeThrough(
      new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
          const lines = (buffer + decoder.decode(chunk, { stream: true })).split('\n');
          buffer = lines.pop() ?? '';
          for (const line of lines) controller.enqueue(encoder.encode(rewrite(`${line}\n`)));
        },
        flush(controller) {
          if (buffer) controller.enqueue(encoder.encode(rewrite(buffer)));
        },
      }),
    );
    return new Response(body, {
      status: response.status,
      statusText: response.statusText,
      headers: response.headers,
    });
  }) as typeof fetch;

/**
 * qwen3-coder sometimes writes a tool call as text (`<function=read><parameter=path>a.ts</parameter></function>`)
 * without the wrapper Ollama parses, so no call happens. Returns those calls to known tools.
 * ponytail: qwen3-coder's XML format only; add others when a model needs it.
 */
export function toolCallsInText(
  text: string,
  toolNames: string[],
): { toolName: string; input: string }[] {
  const calls: { toolName: string; input: string }[] = [];
  for (const [, toolName, body] of text.matchAll(/<function=([\w-]+)>([\s\S]*?)<\/function>/g)) {
    if (!toolNames.includes(toolName)) continue;
    const input: Record<string, string> = {};
    for (const [, key, value] of body.matchAll(
      /<parameter=([\w-]+)>\n?([\s\S]*?)\n?<\/parameter>/g,
    ))
      input[key] = value;
    calls.push({ toolName, input: JSON.stringify(input) });
  }
  return calls;
}

type StreamPart =
  Awaited<
    ReturnType<NonNullable<LanguageModelMiddleware['wrapStream']>>
  >['stream'] extends ReadableStream<infer P>
    ? P
    : never;

/**
 * - ollama-ai-provider-v2 closes the text part on Ollama's final chunk and only then emits that
 *   chunk's text; the AI SDK rejects the late delta. End parts are held until `finish`.
 * - A step with no tool calls whose text holds some (toolCallsInText) gets them as real calls.
 */
export const ollamaMiddleware: LanguageModelMiddleware = {
  specificationVersion: 'v3',
  async wrapGenerate({ doGenerate, params }) {
    const result = await doGenerate();
    if (result.content.some((c) => c.type === 'tool-call')) return result;
    const text = result.content.map((c) => (c.type === 'text' ? c.text : '')).join('');
    const calls = toolCallsInText(
      text,
      (params.tools ?? []).map((t) => t.name),
    );
    if (calls.length === 0) return result;
    return {
      ...result,
      content: [
        ...result.content,
        ...calls.map((c) => ({ type: 'tool-call' as const, toolCallId: generateId(), ...c })),
      ],
      finishReason: { ...result.finishReason, unified: 'tool-calls' as const },
    };
  },
  async wrapStream({ doStream, params }) {
    const { stream, ...rest } = await doStream();
    const held: StreamPart[] = [];
    let text = '';
    let sawToolCall = false;
    return {
      ...rest,
      stream: stream.pipeThrough(
        new TransformStream<StreamPart, StreamPart>({
          transform(part, controller) {
            if (part.type === 'text-end' || part.type === 'reasoning-end')
              return void held.push(part);
            if (part.type === 'text-delta') text += part.delta;
            if (part.type === 'tool-call') sawToolCall = true;
            if (part.type === 'finish') {
              held.splice(0).forEach((p) => controller.enqueue(p));
              const calls = sawToolCall
                ? []
                : toolCallsInText(
                    text,
                    (params.tools ?? []).map((t) => t.name),
                  );
              for (const c of calls)
                controller.enqueue({ type: 'tool-call', toolCallId: generateId(), ...c });
              if (calls.length > 0)
                part = { ...part, finishReason: { ...part.finishReason, unified: 'tool-calls' } };
            }
            controller.enqueue(part);
          },
          flush(controller) {
            held.splice(0).forEach((p) => controller.enqueue(p));
          },
        }),
      ),
    };
  },
};
