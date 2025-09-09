import { app } from 'electron';
import path from 'path';
import fs from 'fs';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface LogEntry {
  timestamp: string;
  level: LogLevel;
  component: string;
  message: string;
  data?: any;
}

class Logger {
  private logLevel: LogLevel = 'info';
  private logToFile = false;
  private logFilePath = '';
  private buffer: LogEntry[] = [];
  private maxBufferSize = 1000;

  constructor() {
    try {
      this.logFilePath = path.join(app.getPath('logs'), 'kymera.log');
      // Enable file logging in development or when explicitly requested
      this.logToFile = !app.isPackaged || process.env.KYMERA_LOG_FILE === '1';
    } catch {
      this.logToFile = false;
    }
  }

  setLevel(level: LogLevel) {
    this.logLevel = level;
  }

  private shouldLog(level: LogLevel): boolean {
    const levels = ['debug', 'info', 'warn', 'error'];
    return levels.indexOf(level) >= levels.indexOf(this.logLevel);
  }

  private writeEntry(level: LogLevel, component: string, message: string, data?: any) {
    if (!this.shouldLog(level)) return;

    const entry: LogEntry = {
      timestamp: new Date().toISOString(),
      level,
      component,
      message,
      data
    };

    // Console output
    const logFn = level === 'error' ? console.error : level === 'warn' ? console.warn : console.log;
    const prefix = `[${entry.timestamp}] ${level.toUpperCase()} [${component}]`;
    if (data) {
      logFn(`${prefix} ${message}`, data);
    } else {
      logFn(`${prefix} ${message}`);
    }

    // Buffer for in-memory access
    this.buffer.push(entry);
    if (this.buffer.length > this.maxBufferSize) {
      this.buffer.shift();
    }

    // File output (if enabled)
    if (this.logToFile) {
      try {
        const logLine = `${entry.timestamp} ${level.toUpperCase()} [${component}] ${message}${data ? ' ' + JSON.stringify(data) : ''}\n`;
        fs.appendFileSync(this.logFilePath, logLine);
      } catch {
        // Fail silently to avoid recursive logging issues
      }
    }
  }

  debug(component: string, message: string, data?: any) {
    this.writeEntry('debug', component, message, data);
  }

  info(component: string, message: string, data?: any) {
    this.writeEntry('info', component, message, data);
  }

  warn(component: string, message: string, data?: any) {
    this.writeEntry('warn', component, message, data);
  }

  error(component: string, message: string, data?: any) {
    this.writeEntry('error', component, message, data);
  }

  getRecentLogs(count = 100): LogEntry[] {
    return this.buffer.slice(-count);
  }

  clearLogs() {
    this.buffer = [];
    if (this.logToFile) {
      try {
        fs.writeFileSync(this.logFilePath, '');
      } catch { /* noop */ }
    }
  }
}

export const logger = new Logger();

// Setup unhandled error logging
process.on('uncaughtException', (error) => {
  logger.error('process', 'Uncaught exception', { error: error.message, stack: error.stack });
});

process.on('unhandledRejection', (reason) => {
  logger.error('process', 'Unhandled promise rejection', { reason });
});
