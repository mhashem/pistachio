/**
 * S52 — Config validation.
 *
 * Validates config values at startup and provides clear error messages
 * for misconfiguration.
 */
import { config } from './config.js';
import { logger } from './logger.js';

export interface ConfigIssue {
  key: string;
  level: 'error' | 'warning';
  message: string;
}

const VALID_PROVIDERS = ['gemini', 'openai', 'claude', 'anthropic', 'ollama'];

/**
 * Validate config and return any issues found.
 * Errors are fatal (should block startup); warnings are informational.
 */
export function validateConfig(): ConfigIssue[] {
  const issues: ConfigIssue[] = [];

  // Provider validation
  const provider = config.get('provider');
  if (!provider) {
    issues.push({
      key: 'provider',
      level: 'error',
      message: 'No provider set. Run: pistachio config set provider <gemini|openai|claude|ollama>',
    });
  } else if (!VALID_PROVIDERS.includes(provider.toLowerCase())) {
    issues.push({
      key: 'provider',
      level: 'warning',
      message: `Unknown provider "${provider}". Known providers: ${VALID_PROVIDERS.join(', ')}. Custom providers may work if configured correctly.`,
    });
  }

  // Gemini OAuth2 validation
  const geminiOAuth2 = config.get('geminiOAuth2');
  const hasOAuth2Env =
    !!process.env.GEMINI_OAUTH2_TOKEN_URL ||
    !!process.env.GEMINI_OAUTH2_CLIENT_ID ||
    !!process.env.GEMINI_OAUTH2_CLIENT_SECRET;
  const hasOAuth2Config = !!(geminiOAuth2?.tokenUrl || geminiOAuth2?.clientId || geminiOAuth2?.clientSecret);

  if (hasOAuth2Env || hasOAuth2Config) {
    // Check all 3 fields are present (env vars take precedence over config)
    const tokenUrl = process.env.GEMINI_OAUTH2_TOKEN_URL ?? geminiOAuth2?.tokenUrl;
    const clientId = process.env.GEMINI_OAUTH2_CLIENT_ID ?? geminiOAuth2?.clientId;
    const clientSecret = process.env.GEMINI_OAUTH2_CLIENT_SECRET ?? geminiOAuth2?.clientSecret;

    if (!tokenUrl || !clientId || !clientSecret) {
      const missing = [
        !tokenUrl && 'tokenUrl (GEMINI_OAUTH2_TOKEN_URL)',
        !clientId && 'clientId (GEMINI_OAUTH2_CLIENT_ID)',
        !clientSecret && 'clientSecret (GEMINI_OAUTH2_CLIENT_SECRET)',
      ].filter(Boolean);
      issues.push({
        key: 'geminiOAuth2',
        level: 'error',
        message: `Incomplete OAuth2 config — missing: ${missing.join(', ')}. All 3 fields are required.`,
      });
    } else {
      try {
        new URL(tokenUrl);
      } catch {
        issues.push({
          key: 'geminiOAuth2',
          level: 'error',
          message: `Invalid OAuth2 token URL: "${tokenUrl}". Must be a valid URL.`,
        });
      }
    }
  }

  // Gemini full URL validation
  const geminiFullUrl = process.env.GEMINI_FULL_URL ?? config.get('geminiFullUrl');
  if (geminiFullUrl) {
    try {
      new URL(geminiFullUrl);
    } catch {
      issues.push({
        key: 'geminiFullUrl',
        level: 'error',
        message: `Invalid geminiFullUrl: "${geminiFullUrl}". Must be a valid URL.`,
      });
    }
  }

  // Determine if Gemini has a complete OAuth2 config (for skipping API key warning)
  const hasCompleteOAuth2 = (() => {
    const tokenUrl = process.env.GEMINI_OAUTH2_TOKEN_URL ?? geminiOAuth2?.tokenUrl;
    const clientId = process.env.GEMINI_OAUTH2_CLIENT_ID ?? geminiOAuth2?.clientId;
    const clientSecret = process.env.GEMINI_OAUTH2_CLIENT_SECRET ?? geminiOAuth2?.clientSecret;
    return !!(tokenUrl && clientId && clientSecret);
  })();

  // API key validation (only for cloud providers)
  const apiKey = config.get('apiKey');
  if (provider && ['gemini', 'openai', 'claude', 'anthropic'].includes(provider.toLowerCase())) {
    // Skip API key warning for Gemini when OAuth2 is fully configured
    if (provider.toLowerCase() === 'gemini' && hasCompleteOAuth2) {
      // OAuth2 handles auth — no API key needed
    } else {
      // Check env vars for provider-specific keys
      const envKeys: Record<string, string[]> = {
        gemini: ['GEMINI_API_KEY', 'GOOGLE_GENERATIVE_AI_API_KEY', 'GOOGLE_API_KEY'],
        openai: ['OPENAI_API_KEY'],
        claude: ['ANTHROPIC_API_KEY'],
        anthropic: ['ANTHROPIC_API_KEY'],
      };

      const providerEnvKeys = envKeys[provider.toLowerCase()] ?? [];
      const hasEnvKey = providerEnvKeys.some((k) => process.env[k]);

      if (!apiKey && !hasEnvKey) {
        issues.push({
          key: 'apiKey',
          level: 'warning',
          message: `No API key found for ${provider}. Set via: pistachio config set apiKey <key> or environment variable (${providerEnvKeys.join(' / ')}).`,
        });
      }
    }
  }

  // maxSteps validation
  const maxSteps = config.get('maxSteps');
  if (typeof maxSteps === 'number') {
    if (maxSteps < 1) {
      issues.push({
        key: 'maxSteps',
        level: 'error',
        message: `maxSteps must be >= 1 (got ${maxSteps}).`,
      });
    } else if (maxSteps > 100) {
      issues.push({
        key: 'maxSteps',
        level: 'warning',
        message: `maxSteps is ${maxSteps} — very high values may cause runaway agent loops. Recommended: 10–50.`,
      });
    }
  }

  // Model validation
  const model = config.get('model');
  if (!model) {
    issues.push({
      key: 'model',
      level: 'warning',
      message: 'No model set — will use provider default.',
    });
  }

  // Proxy validation
  const proxy = config.get('proxy');
  if (proxy) {
    try {
      new URL(proxy);
    } catch {
      issues.push({
        key: 'proxy',
        level: 'error',
        message: `Invalid proxy URL: "${proxy}". Must be a valid URL (e.g., http://proxy.example.com:8080).`,
      });
    }
  }

  // Ollama host validation
  const ollamaHost = config.get('ollamaHost');
  if (provider === 'ollama' && ollamaHost) {
    try {
      new URL(ollamaHost);
    } catch {
      issues.push({
        key: 'ollamaHost',
        level: 'error',
        message: `Invalid ollamaHost URL: "${ollamaHost}". Must be a valid URL.`,
      });
    }
  }

  // Gemini auth mode validation
  const geminiAuthMode = config.get('geminiAuthMode');
  if (geminiAuthMode && !['apiKey', 'bearer'].includes(geminiAuthMode)) {
    issues.push({
      key: 'geminiAuthMode',
      level: 'error',
      message: `Invalid geminiAuthMode "${geminiAuthMode}". Must be "apiKey" or "bearer".`,
    });
  }
  if (provider === 'gemini' && geminiAuthMode === 'bearer') {
    const hasBearerToken = !!process.env.GEMINI_BEARER_TOKEN || !!apiKey;
    if (!hasBearerToken) {
      issues.push({
        key: 'geminiAuthMode',
        level: 'warning',
        message:
          'Gemini bearer auth enabled but no token found. Set GEMINI_BEARER_TOKEN env var or apiKey in config.',
      });
    }
  }

  // Streaming mode validation
  const streaming = config.get('streaming');
  if (streaming === false) {
    logger.info('Config: streaming disabled — using blocking API calls.');
  }

  // Sandbox validation
  const sandbox = config.get('sandbox');
  if (sandbox?.enabled) {
    if (sandbox.additionalReadPaths?.some((p: string) => !p.startsWith('/'))) {
      issues.push({
        key: 'sandbox.additionalReadPaths',
        level: 'warning',
        message: 'Sandbox read paths should be absolute paths.',
      });
    }
    if (sandbox.additionalWritePaths?.some((p: string) => !p.startsWith('/'))) {
      issues.push({
        key: 'sandbox.additionalWritePaths',
        level: 'warning',
        message: 'Sandbox write paths should be absolute paths.',
      });
    }
  }

  return issues;
}

/**
 * Run validation and log any issues.
 * Returns true if there are no errors (warnings are OK).
 */
export function validateAndLog(): boolean {
  const issues = validateConfig();

  for (const issue of issues) {
    if (issue.level === 'error') {
      logger.error(`Config error [${issue.key}]: ${issue.message}`);
    } else {
      logger.warn(`Config warning [${issue.key}]: ${issue.message}`);
    }
  }

  const errors = issues.filter((i) => i.level === 'error');
  return errors.length === 0;
}
