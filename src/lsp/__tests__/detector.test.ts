/**
 * S51 — Language server detector tests.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as path from 'path';
import { getDetectionRules } from '../detector.js';

describe('Language Server Detector', () => {
  describe('getDetectionRules', () => {
    it('returns an array of detection rules', () => {
      const rules = getDetectionRules();
      expect(rules.length).toBeGreaterThan(0);
    });

    it('includes TypeScript rule', () => {
      const rules = getDetectionRules();
      const tsRule = rules.find((r) => r.language === 'TypeScript');
      expect(tsRule).toBeDefined();
      expect(tsRule!.configFiles).toContain('tsconfig.json');
      expect(tsRule!.command).toBe('typescript-language-server');
      expect(tsRule!.extensions).toContain('.ts');
      expect(tsRule!.extensions).toContain('.tsx');
    });

    it('includes Go rule', () => {
      const rules = getDetectionRules();
      const goRule = rules.find((r) => r.language === 'Go');
      expect(goRule).toBeDefined();
      expect(goRule!.configFiles).toContain('go.mod');
      expect(goRule!.command).toBe('gopls');
    });

    it('includes Rust rule', () => {
      const rules = getDetectionRules();
      const rustRule = rules.find((r) => r.language === 'Rust');
      expect(rustRule).toBeDefined();
      expect(rustRule!.configFiles).toContain('Cargo.toml');
      expect(rustRule!.command).toBe('rust-analyzer');
    });

    it('includes Python rule', () => {
      const rules = getDetectionRules();
      const pyRule = rules.find((r) => r.language === 'Python');
      expect(pyRule).toBeDefined();
      expect(pyRule!.configFiles).toContain('pyproject.toml');
      expect(pyRule!.command).toBe('pylsp');
    });

    it('all rules have required fields', () => {
      const rules = getDetectionRules();
      for (const rule of rules) {
        expect(rule.language).toBeTruthy();
        expect(rule.configFiles.length).toBeGreaterThan(0);
        expect(rule.command).toBeTruthy();
        expect(rule.extensions.length).toBeGreaterThan(0);
      }
    });
  });
});
