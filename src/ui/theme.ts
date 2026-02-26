/**
 * Centralized visual tokens for Pistachio's UI.
 * All components import colors and icons from here.
 */
export const theme = {
  colors: {
    brand: 'green' as const, // pistachio branding (header)
    primary: 'cyan' as const, // agent prefix, focus, thinking
    success: 'green' as const, // ✔ tool done, onboarding confirm
    error: 'red' as const, // ✘ tool error, error border
    warning: 'yellow' as const, // HITL border/label
    border: 'gray' as const, // input box border
    dotAgent: 'orange' as const, // orange dot for agent narrative messages
  },
  // ─── Geometric Shapes ───────────────────────────────────────
  geometric: {
    blackTriangleRight: '▶', // U+25B6
    dotInCircle: '◉', // U+25C9
    largeCircle: '⏺', // U+23FA
    flower1: '✽', // U+273D
    flower2: '✻', // U+273B
    flower3: '✶', // U+2736
    treeBranch: '├─',
    treeCorner: '⎿',
    squareFull: '◼',
    squareEmpty: '◻',
  },
  icons: {
    intent: '⏺', // agent intent/narrative
    thinking: '✻', // thinking state
    analyzing: '✽', // analyzing state
    wandering: '✶', // wandering/transition state
    agent: '✦', // agent response prefix
    success: '✔', // tool done
    error: '✘', // tool error / error display
    bullet: '·', // inline separators
    brand: '✦', // branding (header)
    dot: '●', // status dot on tool blocks and agent messages
    treeConnector: '└', // tree-indented output connector
    treeBranch: '├─',
    treeCorner: '⎿',
    taskDone: '✔',
    taskDoing: '◼',
    taskPending: '◻',
    inProgress: '⠏', // in-progress status (braille)
    selector: '›', // list selector
    brew: '*', // spinner/timer prefix asterisk
    pending: '⠏', // pending tool
    done: '✓', // checked task
    arrowUp: '↑', // input tokens
    arrowDown: '↓', // output tokens
  },
  spinnerCycle2: ['red', 'darkred'] as const,
} as const;
