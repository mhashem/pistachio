# Pistachio — Bun Migration Plan

This document outlines the strategy for migrating **Pistachio** from the Node.js runtime to [Bun](https://bun.sh).
The goal is to leverage Bun's superior performance, built-in TypeScript execution, and optimized tooling (package
manager, test runner, bundler).

---

## 1. Why Migrate to Bun?

* **Speed**: Faster startup times for the CLI and significantly faster dependency installation.
* **Built-in TS Support**: Eliminates the need for `tsc` / `ts-node` during development and reduces build complexity.
* **Optimized Tooling**:
    * `bun install`: Much faster than `npm install`.
    * `bun test`: Built-in Vitest-compatible test runner that is often 10-100x faster.
    * `bun build`: Native bundler for generating standalone binaries.
* **Native APIs**: Access to highly optimized APIs like `Bun.file`, `Bun.write`, and `Bun.$` (Bun Shell).

---

## 2. Current State vs. Target State

| Component           | Current (Node.js)      | Target (Bun)             |
|---------------------|------------------------|--------------------------|
| **Runtime**         | Node.js 20+            | Bun 1.x                  |
| **Package Manager** | npm                    | Bun                      |
| **Transpiler**      | `tsc` (TypeScript 5.x) | Native Bun Transpiler    |
| **Test Runner**     | Vitest                 | Bun Test                 |
| **Shell Commands**  | `child_process.exec`   | `Bun.$` (Bun Shell)      |
| **File I/O**        | `fs/promises`          | `Bun.file` / `Bun.write` |
| **Module System**   | ESM                    | ESM                      |

---

## 3. Migration Phases

### Phase 1: Environment & Tooling

*   [ ] Install Bun (`curl -fsSL https://bun.sh/install | bash`).
*   [ ] Replace `package-lock.json` with `bun.lockb` (`bun install`).
*   [ ] Update `package.json` scripts:
    * `build`: Switch to `bun build` or keep `tsc` for type checking only.
    * `test`: Switch to `bun test`.
    * `start`: Switch to `bun src/cli.ts`.
*   [ ] Configure `bunfig.toml` if specific runtime settings are needed.

### Phase 2: Native API Optimization

*   [ ] **`src/tools/shell.ts`**: Refactor `RunShellCommandTool` to use `Bun.$`. It handles piping and escaping more
    safely and performantly than `child_process`.
*   [ ] **`src/tools/file-system.ts`**: Transition from `fs/promises` to `Bun.file()` and `Bun.write()`.
*   [ ] **`src/ui/helpers.ts`**: Replace `node:http`/`node:https` dynamic imports with the native `fetch` API (which Bun
    implements natively and performantly).

### Phase 3: Test Migration

*   [ ] Transition from Vitest to `bun test`.
*   [ ] Verify all 142 tests pass under the Bun runtime. Bun's test runner is mostly compatible with Vitest/Jest
    globals (`describe`, `it`, `expect`).
*   [ ] Update `src/**/__tests__/*.test.ts` to remove Vitest-specific imports if necessary.

### Phase 4: Binary Distribution

*   [ ] Use `bun build --compile --outfile pistachio src/cli.ts` to generate a single-file executable.
*   [ ] Update `README.md` with Bun installation and execution instructions.

---

## 4. Risks & Mitigations

* **Compatibility**: Some dependencies like `ink` or `@inkjs/ui` might have Node-specific assumptions.
    * *Mitigation*: Verify Ink compatibility with Bun early in Phase 1. Bun aims for 90%+ Node API coverage.
* **Testing Deviations**: `bun test` might have slight differences in mocking or snapshot behavior compared to Vitest.
    * *Mitigation*: Run the test suites side-by-side during Phase 3 to catch regressions.
* **Type Safety**: Bun executes TS but doesn't perform type checking at runtime.
    * *Mitigation*: Retain `tsc --noEmit` in the lint/build process to ensure type integrity.

---

## 5. Success Criteria

1. `bun install` successfully generates `bun.lockb` and installs all dependencies.
2. `bun src/cli.ts chat` starts the interactive session without Ink rendering glitches.
3. All 142 unit tests pass using `bun test`.
4. Tool execution (`read_file`, `run_shell_command`) is confirmed working via the Bun-native equivalents.
5. Version is bumped to `0.1.16` to signal the runtime shift.
