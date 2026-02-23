/**
 * Centralized visual tokens for Pistachio's UI.
 * All components import colors and icons from here.
 */
export const theme = {
  colors: {
    brand: 'green' as const,      // pistachio branding (header)
    primary: 'cyan' as const,     // agent prefix, focus, thinking
    success: 'green' as const,    // ✔ tool done, onboarding confirm
    error: 'red' as const,        // ✘ tool error, error border
    warning: 'yellow' as const,   // HITL border/label
    border: 'gray' as const,      // input box border
    info: 'blue' as const,        // informational status
    diffBorder: 'green' as const, // diff viewer border
    dotAgent: 'blue' as const,    // blue dot for agent narrative messages
    timerLabel: 'gray' as const,  // "Brewed for" text
    // dimColor is a JSX prop, not a color string
  },
  icons: {
    agent: '◆',    // agent response prefix
    user: '❯',     // user prompt
    success: '✔',  // tool done
    error: '✘',    // tool error / error display
    thinking: '◆', // thought block
    clock: '◷',    // timing
    bullet: '·',   // inline separators
    brand: '✦',    // branding (header)
    dot: '●',      // status dot on tool blocks and agent messages
    treeConnector: '└', // tree-indented output connector
    open: '○',         // open/pending status
    inProgress: '■',   // in-progress status
    selector: '›',     // list selector
    brew: '*',         // spinner/timer prefix asterisk
    pending: '□',     // U+25A1 hollow square — unchecked task
    done: '✓',        // checked task
    arrowUp: '↑',     // input tokens
    arrowDown: '↓',   // output tokens
  },
  spinnerCycle: ['red', 'green', 'yellow', 'magenta'] as const,
} as const;
