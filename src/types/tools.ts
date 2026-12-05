export interface Tool {
  name: string;
  description: string;
  parameters: Record<string, any>;
  isSafe: boolean; // If true, the tool can be executed without user confirmation
  confirmMessage?: (args: any) => string; // Optional custom confirmation message

  /** `abortSignal` fires when the user cancels the turn; long-running tools should stop. */
  execute(args: any, options?: { abortSignal?: AbortSignal }): Promise<any>;
}
