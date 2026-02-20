# Pistachio Repo Map Indexer — Implementation Plan

This project introduces a high-fidelity "Repo Map" feature to **Pistachio**, inspired by Aider’s canonical
implementation. It provides the LLM with a structural understanding of the entire codebase (classes, functions,
signatures) while consuming 10x fewer tokens than reading raw files.

---

## 1. Objectives

* **Structural Awareness**: Enable the agent to see "what" is defined "where" without opening files.
* **Token Efficiency**: Map a 100-file repository into < 2,000 tokens.
* **Zero Implementation bodies**: Show only signatures (e.g., `async chat(input: string): Promise<string>`) and omit the
  logic.
* **Cross-Language Support**: Initial support for TypeScript/JavaScript, extensible via Tree-sitter.

---

## 2. Technical Architecture

### 2.1 The Parsing Engine (Tree-sitter WASM)

To avoid native dependency issues across different OS environments, we will use **Tree-sitter WASM**.

* **Library**: `web-tree-sitter`.
* **Mechanism**: Load language-specific `.wasm` binaries (TS, JS, Python) at runtime.

### 2.2 The "Skeletonizer" Algorithm

The core logic for each file:

1. **Parse**: Convert source code into an Abstract Syntax Tree (AST).
2. **Query**: Run Tree-sitter queries to identify "Definitions" (classes, methods, functions, exported variables).
3. **Extract**: Capture the name, line number, and the signature line of each definition.
4. **Format**: Produce a hierarchical text representation using Unicode pipe characters (`│`, `├`, `└`).

### 2.3 Dependency Graph & Ranking

For large repos, we can't show every signature. We will implement a **Graph Ranking** algorithm:

1. **Scan Imports**: Use Regex/Tree-sitter to find `import` and `require` statements.
2. **Build Graph**: Files are nodes; imports are edges.
3. **Rank**: Use a simplified PageRank. Files that are imported by many other files are "Important" and deserve more
   detail in the Repo Map.

---

## 3. Implementation Phases

### Phase 1: Foundation (Indexer Core)

*   [ ] Add `web-tree-sitter` and download `.wasm` files for TS/JS.
*   [ ] Create `src/core/indexer/parser.ts` to wrap Tree-sitter.
*   [ ] Implement basic signature extraction for TypeScript.

### Phase 2: Skeletonization & UI

*   [ ] Implement the `RepoMapGenerator` to format the AST output into the "Aider style" text.
*   [ ] Integrate with `ContextManager`: Include the Repo Map in the system prompt.
*   [ ] Update the file-tree logic to be "aware" of the map.

### Phase 3: Ranking & Optimization (The "Aider Depth")

*   [ ] Implement the dependency graph walker.
*   [ ] Add a token-counter check: If the map > 4,000 tokens, start "collapsing" signatures for low-rank files.
*   [ ] Cache the index in `.agent/index.json` to prevent re-parsing on every startup.

### Phase 4: Expansion

*   [ ] Add support for Python, Rust, and Go.
*   [ ] Implement a `/map` command to show the agent's current view of the repo.

---

## 4. Example Output Format

The agent will receive this in its system prompt:

```text
REPO MAP:
src/core/agent.ts:
│ class AgentCoreV2 {
│   constructor(model: LanguageModel, context: ProjectContext, ...)
│   async chat(userInput: string): Promise<string>
│   async *streamChat(userInput: string): AsyncIterable<string>
│ }

src/tools/file-system.ts:
│ class ReadFileTool implements Tool {
│   name: string = 'read_file'
│   async execute({path: string}): Promise<string>
│ }
```

---

## 5. Token Efficiency Strategy

| Depth Level     | Content Shown                 | Token Cost      |
|-----------------|-------------------------------|-----------------|
| **High Rank**   | Full Signatures + Comments    | ~50 tokens/file |
| **Medium Rank** | Signatures Only               | ~20 tokens/file |
| **Low Rank**    | Top-level Class/Fn names only | ~10 tokens/file |
| **Zero Rank**   | File path only                | ~2 tokens/file  |

---

## 6. Risks & Mitigations

* **WASM Performance**: Parsing 500 files might take 2-3 seconds on startup.
    * *Mitigation*: Implement an incremental watcher or disk cache.
* **Language Fragmentation**: Maintaining Tree-sitter queries for 10 languages.
    * *Mitigation*: Use community-standard S-expression queries used by Neovim/Aider.
