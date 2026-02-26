import * as path from 'path';
import { exec } from 'child_process';
import { promisify } from 'util';
import * as fs from 'fs/promises';
import { tmpdir } from 'os';
import { logger } from './logger.js';

const execAsync = promisify(exec);

export interface ValidationResult {
  valid: boolean;
  error?: string;
}

/**
 * Validates the syntax of a given content based on file extension.
 * Supports TypeScript/JavaScript (via TS compiler), Python (via py_compile), and Go (via gofmt).
 */
export async function validateSyntax(filePath: string, content: string): Promise<ValidationResult> {
  const ext = path.extname(filePath);

  switch (ext) {
    case '.ts':
    case '.tsx':
    case '.js':
    case '.jsx':
      return await validateJSTS(content, ext);
    case '.py':
      return await validatePython(content);
    case '.go':
      return await validateGo(content);
    default:
      // Unsupported extension, skip validation
      return { valid: true };
  }
}

async function validateJSTS(content: string, ext: string): Promise<ValidationResult> {
  try {
    // Dynamic import to avoid heavy startup cost if not needed
    const ts = await import('typescript');
    const isTS = ext === '.ts' || ext === '.tsx';
    const isJSX = ext === '.tsx' || ext === '.jsx';

    const result = ts.default.createSourceFile(
      'test' + ext,
      content,
      ts.default.ScriptTarget.Latest,
      true,
      isTS
        ? isJSX
          ? ts.default.ScriptKind.TSX
          : ts.default.ScriptKind.TS
        : isJSX
          ? ts.default.ScriptKind.JSX
          : ts.default.ScriptKind.JS,
    );

    const diagnostics = (result as any).parseDiagnostics;
    if (diagnostics && diagnostics.length > 0) {
      const first = diagnostics[0];
      const message = ts.default.flattenDiagnosticMessageText(first.messageText, '\n');
      const { line, character } = result.getLineAndCharacterOfPosition(first.start!);
      return {
        valid: false,
        error: `Syntax error at line ${line + 1}, col ${character + 1}: ${message}`,
      };
    }

    return { valid: true };
  } catch (err: unknown) {
    logger.debug(`JS/TS validation failed: ${err}`);
    return { valid: true }; // Fallback to valid on internal tool error
  }
}

async function validatePython(content: string): Promise<ValidationResult> {
  const tmpFile = path.join(tmpdir(), `validate-${Date.now()}.py`);
  try {
    await fs.writeFile(tmpFile, content);
    await execAsync(`python3 -m py_compile ${tmpFile}`, { timeout: 10_000 });
    return { valid: true };
  } catch (err: any) {
    // python3 not installed → skip validation
    if (err.code === 'ENOENT' || err.message?.includes('not found')) {
      return { valid: true };
    }
    const error = err.stderr || err.stdout || String(err);
    return { valid: false, error: error.replace(new RegExp(tmpFile, 'g'), 'file').trim() };
  } finally {
    try {
      await fs.unlink(tmpFile);
    } catch {}
    try {
      await fs.unlink(tmpFile + 'c');
    } catch {}
    try {
      await fs.rm(path.join(path.dirname(tmpFile), '__pycache__'), {
        recursive: true,
        force: true,
      });
    } catch {}
  }
}

async function validateGo(content: string): Promise<ValidationResult> {
  try {
    // Use gofmt -e via stdin — reports syntax errors without writing files
    const { exec: execCb } = await import('child_process');
    return await new Promise((resolve) => {
      const proc = execCb('gofmt -e', { timeout: 10_000 }, (err, _stdout, stderr) => {
        if (err) {
          // gofmt not installed → skip validation
          if ((err as any).code === 'ENOENT' || err.message?.includes('not found')) {
            resolve({ valid: true });
            return;
          }
          resolve({ valid: false, error: stderr?.trim() || err.message });
          return;
        }
        resolve({ valid: true });
      });
      proc.stdin?.write(content);
      proc.stdin?.end();
    });
  } catch {
    // gofmt not available — skip validation gracefully
    return { valid: true };
  }
}
