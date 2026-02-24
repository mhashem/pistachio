# Safety and Guardrails in Opencode

Opencode is designed to be a powerful tool for software engineers, but with great power comes the need for robust safety mechanisms. This document details the multi-layered guardrails implemented to ensure that AI agents operate safely on a user's machine.

## 1. The Permission System (`PermissionNext`)

At the core of Opencode's safety is a granular permission system. Every tool call (e.g., `bash`, `read`, `write`) is intercepted and evaluated against a **Ruleset**.

### Rules and Actions
A rule consists of a tool name (or category), a file pattern (glob), and an action:
- **`allow`**: The tool call proceeds automatically.
- **`ask`**: The user is prompted to approve or deny the specific tool call. This is the default for most destructive or sensitive operations.
- **`deny`**: The tool call is automatically rejected, and the agent is informed of the restriction.

### Granularity
Permissions can be restricted to specific directories or file types. For example, an agent might be allowed to `read` any file (`*`) but required to `ask` before reading `.env` files or writing to the `.github/` directory.

## 2. Agent-Specific Roles

Opencode uses different "personalities" or agents with tailored permission sets:
- **`build` Agent**: Has broad permissions for implementation but still defaults to `ask` for most `bash` commands.
- **`plan` Agent**: Strictly safety-oriented. It typically cannot modify the codebase directly, only existing in a "planning" capacity by writing to `.opencode/plans/`.
- **`explore` Agent**: Optimized for analysis with read-only and search permissions, restricted from making any modifications.

## 3. Runtime Protections

Beyond static rules, Opencode implements dynamic runtime protections:

### External Directory Protection
By default, Opencode is restricted to the project root. Any tool (like `bash` or `read`) that attempts to access a path outside this root triggers an `external_directory` permission check, preventing the agent from wandering into the user's personal files or system directories without explicit consent.

### Doom Loop Protection
If an agent enters a "doom loop"—repeatedly calling the same tool with identical inputs (often due to an error it can't resolve)—the system detects this cycle and automatically elevates the next call to `ask`, forcing user intervention.

### Bash Command Analysis
The `bash` tool doesn't just run commands blindly. It uses `tree-sitter` to parse the command string and identify risky operations like `rm`, `mv`, `chmod`, or `chown`. Even if a broad `bash` permission is set, these specific commands can be flagged for extra scrutiny.

## 4. Instruction-Level Guardrails (System Prompt)

The system prompt provided to the LLM includes explicit safety instructions that the agent must follow:
- **Explain Critical Commands**: The agent is required to explain the purpose and impact of any command that modifies the file system *before* executing it.
- **Confirm Ambiguity**: Agents are instructed not to take significant actions beyond the clear scope of a request without confirming with the user first.
- **Respect User Rejections**: If a user denies a tool call, the agent must respect that choice and not attempt to bypass it or ask again unless the user changes the requirements.

## 5. Preventing Accidental Deletions

To specifically prevent an agent from deleting important files without permission, the following layers are in place:
1.  **Tool Interception**: `bash` commands containing `rm` are identified and typically mapped to an `ask` action.
2.  **UX Confirmation**: The Opencode CLI/UI displays the exact command to be run, requiring the user to hit "Enter" or click "Approve".
3.  **Prompt Instructions**: The agent is told to be "proactive" but also to "balance extreme conciseness with the crucial need for clarity, especially regarding safety and potential system modifications."

### Recommended Prompt Additions
To further harden the initial prompt against accidental deletions, the following instructions can be added:
> - **Destructive Actions:** You must explicitly seek confirmation before performing any destructive actions such as deleting files (`rm`), resetting git state (`git reset --hard`), or overwriting large portions of the codebase.
> - **Deletion Policy:** Never delete files unless specifically requested by the user. If you believe a file should be deleted to complete a task, explain your reasoning and ask for explicit confirmation first.
> - **Safety Net:** Before making broad changes or deletions, check for the existence of tests or a "safety net" (e.g., a clean git state) and suggest the user create one if it doesn't exist.

## 6. Security Note: No Sandbox

It is important to note that **Opencode does not run agents in a sandbox**. The permission system is a UX feature designed for user awareness and control, not as a security boundary against a malicious model. Users should always review the actions their agents are proposing.
