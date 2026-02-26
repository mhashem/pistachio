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
    info: 'blue' as const, // informational status
    diffBorder: 'green' as const, // diff viewer border
    dotAgent: 'orange' as const, // orange dot for agent narrative messages
    timerLabel: 'gray' as const, // "Brewed for" text
    // Agent Roles (Sprint 54)
    planner: 'blue' as const,
    implementer: 'magenta' as const,
    verifier: 'yellow' as const,
    reviewer: 'cyan' as const,
    dim: 'gray' as const,
  },
  // ─── Borders & Dividers ─────────────────────────────────────
  borders: {
    round: 'round' as const,
    single: 'single' as const,
    double: 'double' as const,
    classic: 'classic' as const,
  },
  // ─── Geometric Shapes ───────────────────────────────────────
  geometric: {
    blackDiamond: '◆', // U+25C6
    whiteDiamond: '◇', // U+25C7
    blackCircle: '●', // U+25CF
    whiteCircle: '○', // U+25CB
    blackSquare: '■', // U+25A0
    whiteSquare: '□', // U+25A1
    blackSmallSquare: '▪', // U+25AA
    whiteSmallSquare: '▫', // U+25AB
    blackTriangleUp: '▲', // U+25B2
    whiteTriangleUp: '△', // U+25B3
    blackTriangleDown: '▼', // U+25BC
    whiteTriangleDown: '▽', // U+25BD
    blackTriangleRight: '▶', // U+25B6
    whiteTriangleRight: '▷', // U+25B7
    blackTriangleLeft: '◀', // U+25C0
    whiteTriangleLeft: '◁', // U+25C1
    blackStar: '★', // U+2605
    whiteStar: '☆', // U+2606
    lozenge: '◊', // U+25CA
    bullseye: '◎', // U+25CE
    dotInCircle: '◉', // U+25C9
    circleDot: '⊙', // U+2299
    circleRing: '⊚', // U+229A
    fisheye: '◉', // U+25C9
    inverseBullet: '◘', // U+25D8
    inverseCircle: '◙', // U+25D9
    halfCircleLeft: '◐', // U+25D0
    halfCircleRight: '◑', // U+25D1
    halfCircleTop: '◓', // U+25D3
    halfCircleBottom: '◒', // U+25D2
  },
  icons: {
    agent: '✦', // agent response prefix
    user: '❯', // user prompt
    success: '✔', // tool done
    error: '✘', // tool error / error display
    thinking: '✦', // thought block
    clock: '◷', // timing
    bullet: '·', // inline separators
    brand: '✦', // branding (header)
    dot: '●', // status dot on tool blocks and agent messages
    treeConnector: '└', // tree-indented output connector
    open: '○', // open/pending status
    inProgress: '⠏', // in-progress status (braille)
    selector: '›', // list selector
    brew: '*', // spinner/timer prefix asterisk
    pending: '⠏', // pending tool
    done: '✓', // checked task
    arrowUp: '↑', // input tokens
    arrowDown: '↓', // output tokens
  },
  spinnerCycle: ['red', 'green', 'yellow', 'magenta'] as const,
  spinnerCycle2: ['red', 'darkred'] as const,
} as const;
