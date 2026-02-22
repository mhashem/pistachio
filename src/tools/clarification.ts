import { type Tool } from '../types/tools.js';

/**
 * ask_user_clarification — pauses the agent loop and presents a freeform
 * text prompt to the human. The typed answer is returned as the tool result.
 *
 * The actual I/O is performed by injecting a `requestFn` callback that is
 * wired to React state in App.tsx (same bridge pattern as hitlFns).
 */
export class AskUserClarificationTool implements Tool {
  name = 'ask_user_clarification';
  description =
    'Ask the user a clarifying question and wait for their typed answer. ' +
    'Use ONLY when the intent is genuinely ambiguous and proceeding without ' +
    'clarification would likely produce wrong output. Do NOT use this for ' +
    'things you can reasonably infer from context.';
  isSafe = true;
  parameters = {
    type: 'object' as const,
    properties: {
      question: {
        type: 'string',
        description: 'The clarifying question to display to the user.',
      },
    },
    required: ['question'],
  };

  constructor(private requestFn: (question: string) => Promise<string>) {}

  async execute({ question }: { question: string }): Promise<string> {
    const answer = await this.requestFn(question);
    if (!answer.trim()) return 'User did not provide an answer — proceed with your best judgment.';
    return answer;
  }
}
