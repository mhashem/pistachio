# Agent Lifecycle & Orchestration

The agent's lifecycle is governed by a stateful session that coordinates between user input, LLM reasoning, and tool execution.

## 1. Initialization
When a user starts a session (e.g., via `opencode run "fix this bug"`):
1. **Bootstrap**: The CLI initializes the project environment and starts/connects to the server.
2. **Session Creation**: A new session entry is created in SQLite with a unique ID.
3. **Permission Setup**: The agent's permission ruleset is loaded and associated with the session.

## 2. The Orchestration Loop (`SessionProcessor`)
The `SessionProcessor` (`packages/opencode/src/session/processor.ts`) is the heartbeat of the agent. It manages the iterative cycle of:
1. **Prompting**: Sending the message history and available tools to the LLM.
2. **Streaming**: Consuming the LLM's response as a stream of events.
3. **Event Handling**:
   - `text`: Rendered to the user as assistant speech.
   - `reasoning`: (For supported models like Claude 3.7 or O1) Rendered as "thinking" blocks.
   - `tool-call`: The processor pauses the LLM stream to execute a tool.
   - `tool-result`: The output of the tool is fed back into the next iteration of the prompt.

## 3. Tool Execution Flow
1. **Tool Request**: LLM emits a tool call (e.g., `bash { command: "ls" }`).
2. **Permission Check**: The tool implementation calls `ctx.ask()`.
3. **User Approval**: If the permission is set to `ask`, the server waits for a client response.
4. **Execution**: Once approved, the tool runs (e.g., spawning a process).
5. **Observation**: The result is captured and formatted for the LLM.

## 4. State Persistence & Snapshots
- **Messages**: Every user and assistant message is saved to the DB.
- **Parts**: Messages are broken into "parts" (text, tool, reasoning).
- **Snapshots**: Before and after tool steps, the agent can take a snapshot of the filesystem to track changes and provide a "diff" view.

## 5. Compaction & Context Management
As the conversation grows, `SessionCompaction` triggers to:
- Summarize old messages.
- Remove redundant tool outputs.
- Ensure the conversation fits within the LLM's context window.
