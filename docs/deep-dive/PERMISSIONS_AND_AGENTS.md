# Permissions & Agent Types

OpenCode implements a robust permission system to ensure the agent operates within safe boundaries while remaining productive.

## 1. Permission System (`PermissionNext`)
Permissions are defined as a `Ruleset`, which is a list of rules matched against tool calls and file patterns.
- **Actions**: `allow`, `deny`, `ask`.
- **Granularity**: Permissions can be applied to specific tools (e.g., `bash`, `read`) or broad categories (e.g., `external_directory`).
- **Path Matching**: Rules can use glob patterns to restrict access to specific files or directories.

### Example Ruleset
```json
[
  { "permission": "read", "action": "allow", "pattern": "*" },
  { "permission": "read", "action": "ask", "pattern": "*.env" },
  { "permission": "bash", "action": "ask", "pattern": "*" }
]
```

## 2. Agent Definitions
Agents are "personalities" with specific system prompts and permission sets. Defined in `packages/opencode/src/agent/agent.ts`.

### Primary Agents
- **`build`**: The default agent. Has broad permissions to read, write, and execute bash commands. Designed for implementation tasks.
- **`plan`**: A safety-oriented agent. It is generally restricted from editing the primary codebase but can create and modify plan files in `.opencode/plans/`.

### Subagents
- **`explore`**: Optimized for speed and codebase analysis. It has access to search tools like `grep` and `glob` but is restricted from making changes.
- **`general`**: Used by other agents to delegate complex, multi-step subtasks.

## 3. Doom Loop Protection
The system detects if an agent is repeatedly calling the same tool with the same input (a "doom loop"). When detected, it automatically elevates the permission check to `ask`, requiring the user to intervene and break the cycle.

## 4. External Directory Protection
By default, OpenCode is restricted to the project root. Any tool call (like `bash` or `read`) that attempts to access a path outside this root triggers an `external_directory` permission check.
