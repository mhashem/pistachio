/**
 * S51 — LSP integration.
 *
 * Public entry point for the LSP module.
 */

export { LspClient } from './client.js';
export type {
  Position,
  Range,
  Location,
  Diagnostic,
  Hover,
  DiagnosticSeverity,
  SEVERITY_LABELS,
} from './client.js';
export {
  detectLanguageServers,
  detectPrimaryLanguageServer,
  getDetectionRules,
} from './detector.js';
export type { LanguageServerConfig } from './detector.js';
