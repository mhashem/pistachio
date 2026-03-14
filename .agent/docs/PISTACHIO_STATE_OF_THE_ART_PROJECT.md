# PISTACHIO_STATE_OF_THE_ART_PROJECT

This document details the step-by-step transformation plan to elevate Pistachio to a state-of-the-art autonomous AI Code Agent. It outlines the architecture, code modifications, and implementation steps for four crucial "Holy Grail" features: **Persistent Semantic Index (RAG)**, **Dynamic Plan Adaptation**, **Docker Execution Sandboxing**, and **Human-Agent Co-Editing**.

---

## 1. Persistent Semantic Index (RAG / Embeddings)

**Goal:** Enable the agent to query the codebase by meaning ("Find where we parse authentication headers") rather than just literal regex matches.

### Code Modifications

1. **`src/core/indexer/embeddings.ts` (NEW)**
   - **Implementation:**
     ```typescript
     import { embed, type EmbeddingModel } from 'ai';
     import { logger } from '../logger.js';

     export async function embedText(text: string, model: EmbeddingModel<string>): Promise<number[]> {
       try {
         const { embedding } = await embed({
           model,
           value: text,
         });
         return embedding;
       } catch (error) {
         logger.error(`Embedding failed: ${error}`);
         throw error;
       }
     }
     ```
   
2. **`src/core/indexer/vector-store.ts` (NEW)**
   - **Implementation:**
     ```typescript
     import type { Database } from 'better-sqlite3';

     export interface VectorRecord {
       filepath: string;
       chunk: string;
       score?: number;
     }

     export class VectorStore {
       constructor(private db: Database) {
         this.db.exec(`
           CREATE TABLE IF NOT EXISTS embeddings (
             id INTEGER PRIMARY KEY AUTOINCREMENT,
             filepath TEXT,
             chunk TEXT,
             vector BLOB -- Stored as Float32Array
           )
         `);
       }

       add(filepath: string, chunk: string, vector: number[]) {
         const buffer = Buffer.from(new Float32Array(vector).buffer);
         this.db.prepare('INSERT INTO embeddings (filepath, chunk, vector) VALUES (?, ?, ?)')
                .run(filepath, chunk, buffer);
       }

       search(queryVector: number[], limit = 5): VectorRecord[] {
         const rows = this.db.prepare('SELECT filepath, chunk, vector FROM embeddings').all();
         const results = rows.map((row: any) => {
           const vector = new Float32Array(row.vector.buffer, row.vector.byteOffset, row.vector.byteLength / 4);
           return {
             filepath: row.filepath,
             chunk: row.chunk,
             score: this.cosineSimilarity(queryVector, Array.from(vector))
           };
         });
         return results.sort((a, b) => b.score - a.score).slice(0, limit);
       }

       private cosineSimilarity(v1: number[], v2: number[]): number {
         let dot = 0, mag1 = 0, mag2 = 0;
         for (let i = 0; i < v1.length; i++) {
           dot += v1[i] * v2[i];
           mag1 += v1[i] ** 2;
           mag2 += v2[i] ** 2;
         }
         return dot / (Math.sqrt(mag1) * Math.sqrt(mag2));
       }
     }
     ```

3. **`src/tools/semantic-search.ts` (NEW)**
   - **Implementation:**
     ```typescript
     import { Tool } from '../types/tools.js';
     import { embedText } from '../core/indexer/embeddings.js';
     import { VectorStore } from '../core/indexer/vector-store.js';

     export class SemanticSearchTool implements Tool {
       name = 'semantic_search';
       description = 'Search the codebase by semantic meaning. Use this for conceptual queries.';
       inputSchema = {
         type: 'object',
         properties: { query: { type: 'string' } },
         required: ['query']
       };

       constructor(private vectorStore: VectorStore, private model: any) {}

       async execute({ query }: { query: string }) {
         const vector = await embedText(query, this.model);
         const results = await this.vectorStore.search(vector);
         return results.map(r => `[${r.filepath}]:\n${r.chunk}`).join('\n---\n');
       }
     }
     ```

### Step-by-Step Implementation
1. Add AI SDK embedding dependencies (`@ai-sdk/openai` or `gemini` embeddings support).
2. Create the `VectorStore` class to integrate with `SessionStore`'s SQLite instance.
3. Write a background worker in `ContextManager` that watches for file changes and asynchronously chunks files and updates embeddings.
4. Implement and register the `SemanticSearchTool` in `cli.ts`.
5. Update `PromptBuilder.ts` to instruct the agent to use `semantic_search` for conceptual queries.

---

## 2. Dynamic Plan Adaptation (Reactive Orchestration)

**Goal:** Allow the agent to mutate its execution DAG mid-flight if it encounters unexpected roadblocks or discovers the task requires more steps.

### Code Modifications

1. **`src/core/orchestration/types.ts`**
   - **Update:** Add `modify_plan` event type to `PipelineEventType`.
   - **Implementation Detail:**
     ```typescript
     export interface PlanMutation {
       action: 'add_step' | 'remove_step' | 'modify_step';
       step: PlanStep;
     }
     ```

2. **`src/tools/plan-modify.ts` (NEW)**
   - **Implementation:**
     ```typescript
     import { Tool } from '../types/tools.js';
     import { SharedState, PlanStep } from '../core/orchestration/types.js';

     export class ModifyPlanTool implements Tool {
       name = 'modify_plan';
       description = 'Modify the current execution plan DAG mid-flight if new requirements emerge.';
       inputSchema = {
         type: 'object',
         properties: {
           action: { type: 'string', enum: ['add_step', 'remove_step', 'modify_step'] },
           order: { type: 'number' },
           description: { type: 'string' },
           files: { type: 'array', items: { type: 'string' } },
           outcome: { type: 'string' },
           dependencies: { type: 'array', items: { type: 'number' } }
         },
         required: ['action', 'order']
       };

       constructor(private state: SharedState) {}

       async execute(args: any) {
         if (!this.state.plan) return 'Error: No active plan found to modify.';
         
         const { action, order, ...details } = args;
         if (action === 'add_step') {
           this.state.plan.steps.push({ order, ...details } as PlanStep);
         } else if (action === 'remove_step') {
           this.state.plan.steps = this.state.plan.steps.filter(s => s.order !== order);
         } else {
           const idx = this.state.plan.steps.findIndex(s => s.order === order);
           if (idx !== -1) this.state.plan.steps[idx] = { ...this.state.plan.steps[idx], ...details };
         }
         return `Plan successfully updated: ${action} at order ${order}.`;
       }
     }
     ```

3. **`src/core/orchestration/scheduler.ts`**
   - **Update:** The `PipelineScheduler` must be made fully reactive. Instead of a static `steps` array, it should subscribe to the `SharedState.plan`.
   - **Implementation Detail:** If a `modify_plan` tool is executed, the scheduler dynamically pauses the current loop, recomputes the DAG dependencies, and resumes.

### Step-by-Step Implementation
1. Define `PlanMutation` types and update `SharedState`.
2. Implement `ModifyPlanTool` and register it ONLY for `build` and `plan` profiles.
3. Refactor `PipelineScheduler.execute` to evaluate the step list dynamically on each `while` iteration, rather than caching `totalSteps` upfront.
4. Update `buildImplementerPrompt` to inform the agent: "If you realize the plan is missing a crucial step (e.g., install a dependency), use `modify_plan` to add it before continuing."

---

## 3. Execution Sandboxing (Docker Integration)

**Goal:** Provide true isolation by running `run_shell_command` inside an ephemeral Docker container, protecting the host OS.

### Code Modifications

1. **`src/sandbox/docker-runtime.ts` (NEW)**
   - **Implementation:**
     ```typescript
     import { spawn } from 'child_process';
     import { SandboxRuntime } from './sandbox.js';

     export class DockerRuntime implements SandboxRuntime {
       private containerId?: string;

       async start(workspacePath: string, image = 'node:22-alpine') {
         return new Promise<void>((resolve, reject) => {
           const docker = spawn('docker', [
             'run', '-d', '-it', '--rm',
             '-v', `${workspacePath}:/workspace`,
             '-w', '/workspace',
             image, 'sh'
           ]);
           docker.stdout.on('data', (data) => {
             this.containerId = data.toString().trim();
             resolve();
           });
           docker.stderr.on('data', (data) => reject(new Error(data.toString())));
         });
       }

       async execute(command: string) {
         if (!this.containerId) throw new Error('Docker container not started');
         return new Promise<string>((resolve) => {
           const exec = spawn('docker', ['exec', this.containerId, 'sh', '-c', command]);
           let output = '';
           exec.stdout.on('data', (d) => output += d.toString());
           exec.stderr.on('data', (d) => output += d.toString());
           exec.on('close', () => resolve(output));
         });
       }

       async stop() {
         if (this.containerId) {
           spawn('docker', ['kill', this.containerId]);
         }
       }
     }
     ```

2. **`src/core/config.ts`**
   - **Update:** Add `sandbox.type` (`'local'`, `'bwrap'`, `'docker'`) and `sandbox.dockerImage`.

3. **`src/tools/shell.ts`**
   - **Update:** Abstract the command execution to interface with `SandboxRuntime`. If Docker is configured, route commands via `DockerRuntime.execute()`.

### Step-by-Step Implementation
1. Add Docker configuration fields to `ConfigSchema`.
2. Implement `DockerRuntime` with start, execute, and stop lifecycle methods.
3. Update `cli.ts` to initialize `DockerRuntime` if enabled, mounting the current git root as a volume.
4. Update `RunShellCommandTool` to dispatch to the active runtime interface.
5. Ensure cleanup (`docker rm -f`) on CLI exit events (Ctrl+C).

---

## 4. Human-Agent Co-Editing (Live Intervention)

**Goal:** Allow developers to pause the agent mid-turn, manually edit files, and resume the agent with updated context.

### Code Modifications

1. **`src/ui/App.tsx`**
   - **Update:** Add a global `P` keybind to transition to a `paused` AppPhase.
   - **Implementation Detail:**
     ```typescript
     | { type: 'paused'; resume: (message?: string) => void }
     ```
   - When paused, render a `PauseMenu.tsx` component allowing the user to type a message (e.g., "I just fixed the type error manually, skip step 3").

2. **`src/core/orchestration/scheduler.ts`**
   - **Update:** Add `pause()` and `resume()` methods.
   - **Implementation Detail:** The `while` loop checks `this.isPaused`. If true, it awaits a `resumePromise` before launching new steps.

3. **`src/core/agent.ts`**
   - **Update:** Allow injection of out-of-band context during a paused state.
   - **Implementation Detail:** 
     ```typescript
     public injectIntervention(message: string) {
       this.messages.push({ role: 'user', content: `[HUMAN INTERVENTION]: ${message}` });
     }
     ```

### Step-by-Step Implementation
1. Add `isPaused` state and `pause()` / `resume()` methods to `PipelineScheduler`.
2. Map the `P` key in `App.tsx` to dispatch a `PAUSE_RUN` action.
3. Build `PauseMenu.tsx` (using Ink) to display: "Pipeline Paused. You can safely edit files. Type a message to resume:".
4. On resume, call `agent.injectIntervention(msg)`, clear the pause state, and resolve the scheduler's lock.
5. Re-run `ContextManager` sync on resume to ensure the agent's LSP and file trees reflect the human's manual edits.

---

## 5. OpenTelemetry (OTEL) Tracing & Observability

**Goal:** Move from text-based logging to industrial-grade distributed tracing. This allows developers to debug multi-agent flows in tools like Langfuse or Honeycomb.

### Code Modifications

1. **`src/core/telemetry.ts` (NEW)**
   - **Implementation:**
     ```typescript
     import { trace, type Span, SpanStatusCode } from '@opentelemetry/api';

     const tracer = trace.getTracer('pistachio-core');

     export async function traceToolCall<T>(
       toolName: string, 
       args: any, 
       fn: () => Promise<T>
     ): Promise<T> {
       return tracer.startActiveSpan(`tool.${toolName}`, async (span: Span) => {
         span.setAttribute('tool.args', JSON.stringify(args));
         try {
           const result = await fn();
           span.setStatus({ code: SpanStatusCode.OK });
           return result;
         } catch (error: any) {
           span.setStatus({ code: SpanStatusCode.ERROR, message: error.message });
           span.recordException(error);
           throw error;
         } finally {
           span.end();
         }
       });
     }

     export async function traceAgentTurn<T>(
       role: string, 
       turn: number, 
       fn: () => Promise<T>
     ): Promise<T> {
       return tracer.startActiveSpan(`agent.${role}.turn_${turn}`, async (span: Span) => {
         try {
           const result = await fn();
           span.setStatus({ code: SpanStatusCode.OK });
           return result;
         } finally {
           span.end();
         }
       });
     }
     ```

2. **`src/core/llm-stream.ts`**
   - **Update:** Wrap the `generate` and `stream` methods in a parent span that captures the prompt and response as metadata.

### Step-by-Step Implementation
1. Install OpenTelemetry SDK and a chosen exporter (e.g., OTLP or Langfuse).
2. Initialize the global Tracer in `cli.ts`.
3. Wrap the `Orchestrator` execution loops in traces.
4. Add an environment variable `PISTACHIO_TRACE_URL` to enable/disable external exporting.

---

## 6. Vision-Driven UI Verification (Vision Loop)

**Goal:** Allow the agent to "see" the frontend code it writes, enabling it to fix CSS bugs, layout shifts, and broken UI components.

### Code Modifications

1. **`src/tools/browser.ts` (NEW)**
   - **Implementation:**
     ```typescript
     import { chromium } from 'playwright';
     import { Tool } from '../types/tools.js';

     export class BrowserTool implements Tool {
       name = 'browser_screenshot';
       description = 'Capture a high-fidelity screenshot of a local or remote URL for visual verification.';
       inputSchema = {
         type: 'object',
         properties: { 
           url: { type: 'string', description: 'URL to capture (e.g. http://localhost:3000)' } 
         },
         required: ['url']
       };

       async execute({ url }: { url: string }) {
         const browser = await chromium.launch();
         const page = await browser.newPage();
         await page.goto(url);
         const buffer = await page.screenshot({ fullPage: true });
         await browser.close();
         return `Screenshot captured. Format: Base64 PNG. Content: ${buffer.toString('base64').slice(0, 100)}...`;
       }
     }
     ```

2. **`src/core/agent.ts`**
   - **Update:** Enable support for multi-modal messages (passing images to the LLM) if the active model supports it.

### Step-by-Step Implementation
1. Add `playwright` dependency.
2. Implement `BrowserTool` and register it in `cli.ts`.
3. Update the `Verifier` prompt: "If the task involves a UI change, use `browser_screenshot` to capture the result and verify visual correctness."
4. Add a "Visual Review" gate to the `Orchestrator` for frontend tasks.

---

## 7. Connective Tissue & Glue Code

These are the modifications to existing files required to make the NEW components functional.

### A. RAG: Background Indexer (`src/core/context-manager.ts`)
- **Modification:** Add `syncEmbeddings()` to the `loadContext` flow.
- Loop through `workspaceFiles`, chunk them using `chunkFile`, and store in `VectorStore`.

### B. Orchestration: Reactive Scheduler (`src/core/orchestration/scheduler.ts`)
- **Modification:** Refactor `execute()` to evaluate `this.state.plan.steps` on every loop iteration.
- Add `pause()` and `resume()` methods that control a `Promise` resolver.

### C. UI: Global Pause Handler (`src/ui/App.tsx`)
- **Modification:**
  - Add `paused` to `AppPhase`.
  - Add `useInput` hook for the `P` key.
  - Update `render()` to show `PauseMenu` when state is `paused`.

### D. Vision: Multi-modal Messages (`src/core/agent.ts`)
- **Modification:** Update `persistMessage` and `pruneForAISDK` to support `image` parts in the AI SDK `ModelMessage` array.

---
*End of Complete Blueprint*