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
  /** Model for the stored `provider`; unset means that provider's default. */
  model?: string;
  provider: string;
  proxy?: string;
  ollamaHost: string;
  maxSteps: number;
  /** Maximum allowed cost (USD) for the current session. 0 means no limit. */
  maxSessionCost: number;
  /** Model ID to use for compaction (summarization). Auto-selected if omitted. */
  compactionModel?: string;
  /** Max tokens for tool output truncation. Default: 5000. */
  toolOutputMaxTokens: number;
  /** OS-level sandboxing and destructive command detection. */
  sandbox: SandboxConfigSchema;
  /** Whether to use streaming (SSE) responses. Set to false for enterprise proxies that block streaming. */
  streaming: boolean;
  /** OAuth2 client_credentials config for Gemini enterprise proxy authentication. */
  geminiOAuth2?: {
    tokenUrl: string;
    clientId: string;
    clientSecret: string;
  };
  /** Auto-memory proactive save directives. */
  autoMemory: {
    enabled: boolean;
  };
  /** Effort/reasoning level: controls how thoroughly the agent approaches tasks. */
  effortLevel: 'quick' | 'balanced' | 'thorough';
  /** Custom base URL for the Vertex AI endpoint (e.g. enterprise proxy). */
  geminiBaseURL?: string;
  /** Google Cloud Project ID for Vertex AI. */
  geminiProject?: string;
  /** Google Cloud Location (region) for Vertex AI. */
  geminiLocation?: string;
}

const schema: any = {
  apiKey: {
    type: 'string',
  },
  model: {
    type: 'string',
  },
  provider: {
    type: 'string',
    default: 'gemini',
  },
  proxy: {
    type: 'string',
  },
  ollamaHost: {
    type: 'string',
    default: 'http://localhost:11434',
  },
  maxSteps: {
    type: 'number',
    default: 100,
  },
  maxSessionCost: {
    type: 'number',
    default: 0,
  },
  compactionModel: {
    type: 'string',
  },
  toolOutputMaxTokens: {
    type: 'number',
    default: 5000,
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
  streaming: {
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
  autoMemory: {
    type: 'object',
    default: { enabled: true },
    properties: {
      enabled: { type: 'boolean', default: true },
    },
  },
  effortLevel: {
    type: 'string',
    default: 'balanced',
    enum: ['quick', 'balanced', 'thorough'],
  },
  geminiBaseURL: {
    type: 'string',
  },
  geminiProject: {
    type: 'string',
  },
  geminiLocation: {
    type: 'string',
  },
};

const DEAD_KEYS = [
  'modelOverrides',
  'geminiSafetySettings',
  'geminiThinkingConfig',
  'geminiStructuredOutputs',
  'embedding',
  'sandboxType',
  'docker',
  'tracing',
  'circuitBreaker',
  'anthropicThinking',
];

export const config = new Conf<ConfigSchema>({
  projectName: 'pistachio',
  projectVersion: '1.2.0',
  schema,
  // conf persists schema defaults on first write — existing users won't
  // pick up a new default without a migration.
  migrations: {
    // maxSteps default 10 → 25
    '1.0.0': (store) => {
      if (store.get('maxSteps') === 10) {
        store.set('maxSteps', 25);
      }
    },
    // maxSteps default 25 → 100: the agent owns its loop now and the cap only pauses to ask.
    // `streaming` is left alone: a stored false may be deliberate (SSE-blocking proxies).
    '1.1.0': (store) => {
      if (store.get('maxSteps') === 25) {
        store.set('maxSteps', 100);
      }
    },
    // Keys nothing ever read (their defaults were written into every config), and the old
    // `model` default, a Gemini model that OpenAI/Claude/Ollama users got unless they set one.
    '1.2.0': (store) => {
      for (const key of DEAD_KEYS) store.delete(key as keyof ConfigSchema);
      if (store.get('model') === 'gemini-2.5-flash') store.delete('model');
    },
  },
});
