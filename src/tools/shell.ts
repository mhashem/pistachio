import { exec } from 'child_process';
import { promisify } from 'util';
import { Tool } from '../types/tools.js';

const execPromise = promisify(exec);

export class RunShellCommandTool implements Tool {
  name = 'run_shell_command';
  description = 'Execute a shell command in the workspace.';
  isSafe = false;
  parameters = {
    type: 'object',
    properties: {
      command: { type: 'string', description: 'The shell command to execute.' },
    },
    required: ['command'],
  };

  confirmMessage = (args: any) => `Agent wants to run shell command: "${args.command}"`;

  async execute({ command }: { command: string }): Promise<string> {
    try {
      const { stdout, stderr } = await execPromise(command);
      return `stdout:${stdout}stderr:${stderr}`;
    } catch (error: any) {
      return `Error: ${error.message}stdout: ${error.stdout}stderr: ${error.stderr}`;
    }
  }
}
