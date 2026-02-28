/**
 * BrowserScreenshotTool — Takes screenshots of web UIs via Playwright.
 *
 * Optional dependency: `playwright` in optionalDependencies.
 * Dynamic import with clear error message if not installed.
 *
 * Browser reuse: Single Chromium instance per session (lazy launch).
 * Pages are created/closed per screenshot.
 */

import type { Tool } from '../types/tools.js';
import { logger } from '../core/logger.js';

interface PlaywrightBrowser {
  newPage(): Promise<any>;
  close(): Promise<void>;
}

export class BrowserScreenshotTool implements Tool {
  name = 'browser_screenshot';
  description =
    'Take a screenshot of a web page. Returns the image for visual analysis. ' +
    'Use this to verify UI changes, debug layout issues, or check rendered output.';
  isSafe = true;
  parameters = {
    type: 'object' as const,
    properties: {
      url: {
        type: 'string',
        description: 'URL to screenshot (e.g., http://localhost:3000)',
      },
      selector: {
        type: 'string',
        description: 'Optional CSS selector to screenshot a specific element',
      },
      fullPage: {
        type: 'boolean',
        description: 'Capture full page screenshot (default: false)',
      },
      viewport: {
        type: 'object',
        properties: {
          width: { type: 'number' },
          height: { type: 'number' },
        },
        description: 'Custom viewport size (default: 1280x720)',
      },
    },
    required: ['url'],
  };

  private browser: PlaywrightBrowser | null = null;

  async execute(args: {
    url: string;
    selector?: string;
    fullPage?: boolean;
    viewport?: { width: number; height: number };
  }): Promise<any> {
    const { url, selector, fullPage = false, viewport } = args;

    let pw: any;
    try {
      // @ts-ignore — optional dependency, dynamically imported
      pw = await import('playwright');
    } catch {
      return (
        'Error: Playwright is not installed. Install it with:\n' +
        '  npm install --save-optional playwright\n' +
        '  npx playwright install chromium\n\n' +
        'Then retry the screenshot.'
      );
    }

    try {
      // Lazy browser launch
      if (!this.browser) {
        this.browser = await pw.chromium.launch({ headless: true });
        logger.info('[Browser] Chromium launched');
      }

      const page = await this.browser!.newPage();

      if (viewport) {
        await page.setViewportSize(viewport);
      } else {
        await page.setViewportSize({ width: 1280, height: 720 });
      }

      await page.goto(url, { timeout: 30000, waitUntil: 'networkidle' });

      let screenshotBuffer: Buffer;
      if (selector) {
        const element = await page.$(selector);
        if (!element) {
          await page.close();
          return `Error: Selector "${selector}" not found on page.`;
        }
        screenshotBuffer = await element.screenshot({ type: 'png' });
      } else {
        screenshotBuffer = await page.screenshot({ type: 'png', fullPage });
      }

      const vp = viewport ?? { width: 1280, height: 720 };
      await page.close();

      // Return structured image data for the AI SDK adapter to detect
      return {
        __pistachio_image: true,
        base64: screenshotBuffer.toString('base64'),
        mimeType: 'image/png',
        width: vp.width,
        height: vp.height,
        description: `Screenshot of ${url}${selector ? ` (${selector})` : ''}${fullPage ? ' (full page)' : ''} — ${vp.width}x${vp.height}`,
      };
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : String(error);
      return `Error taking screenshot: ${msg}`;
    }
  }

  /**
   * Close the browser instance. Call on process exit.
   */
  async dispose(): Promise<void> {
    if (this.browser) {
      try {
        await this.browser.close();
        logger.info('[Browser] Chromium closed');
      } catch {
        // Best-effort cleanup
      }
      this.browser = null;
    }
  }
}
