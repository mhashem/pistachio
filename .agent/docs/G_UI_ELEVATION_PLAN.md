# G_UI_ELEVATION_PLAN: The "Agentic Workspace" Vision

This document outlines the strategy to elevate the Pistachio CLI from a standard ReAct-style log to a modern, **Agentic Workspace**.

## 1. Current State Assessment
- **Engine**: Built on `ink` (React for CLI) and `chalk`.
- **Layout**: Sequential log-based output.
- **Visuals**: Primary cyan/green theme with basic geometric icons (theme.ts).
- **Features**: Thought blocks, tool call blocks, diff viewer, task tracker (toggleable).
- **Weakness**: UI feels "scrolly" and static. Parallel execution (newly added) isn't visually represented as concurrent work.

## 2. Elevation Strategy: "The Command Bridge"

### A. Concurrent Progress Visualization (The Multi-Agent Dashboard)
- **Goal**: Show parallel step execution in a live, compact dashboard.
- **Plan**:
  - Replace the linear `TaskTracker` with a multi-column or multi-row **Parallel Execution Grid**.
  - Each active step gets a "mini-status" block with its own spinner, duration, and target files.
  - Completed steps collapse into a high-density "Success Ribbon" at the top.

### B. High-Signal "Reasoning" UX
- **Goal**: Make "Thinking" more readable and less intrusive.
- **Plan**:
  - Use a **Side-Sidebar** pattern (simulated in CLI) where Reasoning is dimmed and italicized, or hidden behind a "Live Reflection" toggle.
  - Implement "Semantic Chunking" for reasoning to avoid the "wall of text" during long turns.

### C. Advanced Diff & Preview Enhancements
- **Goal**: 100% confidence before writing.
- **Plan**:
  - Implement a **Side-by-Side Unified Diff** view using a 2-column layout (if terminal width permits).
  - Add "Syntax Highlighting" (via `cli-highlight` or similar) within the diff blocks.
  - Add "Impact Analysis" overlay: "This change impacts 3 methods in 2 files."

### D. Modern Aesthetic Overhaul
- **Goal**: Move from "Functional CLI" to "Developer OS" aesthetic.
- **Plan**:
  - **Dynamic Borders**: Use rounded corners and double-line borders for active agent "focus" states.
  - **Color Depth**: Introduce a "Dimmed" palette for background tasks and "Vibrant" palette for results.
  - **Progress Persistence**: Ensure the bottom `StatusBar` tracks cumulative cost ($), total tokens, and "Agent Health" (latency/success rate).

### E. Interactive Command Palette & Command Sanitization
- **Goal**: Better accessibility and zero command misfires.
- **Plan**:
  - A persistent "Command Bar" at the bottom (while running) that allows:
    - `p`: Pause/Step-through mode.
    - `v`: Toggle verbose reasoning.
    - `s`: Skip current step.
    - `?`: Explain what the agent is doing *right now*.
  - **Command Sanitization**: Implement a strict "Command Guard" that intercepts all input starting with `/`. 
    - [x] Catch-all for unknown slash commands to prevent accidental agent prompts.
    - [ ] Audit all hardcoded commands (`/commit`, `/branch`, etc.) and ensure they are discoverable in `/help`.

## 3. Implementation Plan

### Phase 1: The Core (Visual Foundation)
- [ ] Refactor `theme.ts` to support "Themes" (e.g., Midnight, Forest, Classic).
- [ ] Implement `LayoutManager` to handle responsive 2-column or 1-column modes based on terminal width.

### Phase 2: The Dashboard (Parallelism)
- [ ] Create `ConcurrentTaskGrid.tsx` to replace the linear task list.
- [ ] Integrate with the new `PipelineScheduler` to show real-time concurrency.

### Phase 3: The Polish (Aesthetics)
- [ ] Add `SyntaxHighlighter` to `BashBlock` and `ReadBlock`.
- [ ] Enhance `AgentMessage` with "Typing" animation and profile avatars (✦ for Planner, ⚙ for Implementer).

### Phase 4: Interactive Control
- [ ] Implement `GlobalKeyHandler` for interactive overrides (Pause, Resume, Skip).

## 4. Design Tokens (New)
- **Planner (Blue)**: Focusing on architecture.
- **Implementer (Purple)**: Focusing on code writing.
- **Verifier (Orange)**: Focusing on testing/validation.
- **Reviewer (Yellow)**: Focusing on quality gate.

---
*Created: 2026-02-25*
*Status: Strategy Defined. Awaiting Directive.*
