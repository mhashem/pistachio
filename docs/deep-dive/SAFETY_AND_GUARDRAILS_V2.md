# Safety and Guardrails V2: Opencode & Gemini CLI Integration

This document expands on the initial safety deep dive by incorporating the underlying security features provided by the Gemini CLI, which powers the agent's core capabilities.

## 1. Comparative Policy Engines

While Opencode implements its own `PermissionNext` system for high-level agent orchestration, it sits on top of the Gemini CLI's robust Policy Engine.

| Feature | Opencode (`PermissionNext`) | Gemini CLI Policy Engine |
| :--- | :--- | :--- |
| **Decisions** | `allow`, `deny`, `ask` | `allow`, `deny`, `ask_user` |
| **Hierarchy** | Agent-specific rulesets | Default, User, and Admin tiers |
| **Resolution** | Last match wins (matches tool & glob) | Admin overrides all; regex matching on arguments |
| **Overrides** | Doom loop elevation to `ask` | Admin policies cannot be modified by the user |

## 2. Trusted Folders and "Safe Mode"

Gemini CLI introduces a "Safe Mode" for untrusted environments:
- **Trust Dialog**: Users are prompted to trust a folder upon entry.
- **Auto-acceptance Disabled**: In an untrusted folder, every single tool call requires a manual prompt, regardless of local policy settings.
- **Isolation**: Workspace settings, environment variables, and MCP (Model Context Protocol) servers are ignored in Safe Mode to prevent configuration-based attacks.

## 3. Advanced File System Isolation

Gemini CLI enforces strict boundaries that go beyond simple path checking:
- **Root Directory Restriction**: All file tools are hard-bound to the `rootDirectory` (usually the current project).
- **Mandatory Diffs**: For any tool that modifies a file (`write`, `edit`), the CLI generates a diff for the user to review before approval.
- **Checkpointing**: The system can create automatic checkpoints before major modifications, allowing users to use `/restore` if an agent's change is undesirable.

## 4. Hardware and OS-Level Sandboxing

Unlike high-level permission checks, Gemini CLI supports true process isolation:
- **macOS Seatbelt**: Utilizes `sandbox-exec` to restrict the process's ability to write outside the project directory at the kernel level.
- **Containerization**: Supports running tool execution within Docker or Podman containers, providing a clean, reproducible, and isolated environment that protects the host OS.

## 5. Specialized Safe Modes

### Plan Mode
Gemini CLI's Plan Mode is an experimental state where all write operations to the primary codebase are blocked. The agent can only read the codebase and write "plan" files, ensuring that the research and design phase cannot accidentally corrupt the project.

### Shell Command Validation
The `run_shell_command` tool in Gemini CLI validates chained commands (e.g., `cmd1 && cmd2`). It ensures that every part of the chain complies with the security policy, preventing agents from sneaking a restricted command into a multi-step execution.
