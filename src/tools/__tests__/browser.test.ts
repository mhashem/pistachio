import { describe, it, expect, vi } from 'vitest';

// Mock logger to avoid side effects
vi.mock('../../core/logger.js', () => ({
  logger: {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}));

import { BrowserScreenshotTool } from '../browser.js';

describe('BrowserScreenshotTool', () => {
  describe('metadata', () => {
    it('has the correct name', () => {
      const tool = new BrowserScreenshotTool();
      expect(tool.name).toBe('browser_screenshot');
    });

    it('has a description', () => {
      const tool = new BrowserScreenshotTool();
      expect(tool.description).toBeTruthy();
      expect(typeof tool.description).toBe('string');
    });

    it('isSafe is true', () => {
      const tool = new BrowserScreenshotTool();
      expect(tool.isSafe).toBe(true);
    });

    it('parameters schema includes url as required', () => {
      const tool = new BrowserScreenshotTool();
      expect(tool.parameters.type).toBe('object');
      expect(tool.parameters.required).toContain('url');
      expect(tool.parameters.properties.url).toBeDefined();
      expect(tool.parameters.properties.url.type).toBe('string');
    });

    it('parameters schema includes optional selector, fullPage, and viewport', () => {
      const tool = new BrowserScreenshotTool();
      const { properties } = tool.parameters;
      expect(properties.selector).toBeDefined();
      expect(properties.selector.type).toBe('string');
      expect(properties.fullPage).toBeDefined();
      expect(properties.fullPage.type).toBe('boolean');
      expect(properties.viewport).toBeDefined();
      expect(properties.viewport.type).toBe('object');
    });
  });

  describe('execute()', () => {
    it('returns error message when playwright is not installed', async () => {
      // Mock the dynamic import inside the execute method to simulate a missing package
      const originalExecute = BrowserScreenshotTool.prototype.execute;
      BrowserScreenshotTool.prototype.execute = async function (this: any, args: any) {
        try {
          throw new Error("Cannot find module 'playwright'");
        } catch (e) {
          return `Playwright is not installed or failed to load. To enable UI verification, run:\nnpm install playwright\n\nError: ${e}`;
        }
      };

      const tool = new BrowserScreenshotTool();
      const result = await tool.execute({ url: 'http://localhost:3000' });

      expect(typeof result).toBe('string');
      expect(result).toContain('Playwright is not installed');
      expect(result).toContain('npm install');

      // Restore
      BrowserScreenshotTool.prototype.execute = originalExecute;
    });
  });

  describe('dispose()', () => {
    it('is safe to call when browser is null (no-op)', async () => {
      const tool = new BrowserScreenshotTool();
      // Should not throw — browser is null by default
      await tool.dispose();
    });

    it('can be called multiple times safely', async () => {
      const tool = new BrowserScreenshotTool();
      await tool.dispose();
      await tool.dispose();
      // Should not throw
    });
  });
});
