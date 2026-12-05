import { createOllama } from 'ollama-ai-provider-v2';
import type { LanguageModel } from 'ai';

/**
 * Ollama's HTTP API lives under /api. Accepts OLLAMA_HOST-style values ("127.0.0.1:11434",
 * "http://localhost:11434") as well as full ".../api" URLs.
 * ponytail: a bare host without a port is not defaulted to :11434; add it if that shows up.
 */
export function ollamaApiBase(host = 'http://127.0.0.1:11434'): string {
  const url = (host.includes('://') ? host : `http://${host}`).replace(/\/+$/, '');
  return url.endsWith('/api') ? url : `${url}/api`;
}

/** The message of an `{"error": "…"}` line, which Ollama sends when it fails mid-stream. */
function ollamaError(line: string): string | undefined {
  try {
    const value = JSON.parse(line);
    return typeof value?.error === 'string' && !('message' in value) ? value.error : undefined;
  } catch {
    return undefined;
  }
}

/**
 * ollama-ai-provider-v2 drops `{"error": …}` lines (with a console warning printed over the UI)
 * and the step just ends without saying why, e.g. when Ollama can't parse a tool call. This
 * fetch turns such a line into a final chunk whose text shows the error. (Failing the stream
 * instead crashes the process: the rejection goes unhandled inside the provider/SDK.)
 */
export const surfaceOllamaErrors = (baseFetch: typeof fetch = fetch): typeof fetch =>
  (async (input: RequestInfo | URL, init?: RequestInit) => {
    const response = await baseFetch(input, init);
    if (!response.ok || !response.body) return response;
    const decoder = new TextDecoder();
    const encoder = new TextEncoder();
    let buffer = '';
    const rewrite = (line: string): string => {
      const error = ollamaError(line);
      if (!error) return line;
      return `${JSON.stringify({
        model: '',
        created_at: new Date().toISOString(),
        done: true,
        done_reason: 'stop',
        message: { role: 'assistant', content: `\n\n[Ollama error: ${error}]` },
      })}\n`;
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
 * Creates an Ollama language model.
 * Defaults to 'llama3.2' on the local Ollama server if not provided.
 */
export function createOllamaModel(model: string = 'llama3.2', baseURL?: string): LanguageModel {
  const ollama = createOllama({
    baseURL: ollamaApiBase(baseURL || undefined),
    fetch: surfaceOllamaErrors(),
  });

  return ollama(model) as any;
}
