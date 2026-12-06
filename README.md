<p align="center"><img src="docs/logo.svg" width="112" alt="Pistachio logo: a cracked pistachio with a terminal prompt on the kernel"></p>

<h1 align="center">Pistachio</h1>

<p align="center">
  A small coding agent for the terminal.<br>
  <a href="https://github.com/mhashem/pistachio/actions/workflows/ci.yml"><img src="https://github.com/mhashem/pistachio/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-ISC-blue.svg" alt="License: ISC"></a>
  <img src="https://img.shields.io/badge/status-pre--release-orange.svg" alt="Status: pre-release">
</p>

Pistachio has four tools (`read`, `write`, `edit` and `bash`), a short system prompt, and sessions saved as plain JSONL. It runs on Claude, OpenAI, Gemini (Developer API, or Vertex AI with OAuth2) or a local Ollama model. The whole agent is about 1,200 lines in seven files.

> **Status:** pre-release (0.x). It works and is tested, but expect rough edges and breaking changes. Treat it as a learning project as much as a tool.

## Why it's small

Pistachio started as a much bigger harness: sub-agents, orchestration, plan modes, MCP, LSP, about 19,000 lines. It never got good at its actual job, because the features kept hiding the bugs. This version, inspired by [Pi](https://github.com/badlogic/pi-mono), starts from the other end. It gives the model a few tools it already knows how to use and stays out of the way. New features have to earn their place with an eval.

## Quick start

Requires Node.js 20 or later.

```
git clone https://github.com/mhashem/pistachio.git
cd pistachio
npm install && npm run build
npm link                              # optional: puts `pistachio` on your PATH

export ANTHROPIC_API_KEY=...          # or OPENAI_API_KEY, GEMINI_API_KEY, or a local Ollama
pistachio --provider claude           # interactive
pistachio -p "why does npm test fail?"
git diff | pistachio -p "review this"
```

Without `npm link`, run `node dist/cli.js` in place of `pistachio`.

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

## How it works

| File | Role |
|---|---|
| `src/cli.ts` | arguments, interactive loop, approvals, rendering |
| `src/agent.ts` | the loop: one model request per step, tool calls, compaction |
| `src/tools.ts` | read, write, edit, bash |
| `src/providers.ts` | models, plus fixes for Anthropic caching and Ollama's quirks |
| `src/session.ts` | JSONL sessions |
| `src/prompt.ts` | system prompt and context files |

`npm test` runs the unit tests. `npm run eval` runs four real tasks through the built CLI; for example, `OLLAMA_MODEL=qwen3-coder:30b npm run eval -- --provider ollama`.

## Contributing

Contributions are welcome: bug reports, fixes, docs, new provider quirks, and honest criticism.

- **Open an issue first** for anything bigger than a small fix, so we can agree on the approach before you write code.
- **Keep it small.** Pistachio's main feature is how little there is. A change that adds a tool, a flag or a dependency needs a good reason, ideally an eval that fails without it.
- **Before opening a PR**, run:
  ```
  npm run lint
  npx prettier --check 'src/**/*.ts'
  npm run build && npm test
  ```
  If you changed the agent loop, the prompt or a provider, also run `npm run eval` against at least one model and paste the result in the PR.
- **Write one PR per change** with a clear description of what changed and why. Add a line under `[Unreleased]` in [CHANGELOG.md](CHANGELOG.md).
- **Never commit secrets.** Keys go in `.env` (gitignored) or `pistachio config set`.

## License

[ISC](LICENSE) © 2026 Mahmoud Hachem
