# Pistachio - Coding Guidelines

These guidelines ensure consistency, safety, and maintainability across the Pistachio codebase. All developers and AI agents must adhere to these standards.

## 1. General Principles

*   **Type Safety**: Always use strict TypeScript. Avoid `any` at all costs. Prefer `unknown` with type guards or Zod for validation.
*   **Conciseness**: Write clean, readable code. Consolidate logic into meaningful abstractions rather than spreading state.
*   **Hexagonal Alignment**: Respect the boundary between `core`, `providers`, and `tools`.
*   **Safety First**: Never bypass path sandboxing or HITL (Human-in-the-Loop) mechanisms.

## 2. TypeScript Standards

*   **Interfaces**: Prefer `interface` for public contracts and `type` for unions/aliases.
*   **Naming**:
    *   Classes: `PascalCase` (e.g., `AgentCore`).
    *   Functions/Variables: `camelCase` (e.g., `generateResponse`).
    *   Files: `kebab-case` (e.g., `token-manager.ts`).
*   **Async/Await**: Always use `async/await` over raw Promises for better readability.

## 3. Architecture & Patterns

*   **Dependency Injection**: Inject dependencies (providers, tools) into constructors to facilitate testing.
*   **Error Handling**:
    *   Tools should return error messages as strings to the LLM rather than throwing, allowing the agent to decide how to proceed.
    *   Core logic should use `try/catch` with structured logging.
*   **Logging**: Use the `logger` service for all significant events. Log levels:
    *   `info`: High-level flow (User/Agent turns).
    *   `debug`: Technical details (Tool args, token counts).
    *   `error`: Failures and exceptions.

## 4. Testing Requirements

*   **Framework**: Use `Vitest`.
*   **Coverage**: Aim for 90%+ coverage on all core and tool logic.
*   **Mocking**: Mock LLM providers and file system operations in unit tests.
*   **File Location**: Place tests in `__tests__` directories next to the files they test.

## 5. Tool Development

*   **Safety**: Every tool must specify `isSafe: boolean`.
*   **Description**: Provide clear, detailed descriptions for tool parameters so the LLM knows how to use them.
*   **Confirmation**: Implement `confirmMessage` for unsafe tools to give the user clear visibility into side effects.

## 6. Documentation

*   **JSDoc**: Document all public classes and methods.
*   **MD Files**: Keep `.agent/*.md` files updated as the system evolves.
