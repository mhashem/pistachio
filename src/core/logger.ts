import winston from 'winston';
import path from 'path';
import fs from 'fs';

const logDir = path.join(process.cwd(), '.agent', 'logs');

if (!fs.existsSync(logDir)) {
  fs.mkdirSync(logDir, { recursive: true });
}

/**
 * File-only logger. Never writes to stdout/stderr — all terminal output
 * is the CLI's responsibility (chalk, ora, process.stdout.write).
 * Inspect .agent/logs/debug.log for full structured logs.
 */
export const logger = winston.createLogger({
  level: 'debug',
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.errors({ stack: true }),
    winston.format.json(),
  ),
  transports: [
    new winston.transports.File({
      filename: path.join(logDir, 'debug.log'),
      level: 'debug',
      maxsize: 5242880, // 5 MB
      maxFiles: 5,
    }),
  ],
});
