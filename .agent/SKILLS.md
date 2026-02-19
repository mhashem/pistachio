# Pistachio Agent Skills

This document defines the specialized skills and workflows for AI agents contributing to the Pistachio project.

## [implement-feature]

### Description

Guided workflow for implementing new features or refactoring existing ones in the Pistachio codebase.

### Instructions

1. **Check Plan**: Read `PLAN.md` to see if the feature is part of an existing roadmap.
2. **Initialize Plan**: If the feature is not in `PLAN.md`, create a new section or a separate document detailing the implementation steps.
3. **Adhere to Architecture**: Follow the specifications in `ARCHITECTURE.md`. Ensure strict separation between `core`, `providers`, and `tools`.
4. **Test-Driven Development**:
    * Create unit tests in `src/**/__tests__/`.
    * Ensure 90%+ code coverage for the new logic.
    * Run `npm test` to verify.
5. **Run Linting**: Ensure code quality by running `npm run lint` and fixing any issues.
6. **Run Build**: Ensure the project builds successfully with `npm run build`.
7. **Run Prettier**: Format the code using `npm run format` to maintain consistency.
8. **Quality Check**:
    * Avoid `any`.
    * Ensure proper logging using the `logger` service.
    * Implement robust error handling within the tool/provider.
6. **Version Management**: Increment the minor version in `package.json` upon completion of a major phase or feature.

---

## [manage-incident]

### Description

Workflow for documenting and resolving bugs or system crashes.

### Instructions

1. **Analyze**: Identify the root cause from the error stack or `.agent/logs/debug.log`.
2. **Document**: Add a new entry to `ERRORS.md`.
    * Include Symptoms, Root Cause, and Resolution.
    * Separate entries with a dashed line (`---`).
3. **Fix**: Apply the code change and verify with a test case.

---

## [add-llm-provider]

### Description

Instructions for extending the system with a new Large Language Model provider.

### Instructions

1. **Interface Alignment**: Ensure the new provider implements the `LLMProvider` interface from `src/types/provider.ts`.
2. **SDK Integration**: Install the necessary official SDK.
3. **Implementation**: Create the provider in `src/providers/`. Implement both `generateResponse` and `streamResponse`.
4. **CLI Registration**: Update `src/cli.ts` to allow users to select and configure the new provider.
5. **Config**: Update `src/core/config.ts` if specific configuration keys are required for the new provider.

---

## [add-new-tool]

### Description

Step-by-step guide for adding a new workspace tool to the agent's capabilities.

### Instructions

1. **Define Interface**: If the tool belongs to a new category, update `src/types/tools.ts`.
2. **Implement Tool**: Create or update a file in `src/tools/` (e.g., `src/tools/web.ts`).
    * Inherit from the `Tool` interface.
    * Specify `name`, `description`, `parameters` (JSON Schema).
    * Set `isSafe` (True for read-only, False for side-effects).
    * Implement `confirmMessage` if `isSafe` is false.
3. **Path Validation**: If the tool interacts with the file system, always use the `validatePath` helper.
4. **Register Tool**: In `src/cli.ts`, instantiate the tool and register it with `registerToolWithFeedback`.
5. **Test**: Create a unit test in `src/tools/__tests__/` to verify the tool's execution and error handling.

---

## [context-enrichment]

### Description

Guidelines for updating project documentation and agent guidance.

### Instructions

1. **Project Context**: Update `.agent/PROJECT.md` when the project's scope or purpose changes.
2. **Skill Evolution**: Update `.agent/SKILLS.md` when new workflows are established or existing ones are refined.
3. **Architecture Sync**: Ensure `.agent/ARCHITECTURE.md` remains the source of truth for structural decisions.
