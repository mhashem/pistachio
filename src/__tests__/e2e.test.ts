import { describe, it, expect } from 'vitest';
import { spawn } from 'child_process';
import * as path from 'path';

describe('Pistachio CLI E2E', () => {
  const cliPath = path.resolve(__dirname, '../../dist/cli.js');

  it('should show help message', () => {
    return new Promise<void>((resolve, reject) => {
      const child = spawn('node', [cliPath, '--help']);
      let stdout = '';

      child.stdout.on('data', (data) => {
        stdout += data.toString();
      });

      child.on('close', (code) => {
        try {
          expect(code).toBe(0);
          expect(stdout).toContain('Usage: pistachio [options] [command]');
          expect(stdout).toContain('AI Code Agent CLI');
          resolve();
        } catch (err) {
          reject(err);
        }
      });
    });
  });

  it.skip('should start a chat session and handle /help command', () => {
    return new Promise<void>((resolve, reject) => {
      const child = spawn('node', [cliPath, 'chat', '--provider', 'mock'], {
        env: { ...process.env, CI: 'true', COLUMNS: '80', LINES: '24' }
      });
      
      let stdout = '';
      const timer = setTimeout(() => {
        child.kill();
        reject(new Error('Timeout waiting for /help output. Got: ' + stdout));
      }, 15000);

      child.stdout.on('data', (data) => {
        const chunk = data.toString();
        stdout += chunk;
        
        // Once we see the header, send /help
        if (chunk.includes('Provider') && !stdout.includes('Commands:')) {
          child.stdin.write('/help\n');
        }

        if (stdout.includes('Commands:') && stdout.includes('/history')) {
          clearTimeout(timer);
          child.kill();
          resolve();
        }
      });
    });
  }, 20000);

  it('should handle config set and get', () => {
    return new Promise<void>((resolve, reject) => {
      const key = 'testKey-' + Date.now();
      const val = 'testVal-' + Date.now();
      
      const setChild = spawn('node', [cliPath, 'config', 'set', key, val]);
      setChild.on('close', (setCode) => {
        if (setCode !== 0) reject(new Error('Config set failed'));

        const getChild = spawn('node', [cliPath, 'config', 'get', key]);
        let getStdout = '';
        getChild.stdout.on('data', (d) => getStdout += d.toString());
        getChild.on('close', (getCode) => {
          try {
            expect(getCode).toBe(0);
            expect(getStdout).toContain(val);
            resolve();
          } catch (err) {
            reject(err);
          }
        });
      });
    });
  }, 10000);
});
