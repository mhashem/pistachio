# CLI & UI Components

The OpenCode CLI provides a rich, interactive Terminal User Interface (TUI) designed for real-time collaboration with the agent.

## 1. Interactive Loop (`RunCommand`)
The main entry point for the interactive TUI is `packages/opencode/src/cli/cmd/run.ts`. It uses an asynchronous loop to process events from the server's SSE stream:
```typescript
for await (const event of events.stream) {
  if (event.type === "message.part.updated") {
    // Handle text, tool, reasoning updates
  }
}
```

## 2. UI Utilities (`ui.ts`)
The `UI` namespace (`packages/opencode/src/cli/ui.ts`) provides low-level terminal helpers:
- **ANSI Styling**: Constants for colors (DANGER, SUCCESS, DIM, etc.).
- **Logo Rendering**: A custom function to draw the OpenCode logo using block characters.
- **Input Handling**: Wrappers around `readline` for user prompts.

## 3. Streaming Components
The CLI renders different types of information as they stream:
- **Thinking Blocks**: If `--thinking` is enabled, `reasoning` parts are displayed in a dimmed, italicized style.
- **Tool Progress**: Tools like `bash` stream their output into the TUI in real-time by updating the tool part's metadata.
- **Markdown**: Assistant responses are (ideally) rendered as Markdown, though the current CLI implementation is minimal in its formatting.

## 4. Specialized Tool Views
`RunCommand` includes dedicated rendering functions for various tools:
- `bash(info)`: Renders the command and its output in a block.
- `edit(info)`: Shows a diff of the changes made to a file.
- `task(info)`: Displays subagent progress with status icons (•, ✓, ✗).
- `todo(info)`: Renders a checkbox list of pending/completed tasks.

## 5. JSON Mode
For integration with other tools, the CLI supports a `--format json` flag which dumps raw events to stdout instead of rendering the TUI.
