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
  proxy?: string;
  ollamaHost: string;
  maxSteps: number;
  /** Maximum allowed cost (USD) for the current session. 0 means no limit. */
  maxSessionCost: number;
  /** Model ID to use for compaction (summarization). Auto-selected if omitted. */
  compactionModel?: string;
  /** Max tokens for tool output truncation. Default: 5000. */
  toolOutputMaxTokens: number;
  /** Per-role model overrides for orchestration pipeline. */
  orchestrationModels: Record<string, string>;
  /** Maximum cost (USD) for a single pipeline execution. 0 = unlimited. */
  maxPipelineCost: number;
  /** Days to keep completed sessions. Default: 30. */
  sessionRetentionDays: number;
  /** Per-role budget limits for orchestration agents. */
  orchestrationBudgets: Record<string, { maxTokens?: number; maxCost?: number }>;
  /** Per-model LLM option overrides keyed by sanitized model ID (dashes → underscores). */
  modelOverrides: Record<
    string,
    { temperature?: number; topP?: number; topK?: number; maxOutputTokens?: number }
  >;
  /** OS-level sandboxing and destructive command detection. */
  sandbox: SandboxConfigSchema;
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
  /** Embedding / RAG configuration. */
  embedding: {
    enabled: boolean;
    provider: 'auto' | 'openai';
    model: string;
  };
  /** Sandbox execution mode. */
  sandboxType: 'auto' | 'local' | 'docker' | 'none';
  /** Docker sandbox configuration. */
  docker: {
    image: string;
    memoryLimit: string;
    cpuLimit: string;
  };
  /** OpenTelemetry tracing configuration. */
  tracing: {
    enabled: boolean;
    endpoint: string;
    serviceName: string;
    headers: Record<string, string>;
  };
  /** Circuit breaker configuration for LLM calls. */
  circuitBreaker: {
    failureThreshold: number;
    cooldownMs: number;
  };
  /** Auto-memory proactive save directives. */
  autoMemory: {
    enabled: boolean;
  };
  /** Similarity threshold for fuzzy edit matching (0-1). Default: 0.85. */
  editSimilarityThreshold: number;
  /** Effort/reasoning level: controls how thoroughly the agent approaches tasks. */
  effortLevel: 'quick' | 'balanced' | 'thorough';
  /** Fallback model ID to use when the primary model hits rate limits. */
  fallbackModel?: string;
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
    default: 'gemini-2.5-flash',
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
    default: 25,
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
  orchestrationModels: {
    type: 'object',
    default: {},
  },
  maxPipelineCost: {
    type: 'number',
    default: 0,
  },
  sessionRetentionDays: {
    type: 'number',
    default: 30,
  },
  orchestrationBudgets: {
    type: 'object',
    default: {},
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
  embedding: {
    type: 'object',
    default: { enabled: true, provider: 'auto', model: '' },
    properties: {
      enabled: { type: 'boolean', default: true },
      provider: { type: 'string', default: 'auto' },
      model: { type: 'string', default: '' },
    },
  },
  sandboxType: {
    type: 'string',
    default: 'auto',
  },
  docker: {
    type: 'object',
    default: { image: 'node:20-slim', memoryLimit: '512m', cpuLimit: '1' },
    properties: {
      image: { type: 'string', default: 'node:20-slim' },
      memoryLimit: { type: 'string', default: '512m' },
      cpuLimit: { type: 'string', default: '1' },
    },
  },
  tracing: {
    type: 'object',
    default: { enabled: false, endpoint: '', serviceName: 'pistachio', headers: {} },
    properties: {
      enabled: { type: 'boolean', default: false },
      endpoint: { type: 'string', default: '' },
      serviceName: { type: 'string', default: 'pistachio' },
      headers: { type: 'object', default: {} },
    },
  },
  circuitBreaker: {
    type: 'object',
    default: { failureThreshold: 5, cooldownMs: 60000 },
    properties: {
      failureThreshold: { type: 'number', default: 5 },
      cooldownMs: { type: 'number', default: 60000 },
    },
  },
  autoMemory: {
    type: 'object',
    default: { enabled: true },
    properties: {
      enabled: { type: 'boolean', default: true },
    },
  },
  editSimilarityThreshold: {
    type: 'number',
    default: 0.85,
  },
  effortLevel: {
    type: 'string',
    default: 'balanced',
    enum: ['quick', 'balanced', 'thorough'],
  },
  fallbackModel: {
    type: 'string',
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
