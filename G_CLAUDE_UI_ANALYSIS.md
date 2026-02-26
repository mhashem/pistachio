# G_CLAUDE_UI_ANALYSIS: Transforming Pistachio to a High-Fidelity Agentic Workspace

This document analyzes the ClaudeCode CLI UI based on recent session logs and screenshots, and provides a multi-phase plan to implement a similar high-density, informative, and visually cohesive interface in Pistachio.

## 1. Core UI Elements Analysis (ClaudeCode Style)

### A. Narrative & Intent (The "⏺" Block)
- **Symbol**: ⏺ (Large Circle)
- **Content**: Narrative explanation of what the agent is about to do or has just done.
- **Style**: Bold tool names within the narrative (e.g., `⏺ Write(FILE)`).
- **Difference from Pistachio**: Currently, Pistachio uses `✦ pistachio` for narratives. Claude uses the circle for *intent* and *action summaries*.

### B. Hierarchical Work (The "Tree" View)
- **Structure**: Uses standard tree connectors (`├─`, `│`, `└─`, `⎿`).
- **Density**: Combines multiple metrics into a single line (e.g., `├─ Task Name · 49 tool uses · 50.7k tokens`).
- **Live Updates**: The "tail" of the tree often shows exactly what is happening *now* (e.g., `⎿ Searching for 29 patterns...`).

### C. The Status Spinner (The "Asterisk/Flower" State)
- **Symbols**: ✽, ✶, ✻ (Variations of floral/star symbols).
- **Function**: Represents state transitions (Cogitating, Analyzing, Wandering, Churned).
- **Metrics**: Displays elapsed time and tokens received (↓) in parentheses.

### D. The Task Checklist (The "Live Progress" Block)
- **Symbols**: ◼ (Completed/Processing), ◻ (Pending), ✔ (Success).
- **Layout**: Indented list showing the high-level roadmap.

### F. Rationale Prominence
- **Goal**: Clearly explain *why* an agent or tool was chosen.
- **Plan**:
  - Incorporate the "rationale" from triage directly into the strategy transition block.
  - Format: `✻ Strategy: {strategy} because {rationale}`.
  - Use italicized, dimmed text for the "why" to provide context without clutter.

---

## 2. Transformation Plan for Pistachio

### Phase 1: Iconography & Tokens (`theme.ts`)
- [ ] **Action Circles**: Map `⏺` to agent intent messages.
- [ ] **Tree Tokens**: Add `├─`, `│`, `⎿`, `◼`, `◻` to `theme.geometric`.
- [ ] **State Symbols**: Replace standard asterisk with `✽` (Analyzing), `✻` (Thinking), `✶` (Wandering).

### Phase 2: High-Density Components
- [ ] **AgentIntent.tsx**: New component replacing the current `AgentMessage` for "Under the hood" narratives.
  - Format: `⏺ {text with bold tool names}`
- [ ] **HierarchicalTaskGrid.tsx**: Evolution of `ConcurrentTaskGrid`.
  - Use tree connectors to show sub-tasks.
  - Add "Tool Count" and "Token Load" per branch.
- [ ] **ProgressStatus.tsx**: Refactor the spinner area to look like Claude's state lines.
  - Format: `✽ {Action}… ({elapsed} · ↓ {tokens})`

### Phase 3: Inline File Previews (`UpdateBlock.tsx` enhancement)
- [ ] Modify `UpdateBlock` to show the first few lines of a write operation with line numbers, mimicking Example 3 in the analysis.
- [ ] Implement `(ctrl+o to expand)` interaction hint for large output blocks.

### Phase 4: Layout Refinement (`App.tsx`)
- [ ] **Sticky Footer**: Refine the bottom bar to be more compact, using double-line dividers and dimmed mode indicators.
- [ ] **Transition States**: Inject "Wandering..." or "Cogitating..." blocks between major pipeline transitions (e.g., between Planner and Implementer).

---

## 3. Visual Prototype (Textual)

```text
⏺ Let me start by exploring the codebase to identify dead code.

⏺ Running 2 Explore agents… (ctrl+o to expand)
   ├─ Find unused exports · 12 tool uses · 5.2k tokens
   │  ⎿  Searching for patterns in src/core/
   └─ Audit UI components · 8 tool uses · 2.1k tokens
      ⎿  Reading 2 files...

✽ Analyzing exports… (45s · ↓ 1.2k tokens)
  ⎿  ✔ Map cross-file dependencies
     ◼ Search for dead imports
     ◻ Detect dead code within files
```

---
*Created: 2026-02-26*
*Status: Analysis Complete. Awaiting Directive to implement.*
