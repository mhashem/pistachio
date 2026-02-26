export interface Tool {
  name: string;
  description: string;
  parameters: Record<string, any>;
  isSafe: boolean; // If true, the tool can be executed without user confirmation
  confirmMessage?: (args: any) => string; // Optional custom confirmation message

  execute(args: any): Promise<any>;
}
