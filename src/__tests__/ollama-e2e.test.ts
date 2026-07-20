import { describe, it, expect } from 'vitest';
import { spawn } from 'child_process';
import * as path from 'path';
import * as fs from 'fs';

describe('Ollama E2E with ornith:latest', () => {
    const cliPath = path.resolve(__dirname, '../../dist/cli.js');

    it('should start a chat session and generate a response using ornith:latest', () => {
        return new Promise<void>((resolve, reject) => {
            const prompt = 'Write a simple javascript function that returns "hello ornith"';

            // Spawn CLI with Ollama provider, setting model in env, and using --print for headless mode
            const child = spawn('node', [cliPath, 'chat', '--provider', 'ollama', '--print', prompt], {
                env: { ...process.env, CI: 'true', COLUMNS: '80', LINES: '24', OLLAMA_MODEL: 'ornith:latest' },
            });

            let stdout = '';
            let timer: NodeJS.Timeout;

            // Provide generous timeout for local models
            const TIMEOUT_MS = 180_000;
            timer = setTimeout(() => {
                child.kill();
                reject(new Error('Timeout waiting for Ollama output. Got:\n' + stdout));
            }, TIMEOUT_MS);

            // Pipe output directly to console for visibility using raw fd (bypasses vitest trap)
            child.stdout.on('data', (data) => {
                const chunk = data.toString();
                fs.writeSync(1, chunk);
                stdout += chunk;
            });

            child.stderr.on('data', (data) => {
                const chunk = data.toString();
                fs.writeSync(2, chunk);
            });

            child.on('error', (err) => {
                clearTimeout(timer);
                reject(err);
            });

            child.on('close', (code) => {
                clearTimeout(timer);
                try {
                    expect(code).toBe(0);
                    expect(stdout).toMatch(/hello ornith/i);
                    resolve();
                } catch (err) {
                    reject(err);
                }
            });
        });
    }, 190_000);
});
