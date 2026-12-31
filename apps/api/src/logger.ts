import type { LogLevel } from './config.js';

const LEVEL_PRIORITY: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

const SENSITIVE_KEY_PATTERN = /token|secret|password|apikey|api_key|authorization|cookie|pin/i;

export interface LogStream {
  write(line: string): void;
}

export interface Logger {
  debug(msg: string, fields?: Record<string, unknown>): void;
  info(msg: string, fields?: Record<string, unknown>): void;
  warn(msg: string, fields?: Record<string, unknown>): void;
  error(msg: string, fields?: Record<string, unknown>): void;
}

export function redactSensitive(value: unknown, seen = new WeakSet<object>()): unknown {
  if (value === null || value === undefined || typeof value !== 'object') {
    return value;
  }
  if (seen.has(value)) {
    return '[CIRCULAR]';
  }
  seen.add(value);

  if (Array.isArray(value)) {
    return value.map((item) => redactSensitive(item, seen));
  }

  if (value instanceof Error) {
    return {
      name: value.name,
      message: value.message,
    };
  }

  const out: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (SENSITIVE_KEY_PATTERN.test(key)) {
      out[key] = '[REDACTED]';
    } else {
      out[key] = redactSensitive(entry, seen);
    }
  }
  return out;
}

export function createLogger(level: LogLevel = 'info', stream?: LogStream): Logger {
  const minPriority = LEVEL_PRIORITY[level];
  const sink: LogStream = stream ?? {
    write: (line) => {
      process.stdout.write(line);
    },
  };

  const emit = (lvl: LogLevel, msg: string, fields?: Record<string, unknown>) => {
    if (LEVEL_PRIORITY[lvl] < minPriority) {
      return;
    }
    const payload: Record<string, unknown> = {
      timestamp: new Date().toISOString(),
      level: lvl,
      msg,
    };
    if (fields) {
      const safeFields = redactSensitive(fields) as Record<string, unknown>;
      Object.assign(payload, safeFields);
    }
    sink.write(`${JSON.stringify(payload)}\n`);
  };

  return {
    debug: (msg, fields) => emit('debug', msg, fields),
    info: (msg, fields) => emit('info', msg, fields),
    warn: (msg, fields) => emit('warn', msg, fields),
    error: (msg, fields) => emit('error', msg, fields),
  };
}
