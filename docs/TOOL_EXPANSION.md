# Pistachio — Pro-Level Tool Expansion Plan

## 1. Semantic Code Intelligence (AST & LSP)
Currently, Pistachio relies on `search_files` (regex/grep) to find things. In deeply abstracted codebases (e.g., heavy dependency injection, complex interfaces, or intricate stream topologies), regex returns too much noise or misses implementations entirely.

* **`get_symbol_definition`**
    * **Definition:** Uses Tree-sitter or an underlying Language Server Protocol (LSP) to locate the exact file and line number where a class, interface, method, or variable is defined.
    * **The Gap:** Prevents the agent from hallucinating how an interface is implemented or blindly guessing the shape of a domain entity. It allows surgical navigation directly to the source of truth.
* **`find_references`**
    * **Definition:** Locates all usages of a specific function, class, or variable across the entire project.
    * **The Gap:** When refactoring or updating a core processor, the agent currently cannot guarantee it has updated all downstream consumers. This tool ensures atomic, complete refactors without breaking dependencies.
* **`get_project_map`**
    * **Definition:** Generates a condensed graph (Aider-style repository map) of the most important files, classes, and their relationships.
    * **The Gap:** Currently, the agent flies blind regarding the overall system architecture. This provides high-level topological context without blowing out the token window by reading dozens of files.

## 2. Advanced I/O & Context Management
Large legacy files or massive configuration logs quickly exhaust LLM context windows and degrade the agent's attention mechanism.

* **`read_file_window`**
    * **Definition:** Reads a specific line range from a file (e.g., `start_line: 150`, `end_line: 250`) rather than the entire document.
    * **The Gap:** `read_file` is dangerous on 2,000+ line files. A windowed reader forces the agent to page through large files efficiently, saving tokens and improving patch accuracy.

## 3. Native Version Control Awareness
Relying on `run_shell_command` for git operations requires the LLM to parse raw, unpredictable `stdout` strings.

* **`get_git_context` (or `git_status` / `git_diff`)**
    * **Definition:** A dedicated tool that returns structured JSON representing the current working tree state (staged, unstaged, untracked) and the active diff.
    * **The Gap:** The agent currently lacks a structured way to know what the human developer has *just* modified. This tool prevents Pistachio from accidentally overwriting uncommitted work or losing track of its own progressive changes.
* **`revert_file_state`**
    * **Definition:** A safety-net tool that runs a targeted `git checkout` or `git restore` on a specific file.
    * **The Gap:** If a test suite fails after a `patch_file` operation, the agent currently has to manually write a reverse patch. This tool allows instant rollback to a known good state.

## 4. Human-in-the-Loop (HITL) & State
Agents need formal mechanisms to pause execution or remember environment-specific quirks.

* **`ask_user_clarification`**
    * **Definition:** A blocking tool call that pauses the agent loop, surfaces an input prompt in the CLI UI, and returns the user's string response directly to the tool result.
    * **The Gap:** Formalizes the "Ask one clarifying question" rule from the system prompt into a strict programmatic state.
* **`manage_project_memory` (Read/Write)**
    * **Definition:** Reads from and writes to a local hidden file (e.g., `.pistachio_memory.md`).
    * **The Gap:** The agent currently suffers from session amnesia. If it learns that the project requires specific local testing commands or environment variables to connect to external services, it forgets this the next time the CLI boots. This tool allows it to build long-term, project-specific intelligence.

---

## 5. Gemini 2.5 & 3.0 Integration Strategy
Moving to Gemini 2.5 and 3 shifts the agent from sequential text prediction to native, parallel tool orchestration.



### The Context Window Paradox vs. Attention
While Gemini supports 2M+ token contexts, **attention degrades with noise**. Dumping an entire repository into the prompt is inefficient.
* Tools like `get_project_map` leverage Gemini's massive context to map topological boundaries without reading every line of boilerplate.
* `read_file_window` focuses the model's attention mechanism on the exact execution block, drastically reducing hallucination rates during the critical `patch_file` step.

### Native Parallel Function Calling
Gemini 2.5 and 3 are aggressively tuned for parallel execution. They do not wait for sequential round-trips if tasks are independent.
* When navigating a complex Spring Boot application, `search_files` (grep) is practically useless for finding concrete implementations hidden behind decorators or interfaces. Gemini can fire `get_symbol_definition` to locate an interface, while *simultaneously* firing `find_references` to track down the `@Autowired` injections or Kafka stream topologies.
* Upon boot, Gemini can call `get_git_context`, `list_directory`, and `read_memory` in a single turn, instantly building a mental model of uncommitted changes.

### Strict Schema Adherence
Gemini natively enforces JSON schema compliance. By defining tools with strict OpenAPI 3.0 specifications, the model guarantees structural correctness. It maps linter errors or Git diffs directly to its internal chain-of-thought without brittle string parsing.

---

### Example: Gemini SDK Schema for `get_symbol_definition`
To leverage this, tools must be declared strictly. Here is how `get_symbol_definition` is formatted for the Gemini SDK (`FunctionDeclaration`):

```typescript
const getSymbolDefinitionTool = {
  name: "get_symbol_definition",
  description: "Locates the exact file path and line number where a class, method, interface, or variable is defined using AST/LSP. Use this to find the source of truth for a symbol instead of guessing or using regex search.",
  parameters: {
    type: "OBJECT",
    properties: {
      symbol_name: {
        type: "STRING",
        description: "The exact name of the class, method, or variable to find (e.g., 'InventoryProcessor', 'calculateTotal')."
      },
      context_file: {
        type: "STRING",
        description: "The file path where the symbol is currently being referenced, helping to disambiguate if multiple definitions exist."
      }
    },
    required: ["symbol_name"]
  }
};