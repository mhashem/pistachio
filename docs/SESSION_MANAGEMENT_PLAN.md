# Pistachio Session Management Plan

This document outlines the strategy for implementing robust, persistent session management in Pistachio. The goal is
to allow users to save, resume, and branch conversations, matching the capabilities of industry-standard tools like
`claude-code` and `gemini-cli`.

---

## 1. Objectives

* **Persistence**: Automatically save every conversation turn to disk.
* **Resumption**: Allow users to pick up exactly where they left off, even after a CLI restart.
* **Branching (Forking)**: Enable users to clone a session state to explore different implementation paths without
  losing the original context.
* **Visibility**: Provide human-readable Markdown logs alongside machine-readable JSON states.

---

## 2. Architecture

### 2.1 Storage Strategy

Sessions will be stored in the workspace-local directory: `.agent/sessions/`.
Each session consists of two files:

1. **`session-<ID>.json`**: The "source of truth" containing the full `Message[]` array, provider info, and metadata.
2. **`session-<ID>.md`**: A human-readable export for documentation and review.

### 2.2 Data Model

```typescript
interface SessionState {
  id: string;           // UUID
  title: string;        // E.g., "Refactor TokenManager"
  provider: string;     // gemini | openai | claude
  model: string;
  createdAt: string;    // ISO timestamp
  updatedAt: string;    // ISO timestamp
  workspaceRoot: string;
  messages: Message[];  // Full conversation history
}
```

### 2.3 Core Component: `SessionManager`

A new class in `src/core/session-manager.ts` responsible for:

* `list()`: Scanning the directory for available sessions.
* `save(state)`: Performing atomic writes to JSON and MD.
* `load(id)`: Hydrating a session from disk.
* `delete(id)`: Cleaning up session files.

---

## 3. Implementation Phases

### Phase 1: Storage Foundation (Sprint 8)

*   [ ] Implement `SessionManager` core logic.
*   [ ] Update `AgentCoreV2` to accept an optional `initialMessages` array.
*   [ ] Integrate `SessionManager.save()` into the React `FINISH_RUN` cycle in `App.tsx`.
*   [ ] Implement manual `/export` command using the new manager.

### Phase 2: CLI Resumption

*   [ ] Add `--resume` (or `-r`) flag to `pistachio chat`.
    * `pistachio chat -r`: Loads the most recently updated session.
    * `pistachio chat --resume <ID>`: Loads a specific session.
*   [ ] Ensure resumption triggers a fresh `ContextManager.loadContext()` to sync the file tree with the restored
    history.

### Phase 3: Interactive UI (Sprint 9)

*   [ ] Create `<SessionPicker />` Ink component.
*   [ ] Add `/sessions` slash command to browse and switch sessions interactively.
*   [ ] Add `/fork` command to clone the current session into a new ID.

### Phase 4: Intelligence & Polish

*   [ ] **Auto-titling**: Use the LLM to generate a 3-5 word title based on the first user prompt.
*   [ ] **Cleanup Policy**: Implement a setting to keep only the last N sessions or auto-archive old ones.

---

## 4. User Experience

| Command     | Action                                                |
|-------------|-------------------------------------------------------|
| `/sessions` | Open the interactive session browser.                 |
| `/resume`   | Quickly jump to the last active session.              |
| `/fork`     | Clone the current chat into a new session.            |
| `/export`   | Export the current session to a static Markdown file. |

---

## 5. Risks & Considerations

* **Path Sandboxing**: The session files must remain in the `BLOCKED_RELATIVE_PATHS` list to prevent the agent from
  reading and getting confused by its own history files.
* **Provider Drift**: If a session is resumed with a different provider than it was started with, `AgentCoreV2` must
  handle the internal message conversion (already supported by legacy conversion helpers).
* **Workspace Sync**: The agent's memory of a file (via history) may differ from the actual file on disk after a resume.
    * *Mitigation*: The system prompt will always be rebuilt from the current disk state on resumption.
