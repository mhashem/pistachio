<p align="center"><img src="docs/logo.svg" width="112" alt="Pistachio logo: a cracked pistachio with a terminal prompt on the kernel"></p>

# Pistachio

A small coding agent for the terminal. It has four tools (`read`, `write`, `edit` and `bash`), a short system prompt, and sessions saved as plain JSONL. It runs on Claude, OpenAI, Gemini (Vertex AI with OAuth2) or a local Ollama model.

```
npm install && npm run build
node dist/cli.js                      # interactive
node dist/cli.js -p "why does npm test fail?"
git diff | node dist/cli.js -p "review this"
```

## Options

| | |
|---|---|
| `--provider claude\|openai\|gemini\|ollama` | pick the provider (default: the stored `provider`, else gemini) |
| `--model <id>` | pick the model |
| `-c`, `--continue` | continue the last session in this directory |
| `--yolo` | run write/edit/bash without asking (needed in `-p` mode for anything but reading) |

In a session: `/new`, `/compact` and `/exit`. Ctrl+C cancels the running turn, and pressing it twice at the prompt exits. End a line with `\` to type more lines.

## Configuration

Settings are stored with `pistachio config set <key> <value>` (`config list` shows them). The keys are `provider`, `model`, `apiKey`, `geminiApiKey`, `ollamaHost`, `maxSteps`, `geminiBaseURL`, `geminiProject` and `geminiLocation`. Environment variables (and `.env`) take precedence:

- `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`
- `OLLAMA_HOST`, `OLLAMA_MODEL`, `OLLAMA_CONTEXT_LENGTH` (sent as `num_ctx`, default 32768)
- `GEMINI_API_KEY` (Gemini Developer API; without it Gemini goes through Vertex AI with OAuth2), `GEMINI_MODEL`, `GEMINI_OAUTH2_TOKEN_URL`, `GEMINI_OAUTH2_CLIENT_ID`, `GEMINI_OAUTH2_CLIENT_SECRET`, `GEMINI_BASE_URL`, `GEMINI_PROJECT`, `GEMINI_LOCATION`
- `PISTACHIO_PROVIDER`, `PISTACHIO_HOME` (default `~/.pistachio`)

The agent reads instructions from `~/.pistachio/AGENTS.md`, and from `AGENTS.md` or `CLAUDE.md` in every directory from `/` down to the working directory. Sessions are stored in `~/.pistachio/sessions/<directory>/`.

## Code

| File | Role |
|---|---|
| `src/cli.ts` | arguments, interactive loop, approvals, rendering |
| `src/agent.ts` | the loop: one model request per step, tool calls, compaction |
| `src/tools.ts` | read, write, edit, bash |
| `src/providers.ts` | models, plus fixes for Anthropic caching and Ollama's quirks |
| `src/session.ts` | JSONL sessions |
| `src/prompt.ts` | system prompt and context files |

`npm test` runs the unit tests. `npm run eval` runs four real tasks through the built CLI; for example, `OLLAMA_MODEL=qwen3-coder:30b npm run eval -- --provider ollama`.
