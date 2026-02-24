# Tool Implementation

Tools are the "hands" of the agent, allowing it to interact with the filesystem, network, and system.

## 1. Tool Framework (`Tool.ts`)
All tools are defined using a standard interface that includes a name, description, parameters (defined via Zod), and an `execute` function.

```typescript
export const MyTool = Tool.define("my_tool", async () => {
  return {
    description: "What this tool does",
    parameters: z.object({ ... }),
    async execute(params, ctx) {
      // Implementation
    }
  }
})
```

## 2. Key Tools

### Bash Tool (`packages/opencode/src/tool/bash.ts`)
- **Safety**: Uses `tree-sitter-bash` to parse commands and identify potentially dangerous actions or external path access before execution.
- **Interactivity**: Streams output back to the client while the process is still running.
- **Timeouts**: Enforces a default timeout (2 minutes) to prevent hanging processes.

### Edit Tool (`packages/opencode/src/tool/edit.ts`)
- **Precision**: Allows the agent to make surgical changes to files using a search-and-replace or "diff" style approach.
- **Validation**: Ensures that the target file exists and that the proposed changes are valid.

### Read & List Tools
- `read`: Reads file contents with support for line-range selection to save context tokens.
- `list`: Lists directory contents, automatically ignoring files specified in `.gitignore`.

### Search Tools
- `grep`: Fast keyword search across the codebase.
- `glob`: Find files by pattern.
- `codesearch` / `websearch`: Integration with external search providers (like Exa) for wider context.

## 3. Tool Context (`ctx`)
The `execute` function receives a context object that provides:
- `sessionID` and `callID`.
- `ask()`: Trigger a permission check.
- `metadata()`: Update real-time metadata for the client.
- `abort`: An `AbortSignal` to stop execution if the user cancels.
