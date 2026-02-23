import Conf from 'conf';

interface SandboxConfigSchema {
  enabled: boolean;
  allowNetwork: boolean;
  additionalReadPaths: string[];
  additionalWritePaths: string[];
  destructivePatterns: string[];
}

interface ConfigSchema {
  apiKey?: string;
  model: string;
  provider: string;
  theme: 'dark' | 'light';
  autoConfirmTools: boolean;
  allowInsecureTLS: boolean;
  proxy?: string;
  ollamaHost: string;
  maxSteps: number;
  /** Per-model LLM option overrides keyed by sanitized model ID (dashes → underscores). */
  modelOverrides: Record<
    string,
    { temperature?: number; topP?: number; topK?: number; maxOutputTokens?: number }
  >;
  /** OS-level sandboxing and destructive command detection. */
  sandbox: SandboxConfigSchema;
  /** Gemini authentication mode: 'apiKey' (default) or 'bearer' for enterprise Apigee proxies. */
  geminiAuthMode: 'apiKey' | 'bearer';
  /** Whether to use streaming (SSE) responses. Set to false for enterprise proxies that block streaming. */
  streaming: boolean;
  /**
   * Gemini safety settings — controls content filtering thresholds.
   * Array of { category, threshold } objects matching the Gemini API spec.
   */
  geminiSafetySettings: Array<{
    category: string;
    threshold: string;
  }>;
  /**
   * Gemini thinking/reasoning configuration for models that support extended thinking.
   * - thinkingBudget: Max tokens allocated for thinking (Gemini 2.5 models)
   * - thinkingLevel: Preset level ('minimal' | 'low' | 'medium' | 'high') (Gemini 3.x models)
   * - includeThoughts: Whether to return reasoning summaries in the response
   */
  geminiThinkingConfig: {
    thinkingBudget?: number;
    thinkingLevel?: 'minimal' | 'low' | 'medium' | 'high';
    includeThoughts?: boolean;
  };
  /** Whether to enable structured JSON output for Gemini. Default: true. */
  geminiStructuredOutputs: boolean;
  /** OAuth2 client_credentials config for Gemini enterprise proxy authentication. */
  geminiOAuth2?: {
    tokenUrl: string;
    clientId: string;
    clientSecret: string;
  };
  /** Complete URL override for Gemini — bypasses SDK URL construction (e.g. Apigee proxy). */
  geminiFullUrl?: string;
}

const schema: any = {
  apiKey: {
    type: 'string',
  },
  model: {
    type: 'string',
    default: 'gemini-2.5-flash',
  },
  provider: {
    type: 'string',
    default: 'gemini',
  },
  theme: {
    type: 'string',
    enum: ['dark', 'light'],
    default: 'dark',
  },
  autoConfirmTools: {
    type: 'boolean',
    default: false,
  },
  allowInsecureTLS: {
    type: 'boolean',
    default: false,
  },
  proxy: {
    type: 'string',
  },
  ollamaHost: {
    type: 'string',
    default: 'http://localhost:11434/api',
  },
  maxSteps: {
    type: 'number',
    default: 25,
  },
  modelOverrides: {
    type: 'object',
    default: {},
  },
  sandbox: {
    type: 'object',
    default: {
      enabled: false,
      allowNetwork: false,
      additionalReadPaths: [],
      additionalWritePaths: [],
      destructivePatterns: [],
    },
    properties: {
      enabled: { type: 'boolean', default: false },
      allowNetwork: { type: 'boolean', default: false },
      additionalReadPaths: { type: 'array', default: [], items: { type: 'string' } },
      additionalWritePaths: { type: 'array', default: [], items: { type: 'string' } },
      destructivePatterns: { type: 'array', default: [], items: { type: 'string' } },
    },
  },
  geminiAuthMode: {
    type: 'string',
    enum: ['apiKey', 'bearer'],
    default: 'apiKey',
  },
  streaming: {
    type: 'boolean',
    default: false,
  },
  geminiSafetySettings: {
    type: 'array',
    default: [],
    items: {
      type: 'object',
      properties: {
        category: { type: 'string' },
        threshold: { type: 'string' },
      },
    },
  },
  geminiThinkingConfig: {
    type: 'object',
    default: {},
    properties: {
      thinkingBudget: { type: 'number' },
      thinkingLevel: { type: 'string', enum: ['minimal', 'low', 'medium', 'high'] },
      includeThoughts: { type: 'boolean' },
    },
  },
  geminiStructuredOutputs: {
    type: 'boolean',
    default: true,
  },
  geminiOAuth2: {
    type: 'object',
    properties: {
      tokenUrl: { type: 'string' },
      clientId: { type: 'string' },
      clientSecret: { type: 'string' },
    },
  },
  geminiFullUrl: {
    type: 'string',
  },
};

export const config = new Conf<ConfigSchema>({
  projectName: 'pistachio',
  projectVersion: '1.0.0',
  schema,
  // Migrate stored maxSteps from old default (10) to new default (25).
  // conf persists schema defaults on first write — existing users won't
  // pick up the new default without this migration.
  migrations: {
    '1.0.0': (store) => {
      if (store.get('maxSteps') === 10) {
        store.set('maxSteps', 25);
      }
    },
  },
});
