import React from 'react';
import { render } from 'ink-testing-library';
import { describe, it, expect, vi } from 'vitest';
import { App } from '../ui/App.js';
import { AgentCoreV2 } from '../core/agent.js';
import type { LanguageModel } from 'ai';
import { MockLanguageModelV3, simulateReadableStream } from 'ai/test';

// Mock helpers and tools
vi.mock('../ui/helpers.js', async (importOriginal) => {
  const actual = await importOriginal<any>();
  return {
    ...actual,
    expandMentions: vi.fn().mockResolvedValue({ expanded: 'mocked input', loaded: [] }),
  };
});

describe('UI E2E (App Integration)', () => {
  const model = new MockLanguageModelV3({
    doGenerate: async () => ({
      content: [{ type: 'text', text: 'Mocked assistant response' }],
      finishReason: { unified: 'stop', raw: undefined },
      usage: { inputTokens: 5, outputTokens: 5 },
      warnings: [],
    } as any),
    doStream: async () => ({
      stream: simulateReadableStream({
        chunks: [
          { type: 'text-start' as const, id: 't' },
          { type: 'text-delta' as const, id: 't', delta: 'Mocked assistant response' },
          { type: 'text-end' as const, id: 't' },
          {
            type: 'finish' as const,
            finishReason: { unified: 'stop' as const, raw: undefined },
            usage: { inputTokens: 5, outputTokens: 5 },
          },
        ] as any[],
        chunkDelayInMs: 5,
      }),
      warnings: [],
    } as any),
  }) as LanguageModel;

  const agent = new AgentCoreV2(model, { name: 'Test Project' }, [], {});

  it.skip('renders correctly and processes a message', async () => {
    const spinnerFns = { start: vi.fn(), stop: vi.fn() };
    const toolStatusFns = { onStart: vi.fn(), onEnd: vi.fn() };
    const hitlFns = { request: vi.fn().mockResolvedValue(true) };
    const clarificationFns = { request: vi.fn().mockResolvedValue('') };

    const { lastFrame, stdin } = render(
      <App
        agent={agent}
        providerName="mock"
        envVarCount={0}
        spinnerFns={spinnerFns}
        toolStatusFns={toolStatusFns}
        hitlFns={hitlFns}
        clarificationFns={clarificationFns}
      />
    );

    // Initial render check
    expect(lastFrame()).toContain('Pistachio');
    expect(lastFrame()).toContain('Provider: mock');

    // Simulate user input and submission
    // Note: We use \n because our component handles it as Enter
    stdin.write('test message\n');
    
    // Wait for agent processing
    await new Promise(r => setTimeout(r, 500));

    // Check if assistant response appeared
    expect(lastFrame()).toContain('Mocked assistant response');
  });
});
