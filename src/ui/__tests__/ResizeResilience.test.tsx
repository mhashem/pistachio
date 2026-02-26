import React from 'react';
import { render } from 'ink-testing-library';
import { describe, expect, it, vi } from 'vitest';
import { StatusBar } from '../StatusBar.js';
import { ThoughtBlock } from '../ThoughtBlock.js';
import { Box } from 'ink';
import { theme } from '../theme.js';

describe('UI Resize Resilience', () => {
  it('StatusBar should not throw when rendered in a narrow terminal', () => {
    // We can't easily trigger a real resize event in ink-testing-library,
    // but we can test rendering with limited space if components have logic for it.
    // Most ink "glitches" on resize happen because of layout overflows.
    
    const { lastFrame } = render(
      <Box width={20}>
        <StatusBar 
          modelName="gpt-4o"
          providerName="openai"
          usagePct={0.5}
          phase="idle"
        />
      </Box>
    );
    
    // If it didn't throw, that's a start. 
    // Usually glitches manifest as multiple lines when we expect one.
    const frame = lastFrame();
    expect(frame).toBeDefined();
  });

  it('ThoughtBlock should handle narrow widths (wrapping header)', () => {
    const { lastFrame } = render(
      <Box width={20}>
        <ThoughtBlock 
          text="thinking"
          isExpanded={true}
        />
      </Box>
    );
    
    const frame = lastFrame();
    // In narrow terminals, REASONING might wrap, but parts should be there.
    // We check for the icon and the start of the word.
    expect(frame).toContain(theme.icons.thinking);
    expect(frame).toContain('REAS'); 
  });
});
