import Conf from 'conf';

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
  modelOverrides: Record<string, { temperature?: number; topP?: number; topK?: number; maxOutputTokens?: number }>;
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
};

export const config = new Conf<ConfigSchema>({
  projectName: 'pistachio',
  schema,
});
