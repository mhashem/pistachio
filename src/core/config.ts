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
}

const schema: any = {
  apiKey: {
    type: 'string',
  },
  model: {
    type: 'string',
    default: 'gemini-1.5-pro',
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
