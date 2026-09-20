import fs from 'fs';

let content = fs.readFileSync('src/core/llm-stream.ts', 'utf-8');

// Remove CircuitBreaker import
content = content.replace(/import \{ CircuitBreaker \} from '\.\/circuit-breaker\.js';\n/, '');

// Remove ConfigPipeline import
content = content.replace(/import \{ ConfigPipeline \} from '\.\/config-pipeline\.js';\n/, '');

// Remove circuitBreakers logic
content = content.replace(
/\/\/ T3-8: Per-provider circuit breaker map \(replaces singleton\)\nconst circuitBreakers = new Map<string, CircuitBreaker>\(\);\nconst cbConfig = \(config as any\)\.get\?\.\('circuitBreaker'\) \?\? undefined;\n\n\/\*\* Get or create a circuit breaker for a specific provider\. \*\/\nfunction getOrCreateBreaker\(providerId: string\): CircuitBreaker \{\n  let cb = circuitBreakers\.get\(providerId\);\n  if \(!cb\) \{\n    cb = new CircuitBreaker\(cbConfig\);\n    circuitBreakers\.set\(providerId, cb\);\n  \}\n  return cb;\n\}\n\n\/\*\* Get a circuit breaker instance\. If no providerId, returns first or creates default\. \*\/\nexport function getCircuitBreaker\(providerId\?: string\): CircuitBreaker \{\n  if \(providerId\) return getOrCreateBreaker\(providerId\);\n  \/\/ Backward compat: return first breaker or create a default\n  const first = circuitBreakers\.values\(\)\.next\(\);\n  if \(!first\.done\) return first\.value;\n  return getOrCreateBreaker\('default'\);\n\}\n\n\/\*\* Reset circuit breaker state\. If no providerId, resets all\. \*\/\nexport function resetCircuitBreaker\(providerId\?: string\): void \{\n  if \(providerId\) \{\n    circuitBreakers\.get\(providerId\)\?\.reset\(\);\n  \} else \{\n    for \(const cb of circuitBreakers\.values\(\)\) cb\.reset\(\);\n  \}\n}\n/g,
''
);

// Rewrite withRetry
content = content.replace(
/export async function withRetry<T>\(\n  fn: \(\) => Promise<T>,\n  providerId\?: string,\n  maxRetries = 3,\n\): Promise<T> \{\n  const breaker = getOrCreateBreaker\(providerId \?\? 'default'\);\n  let lastError: any;\n  for \(let attempt = 0; attempt < maxRetries; attempt\+\+\) \{\n    try \{\n      \/\/ Circuit breaker gate — throws CircuitOpenError if open\n      breaker\.canProceed\(\);\n\n      const result = await fn\(\);\n      breaker\.recordSuccess\(\);\n      return result;\n    \} catch \(error: any\) \{\n      const classified = categorizeError\(error, providerId\);\n\n      if \(!classified\.retryable\) \{\n        \/\/ Record failure for circuit breaker \(unless it's the circuit itself\)\n        if \(classified\.category !== 'circuit-open'\) \{\n          breaker\.recordFailure\(\);\n        \}\n        \/\/ Log details for non-retryable errors\n        logger\.error\(\n          `LLM call failed \(\$\{classified\.category\}\): \$\{classified\.message\}\$\{classified\.suggestion \? ` — \$\{classified\.suggestion\}` : ''\}`,\n        \);\n        if \(providerId === 'gemini'\) \{\n          const geminiErr = parseGeminiError\(error\);\n          if \(geminiErr\) \{\n            logger\.error\(`Gemini error \(\$\{geminiErr\.category\}\): \$\{geminiErr\.message\}`\);\n          \}\n        \}\n        throw error;\n      \}\n\n      \/\/ Record retryable failure for circuit breaker\n      breaker\.recordFailure\(\);\n      lastError = error;\n      \/\/ Rate limits get longer backoff\n      const baseDelay = classified\.category === 'rate-limit' \? 2000 : 1000;\n      const jitter = Math\.random\(\) \* baseDelay \* 0\.5;\n      const delay = Math\.min\(baseDelay \* 2 \*\* attempt \+ jitter, 30_000\);\n      const detail =\n        \(providerId === 'gemini' \? formatGeminiError\(error\) : undefined\) \|\|\n        `\$\{classified\.category\}: \$\{error\?\.status \?\? error\?\.code \?\? 'unknown'\}`;\n      logger\.warn\(\n        `LLM call failed \(attempt \$\{attempt \+ 1\}\/\$\{maxRetries\}, \$\{classified\.category\}\), retrying in \$\{delay\}ms — \$\{detail\}`,\n      \);\n      await sleep\(delay\);\n    \}\n  \}\n  throw lastError;\n\}/g,
`export async function withRetry<T>(
  fn: () => Promise<T>,
  providerId?: string,
  maxRetries = 3,
): Promise<T> {
  let lastError: any;
  for (let attempt = 0; attempt < maxRetries; attempt++) {
    try {
      return await fn();
    } catch (error: any) {
      const classified = categorizeError(error, providerId);

      if (!classified.retryable) {
        logger.error(
          \`LLM call failed (\${classified.category}): \${classified.message}\${classified.suggestion ? \` — \${classified.suggestion}\` : ''}\`,
        );
        if (providerId === 'gemini') {
          const geminiErr = parseGeminiError(error);
          if (geminiErr) {
            logger.error(\`Gemini error (\${geminiErr.category}): \${geminiErr.message}\`);
          }
        }
        throw error;
      }

      lastError = error;
      const baseDelay = classified.category === 'rate-limit' ? 2000 : 1000;
      const jitter = Math.random() * baseDelay * 0.5;
      const delay = Math.min(baseDelay * 2 ** attempt + jitter, 30_000);
      const detail =
        (providerId === 'gemini' ? formatGeminiError(error) : undefined) ||
        \`\${classified.category}: \${error?.status ?? error?.code ?? 'unknown'}\`;
      logger.warn(
        \`LLM call failed (attempt \${attempt + 1}/\${maxRetries}, \${classified.category}), retrying in \${delay}ms — \${detail}\`,
      );
      await sleep(delay);
    }
  }
  throw lastError;
}`
);

// Rewrite ConfigPipeline logic
content = content.replace(
/  \/\/ Sprint 24: Resolve layered config options\n  const llmOptions = ConfigPipeline\.resolve\(\{\n    base: ProviderTransform\.options\(providerId\),\n    model: ConfigPipeline\.getModelOverrides\(modelId\),\n  \}\);\n\n  \/\/ Resolve provider-specific options \(Gemini safety, thinking, etc\.\)\n  \/\/ Note: For AI SDK 3\.3\+, these options belong in \`providerOptions\` rather than \`llmOptions\.\n  \/\/ We retrieve them from ConfigPipeline, ensuring that all returned\n  \/\/ values are valid JSON structures from the config store\.\n  let providerOptions: any;\n  if \(providerId === 'gemini'\) \{\n    const geminiOpts = ConfigPipeline\.getGeminiProviderOptions\(\);\n    if \(geminiOpts\) \{\n      \/\/ Use 'vertex' key for @ai-sdk\/google-vertex provider\n      providerOptions = \{ vertex: geminiOpts \};\n    \}\n  \} else if \(providerId === 'anthropic'\) \{\n    const anthropicOpts = ConfigPipeline\.getAnthropicProviderOptions\(\);\n    if \(anthropicOpts\) \{\n      providerOptions = \{ anthropic: anthropicOpts \};\n    \}\n  \}/g,
`  // Simplified config merging
  const llmOptions = { ...ProviderTransform.options(providerId) };
  let providerOptions: any;`
);


fs.writeFileSync('src/core/llm-stream.ts', content);
console.log('done modifying llm-stream.ts');
