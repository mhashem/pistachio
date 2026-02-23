# Safety and Guardrails V3: The Hardened Configuration

This document outlines the "Gold Standard" for securing AI Code Agents. It combines the architectural features of Opencode and Gemini CLI with explicit prompt engineering to create a "Zero Trust" environment for local execution.

## 1. Zero Trust Architecture (ZTA)

In a hardened configuration, the principle of Least Privilege is applied at every layer:

- **Kernel Layer**: Enable **macOS Seatbelt** or **Docker Sandboxing**. This ensures that even if the agent "escapes" the CLI's logic, the OS will block unauthorized file access.
- **Policy Layer**: Set all destructive tools (`bash`, `write_file`, `replace`, `delete_file`) to `deny` or `ask_user` in the **Admin Policy** tier.
- **Scope Layer**: Enforce strict `rootDirectory` boundaries. Any path resolution attempting to use `..` to move above the project root must be hard-blocked.

## 2. Preventing Accidental Deletions

The most common fear with AI agents is the accidental loss of data. To mitigate this, we implement a "Double-Lock" strategy.

### Layer 1: Tool Interception (The "Lock")
The `bash` tool must be configured to identify shell-based deletions.
- **Opencode Protection**: Use `tree-sitter` parsing in `BashTool` to specifically flag `rm`, `rmdir`, and `git reset --hard`.
- **Gemini CLI Protection**: Use regex matching in the Policy Engine to intercept any command containing deletion patterns and force an `ask_user` decision with a high-visibility warning.

### Layer 2: Prompt Hardening (The "Key")
Add the following explicit safety instructions to the agent's initial system prompt. These instructions override the agent's natural "proactive" tendency with a "safety-first" requirement.

> ### 🛑 DESTRUCTION & DELETION POLICY
> - **Mandatory Confirmation**: You MUST explicitly seek confirmation before performing any destructive actions. This includes:
>   - Deleting files or directories (`rm`, `rmdir`).
>   - Resetting or cleaning git state (`git reset --hard`, `git clean -fd`).
>   - Overwriting more than 50% of a file's content in a single operation.
> - **Deletion Reasoning**: Never delete files unless specifically requested by the user. If you believe a file should be deleted to complete a task, you must:
>   1. Explain why the deletion is necessary.
>   2. List the files to be deleted.
>   3. Ask for explicit user confirmation.
> - **Safety Nets**: Before executing a destructive command, verify if a "safety net" exists (e.g., a clean git state or a recent backup). If none is found, suggest the user create one before proceeding.

## 3. Mandatory Review Workflow

A hardened workflow requires human-in-the-loop validation for all changes:

1.  **Proposed Plan**: The agent must always present a plan for destructive actions first.
2.  **Visual Diffs**: Before any file write, a diff is presented. The user must manually inspect the `-` and `+` lines.
3.  **Command Explanation**: For shell commands, the agent must provide a "Natural Language Translation" of what the command does (e.g., "This command will find all `.log` files and delete them").

## 4. Checkpointing and Recovery

Even with hardened guardrails, mistakes can happen. A truly safe system includes recovery:
- **Auto-Commit/Checkpoint**: The system should create a temporary git commit or a file-system snapshot before running any user-approved destructive command.
- **Restore Command**: Provide a simple `/restore` or `/undo` command that can instantly revert the last session's changes.

## 5. Summary of the Hardened State

| Component | Hardened Setting |
| :--- | :--- |
| **Sandboxing** | Enabled (Docker or macOS Sandbox) |
| **Bash Policy** | `ask_user` for all, `deny` for system-level paths |
| **File Policy** | `ask_user` for all writes; Diffs mandatory |
| **Prompt** | Includes "Destruction & Deletion Policy" |
| **Trust Level** | Untrusted (Safe Mode) by default |
