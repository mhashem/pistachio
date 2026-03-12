import { spawn, type ChildProcess } from 'child_process';
import { Tool } from '../types/tools.js';
import { logger } from '../core/logger.js';

const EXECUTION_TIMEOUT = 30_000; // 30 seconds
const RESULT_MARKER = '__PISTACHIO_RESULT__';
const ERROR_MARKER = '__PISTACHIO_ERROR__';
const READY_MARKER = '__PISTACHIO_READY__';

/**
 * Persistent REPL tool — evaluates code with state preserved across calls.
 * Variables and functions defined in one call are available in subsequent calls.
 */
export class NotebookTool implements Tool {
  name = 'notebook';
  description =
    'Execute JavaScript/Node.js code in a persistent REPL. ' +
    'State is preserved across calls — variables, functions, and imports ' +
    'defined in one call are available in the next. ' +
    'Use for quick calculations, data transformation, API testing, or prototyping.';
  isSafe = false;
  parameters = {
    type: 'object',
    properties: {
      code: {
        type: 'string',
        description: 'JavaScript/Node.js code to execute.',
      },
    },
    required: ['code'],
  };

  confirmMessage = (args: any) => {
    const code = String(args.code ?? '');
    const preview = code.length > 100 ? code.slice(0, 100) + '...' : code;
    return `Agent wants to execute code in notebook:\n${preview}`;
  };

  private process: ChildProcess | null = null;
  private initialized = false;

  private getProcess(): ChildProcess {
    if (this.process && !this.process.killed) {
      return this.process;
    }

    this.process = spawn('node', ['--interactive'], {
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, NODE_NO_READLINE: '1' },
    });

    this.process.on('exit', (code) => {
      logger.debug(`Notebook process exited with code ${code}`);
      this.process = null;
      this.initialized = false;
    });

    this.initialized = false;
    return this.process;
  }

  async execute({ code }: { code: string }): Promise<string> {
    const proc = this.getProcess();

    if (!proc.stdin || !proc.stdout || !proc.stderr) {
      throw new Error('Failed to access notebook process streams.');
    }

    const procStdout = proc.stdout!;
    const procStderr = proc.stderr!;
    const procStdin = proc.stdin!;

    return new Promise<string>((resolve) => {
      let stdout = '';
      let stderr = '';
      let resolved = false;

      const timer = setTimeout(() => {
        if (!resolved) {
          resolved = true;
          resolve(
            `Execution timed out after ${EXECUTION_TIMEOUT / 1000}s.\n` +
              (stdout ? `Partial output:\n${stdout}` : 'No output captured.'),
          );
        }
      }, EXECUTION_TIMEOUT);

      const onStdout = (chunk: Buffer) => {
        const text = chunk.toString();
        stdout += text;

        // Check for result or error markers
        if (stdout.includes(RESULT_MARKER) || stdout.includes(ERROR_MARKER)) {
          cleanup();

          if (stdout.includes(ERROR_MARKER)) {
            const errorIdx = stdout.indexOf(ERROR_MARKER);
            const beforeError = stdout.slice(0, errorIdx).trim();
            const errorMsg = stdout.slice(errorIdx + ERROR_MARKER.length).trim();
            const output = beforeError
              ? `Output:\n${beforeError}\n\nError: ${errorMsg}`
              : `Error: ${errorMsg}`;
            resolve(output);
          } else {
            const resultIdx = stdout.indexOf(RESULT_MARKER);
            const beforeResult = stdout.slice(0, resultIdx).trim();
            const resultValue = stdout.slice(resultIdx + RESULT_MARKER.length).trim();

            const parts: string[] = [];
            if (beforeResult) parts.push(beforeResult);
            if (resultValue && resultValue !== 'undefined') {
              parts.push(`Result: ${resultValue}`);
            }
            resolve(
              parts.length > 0 ? parts.join('\n') : 'Code executed successfully (no output).',
            );
          }
        }
      };

      const onStderr = (chunk: Buffer) => {
        stderr += chunk.toString();
      };

      const cleanup = () => {
        if (resolved) return;
        resolved = true;
        clearTimeout(timer);
        procStdout.removeListener('data', onStdout);
        procStderr.removeListener('data', onStderr);
      };

      procStdout.on('data', onStdout);
      procStderr.on('data', onStderr);

      // Wrap code to capture result with markers
      const wrappedCode = `
(async () => {
  try {
    const __result = await (async () => { ${code} })();
    if (__result !== undefined) {
      process.stdout.write('${RESULT_MARKER}' + JSON.stringify(__result) + '\\n');
    } else {
      process.stdout.write('${RESULT_MARKER}undefined\\n');
    }
  } catch (__e) {
    process.stdout.write('${ERROR_MARKER}' + (__e instanceof Error ? __e.message : String(__e)) + '\\n');
  }
})();
`.trim();

      procStdin.write(wrappedCode + '\n');
    });
  }

  /** Kill the persistent REPL process. Call on session cleanup. */
  dispose(): void {
    if (this.process && !this.process.killed) {
      this.process.kill();
      this.process = null;
      this.initialized = false;
      logger.debug('Notebook process disposed');
    }
  }
}
