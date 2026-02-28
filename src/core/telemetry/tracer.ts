/**
 * Tracer — Lazy OpenTelemetry initialization with zero-cost passthrough when disabled.
 *
 * All @opentelemetry/* imports are dynamic to keep it an optional dependency.
 * When OTEL isn't installed or tracing is disabled, withSpan() is a no-op wrapper.
 */

import { logger } from '../logger.js';

/** Minimal tracer interface matching @opentelemetry/api Tracer. */
interface OtelTracer {
  startActiveSpan<T>(name: string, fn: (span: OtelSpan) => T): T;
}

interface OtelSpan {
  setAttribute(key: string, value: string | number | boolean): void;
  setStatus(status: { code: number; message?: string }): void;
  recordException(error: Error): void;
  end(): void;
}

let tracer: OtelTracer | null = null;
let initialized = false;

export interface TracingConfig {
  enabled: boolean;
  endpoint?: string;
  serviceName?: string;
  headers?: Record<string, string>;
}

/**
 * Initialize the OpenTelemetry tracer.
 * Safe to call multiple times — only initializes once.
 * Silently no-ops if @opentelemetry packages aren't installed.
 */
export async function initTracer(config: TracingConfig): Promise<void> {
  if (initialized) return;
  initialized = true;

  if (!config.enabled) {
    logger.debug('[Telemetry] Tracing disabled');
    return;
  }

  try {
    // @ts-ignore — optional dependency, dynamically imported
    const otelApi = await import('@opentelemetry/api');
    // @ts-ignore — optional dependency
    const { NodeTracerProvider } = await import('@opentelemetry/sdk-trace-node');
    // @ts-ignore — optional dependency
    const { SimpleSpanProcessor } = await import('@opentelemetry/sdk-trace-base');
    // @ts-ignore — optional dependency
    const { OTLPTraceExporter } = await import('@opentelemetry/exporter-trace-otlp-http');

    const exporter = new OTLPTraceExporter({
      url: config.endpoint || undefined,
      headers: config.headers,
    });

    const provider = new NodeTracerProvider();
    provider.addSpanProcessor(new SimpleSpanProcessor(exporter));
    provider.register();

    tracer = otelApi.trace.getTracer(config.serviceName ?? 'pistachio');
    logger.info(`[Telemetry] OTEL tracer initialized — endpoint: ${config.endpoint ?? 'default'}`);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    logger.debug(`[Telemetry] OTEL packages not available: ${msg}`);
    tracer = null;
  }
}

/**
 * Get the current tracer (null if tracing is disabled or not initialized).
 */
export function getTracer(): OtelTracer | null {
  return tracer;
}

/**
 * Wrap an async function in a span. No-op when tracing is disabled.
 */
export async function withSpan<T>(
  name: string,
  attributes: Record<string, string | number | boolean>,
  fn: () => Promise<T>,
): Promise<T> {
  if (!tracer) return fn();

  return tracer.startActiveSpan(name, async (span: OtelSpan) => {
    for (const [key, value] of Object.entries(attributes)) {
      span.setAttribute(key, value);
    }
    try {
      const result = await fn();
      span.setStatus({ code: 1 }); // OK
      return result;
    } catch (error) {
      span.setStatus({ code: 2, message: error instanceof Error ? error.message : String(error) }); // ERROR
      if (error instanceof Error) span.recordException(error);
      throw error;
    } finally {
      span.end();
    }
  });
}
