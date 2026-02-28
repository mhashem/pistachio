/**
 * Telemetry barrel export.
 */
export { initTracer, getTracer, withSpan, type TracingConfig } from './tracer.js';
export { traceAgentTurn, traceLLMCall, traceToolExecution, tracePipelineStage } from './spans.js';
export * from './attributes.js';
