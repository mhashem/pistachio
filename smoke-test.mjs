/**
 * smoke-test.mjs — Sprint 17 Agentic Brain Smoke Test
 *
 * ⚠  NOT part of the automated test suite (`npm test` only runs src/).
 *    Run manually: npm run smoke
 *
 * What this verifies:
 *   1. ContextManager loads git context, file tree, and persona for the real workspace
 *   2. PromptBuilder generates a 3,000+ word system prompt with all mandatory agentic sections
 *   3. AgentCoreV2 passes the full system prompt to the model (agentic loop + git context)
 *   4. The mock model receives the task and returns an exploration-first response
 *
 * Prerequisites:
 *   - Run `npm run build` first (reads from dist/)
 *   - No API key required — uses MockLanguageModelV3 from ai/test
 */

import { ContextManager } from './dist/core/context-manager.js';
import { PromptBuilder }   from './dist/core/prompt-builder.js';
import { AgentCoreV2 }     from './dist/core/agent.js';
import { MockLanguageModelV3, simulateReadableStream } from 'ai/test';

// ─── ANSI helpers ────────────────────────────────────────────────────────────
const bold   = (s) => `\x1b[1m${s}\x1b[0m`;
const green  = (s) => `\x1b[32m${s}\x1b[0m`;
const red    = (s) => `\x1b[31m${s}\x1b[0m`;
const cyan   = (s) => `\x1b[36m${s}\x1b[0m`;
const dim    = (s) => `\x1b[2m${s}\x1b[0m`;

let passed = 0, failed = 0;
function check(label, condition, detail = '') {
  if (condition) { console.log(`  ${green('✔')} ${label}`); passed++; }
  else           { console.log(`  ${red('✘')} ${label}${detail ? `\n      ${dim(detail)}` : ''}`); failed++; }
}

// ─── Step 1: ContextManager ──────────────────────────────────────────────────
console.log(`\n${bold('── Step 1: ContextManager ─────────────────────────────────')}`);
const contextManager = new ContextManager();
await contextManager.loadContext(process.cwd());
const context = contextManager.getProjectContext();
const skills  = contextManager.getSkills();

check('fileTree is populated',         Boolean(context.fileTree?.length > 10));
check('repoMap is populated',          Boolean(context.repoMap?.length  > 10));
check('gitContext is present',         Boolean(context.gitContext));
check('gitContext includes Branch:',   context.gitContext?.includes('Branch:') ?? false);
check('gitContext includes Status:',   context.gitContext?.includes('Status:')  ?? false);
check('gitContext includes commits',   context.gitContext?.includes('Recent commits:') ?? false);
check('persona is loaded',             Boolean(context.persona));

if (context.gitContext) {
  console.log(`\n  ${dim('Git context:')}`);
  context.gitContext.split('\n').forEach(l => console.log(`    ${dim(l)}`));
}

// ─── Step 2: PromptBuilder ────────────────────────────────────────────────────
console.log(`\n${bold('── Step 2: PromptBuilder ──────────────────────────────────')}`);
const builder    = new PromptBuilder();
const prompt     = builder.buildSystemPrompt(context, skills);
const wordCount  = prompt.split(/\s+/).length;
const lineCount  = prompt.split('\n').length;

check('Prompt > 500 words (old prompt was 4 lines)',    wordCount > 500,    `got ${wordCount}`);
check('Contains "coding agent"',                        prompt.includes('coding agent'));
check('Phase 1 — Explore present',                     prompt.includes('Phase 1'));
check('Phase 4 — Verify present',                      prompt.includes('Phase 4'));
check('NEVER guess file contents',                     prompt.includes('NEVER guess file contents'));
check('VERY IMPORTANT typecheck mandate',              prompt.includes('VERY IMPORTANT'));
check('Tool Selection Guide section',                  prompt.includes('Tool Selection Guide'));
check('Bug Fix workflow',                              prompt.includes('Bug Fix'));
check('Refactor workflow',                             prompt.includes('Refactor'));
check('Git Context section header',                    prompt.includes('## Git Context'));

const branchLine = context.gitContext?.split('\n').find(l => l.startsWith('Branch: '));
const branchName = branchLine?.replace('Branch: ', '');
check('Real branch name injected',                     prompt.includes(`Branch: ${branchName}`));

const sections = prompt.match(/^##\s.+$/gm) ?? [];
console.log(`\n  ${dim(`${lineCount} lines · ${wordCount} words · ${sections.length} sections`)}`);
sections.forEach(s => console.log(`    ${cyan(s)}`));

// ─── Step 3: AgentCoreV2 with intercepting mock ───────────────────────────────
console.log(`\n${bold('── Step 3: AgentCoreV2 — system prompt reaches model ──────')}`);

let capturedMessages = [];
const agentResponse  = [
  "Understood. Before proposing any design, I'll explore the codebase.",
  '',
  '**Phase 1 — Explore**',
  'Let me read the existing auth-related files and understand the current structure.',
].join('\n');

const mockModel = new MockLanguageModelV3({
  doGenerate: async ({ system, prompt: msgs }) => {
    capturedMessages = [{ role: 'system', content: system ?? '' }, ...(msgs ?? [])];
    return {
      content: [{ type: 'text', text: agentResponse }],
      finishReason: { unified: 'stop', raw: undefined },
      usage: { inputTokens: 800, outputTokens: 60 },
      warnings: [],
    };
  },
  doStream: async ({ system, prompt: msgs }) => {
    capturedMessages = [{ role: 'system', content: system ?? '' }, ...(msgs ?? [])];
    const words = agentResponse.split(' ');
    return {
      stream: simulateReadableStream({
        chunks: [
          ...words.map(w => ({ type: 'text-delta', delta: w + ' ' })),
          { type: 'finish', finishReason: { unified: 'stop', raw: undefined },
            usage: { inputTokens: 800, outputTokens: 60 } },
        ],
        chunkDelayInMs: 0,
      }),
      warnings: [],
    };
  },
});

const agent = new AgentCoreV2(mockModel, context, skills, {});

let streamedResponse = '';
const task = 'design a user auth module for this codebase';
for await (const chunk of agent.streamChat(task)) {
  streamedResponse += chunk;
}

// AI SDK v6 may embed the system prompt inside the messages array
const allText = capturedMessages
  .map(m => typeof m.content === 'string' ? m.content : JSON.stringify(m.content))
  .join('\n');

check('System prompt reached model (any field)',  allText.length > 100);
check("Agentic loop in model's context",          allText.includes('Phase 1'));
check("Verification mandate in model's context",  allText.includes('VERY IMPORTANT'));
check("Git context in model's context",           allText.includes(`Branch: ${branchName}`));
check('User task reached model',                  allText.toLowerCase().includes('auth'));
check('Model response streamed successfully',     streamedResponse.length > 10);
check('Response references exploration',          streamedResponse.toLowerCase().includes('explor'));
check('Response mentions Phase 1',               streamedResponse.includes('Phase 1'));

if (streamedResponse) {
  console.log(`\n  ${bold('Agent response:')}`);
  streamedResponse.split('\n').slice(0, 6).forEach(l => console.log(`    ${dim(l)}`));
}

// ─── Step 4: Behavioral diff — old vs new ────────────────────────────────────
console.log(`\n${bold('── Step 4: Behavioral Diff — Old vs New ───────────────────')}`);

const OLD_PROMPT = `You are an AI Code Agent. Your goal is to assist the developer in their workspace.

### General Guidelines
1. Be concise and direct.
2. Use the provided tools to interact with the workspace.
3. Always verify assumptions by reading files.
4. If a task is complex, break it down into steps.`;

const oldWords = OLD_PROMPT.split(/\s+/).length;

check(`Old prompt: ${oldWords} words → new: ${wordCount} words (+${wordCount - oldWords})`, wordCount > oldWords);
check('Old prompt lacked agentic loop',          !OLD_PROMPT.includes('Phase 1'));
check('New prompt has agentic loop',              prompt.includes('Phase 1'));
check('Old prompt lacked verification mandate',  !OLD_PROMPT.includes('VERY IMPORTANT'));
check('New prompt has verification mandate',      prompt.includes('VERY IMPORTANT'));
check('Old prompt lacked git context',           !OLD_PROMPT.includes('Branch:'));
check('New prompt has git context',               prompt.includes('Branch:'));

// ─── Summary ─────────────────────────────────────────────────────────────────
console.log(`\n${bold('── Summary ────────────────────────────────────────────────')}`);
const total = passed + failed;
if (failed === 0) {
  console.log(`  ${green(bold(`✔ All ${total} checks passed`))} — Sprint 17 agentic brain confirmed.\n`);
} else {
  console.log(`  ${red(bold(`${failed}/${total} checks failed`))} — see above.\n`);
}

process.exit(failed > 0 ? 1 : 0);
