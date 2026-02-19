export interface Tool {
  name: string;
  description: string;
  parameters: Record<string, any>;
  isSafe: boolean; // If true, the tool can be executed without user confirmation
  confirmMessage?: (args: any) => string; // Optional custom confirmation message

  execute(args: any): Promise<any>;
}

export interface FileSystemTools {
  read_file(path: string): Promise<string>;

  write_file(path: string, content: string): Promise<void>;

  list_directory(path: string): Promise<string[]>;
}

export interface ShellTools {
  run_command(command: string): Promise<{ stdout: string; stderr: string; exitCode: number }>;
}
