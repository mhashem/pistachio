# Pistachio Tool Reference

Pistachio provides 30+ built-in tools for workspace automation.

## File System Tools
- **`read_file`**: Read a file's content (supports line-windowed reading for large files).
- **`read_file_window`**: Efficiently read a specific chunk of a large file.
- **`write_file`**: Overwrite a file with new content (requires HITL).
- **`edit_file`**: Apply a targeted patch (search & replace) to a file (requires HITL).
- **`list_directory`**: List files and subdirectories.
- **`get_file_info`**: Read metadata (size, permissions, etc.).
- **`create_directory`**: Create a new directory.
- **`move_file`**: Rename or move a file.
- **`delete_file`**: Remove a file (requires HITL).
- **`diff_files`**: Compare two files and return a unified diff.

## Search & Navigation Tools
- **`search_files`**: A fast, recursive regex grep tool.
- **`find_files`**: A glob-based file discovery tool.

## Git Tools
- **`git_status`**: Get the current status of the repository.
- **`git_diff`**: View unstaged or staged changes.
- **`git_log`**: Read recent commit history.
- **`git_show`**: View the content of a specific commit.
- **`git_commit`**: Create a new commit with a message (requires HITL).
- **`git_stash`**: Stash changes temporarily.

## Shell & System Tools
- **`run_shell_command`**: Execute any shell command in the workspace (requires HITL). Supports sandboxing on macOS/Linux.
- **`web_fetch`**: Fetch content from a URL (e.g., documentation, API responses).
- **`web_search`**: Search the web (requires a search engine provider).

## Code Intelligence Tools
- **`get_symbol_definition`**: Use Tree-sitter to find where a class, function, or method is defined.
- **`find_references`**: Find all usages of a specific symbol.
- **`lsp_diagnostics`**: Get compile errors and warnings for the project.
- **`lsp_hover`**: Get type information and documentation for a symbol.
- **`lsp_definition`**: Jump to the source code of a symbol using the LSP.
- **`lsp_references`**: Find references to a symbol using the LSP.

## Planning & Orchestration Tools
- **`plan_enter`**: Switches the agent to "Planning Mode" for complex tasks.
- **`plan_exit`**: Exits planning mode and transitions to implementation.
- **`plan_advance`**: Moves to the next step of an existing plan.
- **`task_agent`**: Spawns a sub-agent with a specific role (Architect, Implementer, etc.) to handle a sub-task.

## Utility Tools
- **`memory_read`**: Retrieve facts the agent has "remembered" across sessions.
- **`memory_write`**: Persistently store a fact for future sessions.
- **`ask_user_clarification`**: Explicitly ask the user a question if a prompt is ambiguous.
- **`todo_write`**: Add a task to the project-level TODO list.
- **`todo_read`**: List current TODOs.
- **`invalid`**: A no-op tool used for error handling.
