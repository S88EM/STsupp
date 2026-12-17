import fs from "fs";
import os from "os";
import path from "path";

export const MAX_LOG_LINES = 2000;
export const DEFAULT_LOG_LINES = 200;
export const MAX_LOG_READ_BYTES = 512 * 1024; // 512 KB
export const MAX_DOWNLOAD_BYTES = 2 * 1024 * 1024; // 2 MB
export const RUNTIME_BUFFER_CAPACITY = 1000;

export type LogSeverity = "error" | "warn" | "info";
export type LogSeverityFilter = "all" | LogSeverity;

export interface LogSourceInfo {
  id: string;
  label: string;
  category: "runtime" | "app" | "postgres" | "pm2" | "system";
  available: boolean;
  sizeBytes: number;
  updatedAt?: string;
}

export interface DiagnosticsSummary {
  appVersion: string;
  nodeVersion: string;
  platform: string;
  arch: string;
  uptimeSeconds: number;
  memoryUsageMb: number;
  deploymentEnv: "home-assistant" | "docker" | "pm2" | "standalone";
  timestamp: string;
}

export interface LogLineEntry {
  timestamp?: string;
  severity: LogSeverity;
  text: string;
}

export interface DiagnosticsLogsResult {
  summary: DiagnosticsSummary;
  sources: LogSourceInfo[];
  activeSource: LogSourceInfo;
  lines: LogLineEntry[];
  totalLines: number;
  truncated: boolean;
  fetchedAt: string;
}

interface RuntimeBufferEntry {
  timestamp: string;
  severity: LogSeverity;
  text: string;
}

declare global {
  // eslint-disable-next-line no-var
  var __stsupLogBuffer: RuntimeBufferEntry[] | undefined;
  // eslint-disable-next-line no-var
  var __stsupLogPatched: boolean | undefined;
}

/**
 * Redacts sensitive credentials, tokens, cookies, passwords, and DB URIs from log strings.
 */
export function redactSecrets(input: string): string {
  if (!input) return input;

  let out = input;
  // PostgreSQL / DB connection strings
  out = out.replace(/(postgres(?:ql)?:\/\/)[^@\s"'`]+@/gi, "$1[REDACTED]@");
  // Telegram bot tokens (digits:alphanumeric_dash_underscore)
  out = out.replace(/\b\d{6,12}:[A-Za-z0-9_-]{25,}\b/g, "[REDACTED_TELEGRAM_TOKEN]");
  // JWT tokens
  out = out.replace(/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, "[REDACTED_JWT]");
  // Authorization: Bearer ...
  out = out.replace(/((?:authorization|proxy-authorization)\s*[:=]\s*bearer\s+)[^\s"',;]+/gi, "$1[REDACTED]");
  // Session cookies
  out = out.replace(/(stsup_session\s*=\s*)[^;\s"',]+/gi, "$1[REDACTED]");
  // JSON secret fields
  out = out.replace(
    /("(?:password|passwd|pass|smtp_password|smtpPass|botToken|bot_token|jwt_secret|nextauth_secret|api_key|apiKey|secret|token|cookie|set-cookie|database_url)"\s*:\s*")[^"]*(")/gi,
    "$1[REDACTED]$2"
  );
  // Key=value / Key: value secret pairs
  out = out.replace(
    /(\b(?:password|passwd|smtp_pass|smtp_password|bot_token|telegram_bot_token|jwt_secret|nextauth_secret|api_key|secret|database_url)\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi,
    "$1[REDACTED]"
  );

  return out;
}

function formatConsoleArgs(args: unknown[]): string {
  return args
    .map((arg) => {
      if (typeof arg === "string") return arg;
      if (arg instanceof Error) return arg.stack || arg.message;
      try {
        return JSON.stringify(arg);
      } catch {
        return String(arg);
      }
    })
    .join(" ");
}

function pushRuntimeLog(severity: LogSeverity, args: unknown[]) {
  if (!globalThis.__stsupLogBuffer) {
    globalThis.__stsupLogBuffer = [];
  }
  const raw = formatConsoleArgs(args);
  const redacted = redactSecrets(raw).slice(0, 4096);
  globalThis.__stsupLogBuffer.push({
    timestamp: new Date().toISOString(),
    severity,
    text: redacted,
  });
  if (globalThis.__stsupLogBuffer.length > RUNTIME_BUFFER_CAPACITY) {
    globalThis.__stsupLogBuffer.splice(
      0,
      globalThis.__stsupLogBuffer.length - RUNTIME_BUFFER_CAPACITY
    );
  }
}

/**
 * Installs an in-process ring buffer capture for console.log/warn/error once.
 */
export function installRuntimeLogCapture(): void {
  if (typeof globalThis === "undefined" || globalThis.__stsupLogPatched) {
    return;
  }
  globalThis.__stsupLogPatched = true;
  if (!globalThis.__stsupLogBuffer) {
    globalThis.__stsupLogBuffer = [];
  }

  const origLog = console.log.bind(console);
  const origWarn = console.warn.bind(console);
  const origError = console.error.bind(console);

  console.log = (...args: unknown[]) => {
    pushRuntimeLog("info", args);
    origLog(...args);
  };
  console.warn = (...args: unknown[]) => {
    pushRuntimeLog("warn", args);
    origWarn(...args);
  };
  console.error = (...args: unknown[]) => {
    pushRuntimeLog("error", args);
    origError(...args);
  };
}

// Install automatically on server module load
if (typeof window === "undefined") {
  installRuntimeLogCapture();
}

export function getRuntimeLogLines(): RuntimeBufferEntry[] {
  return [...(globalThis.__stsupLogBuffer || [])];
}

/**
 * Checks that a log filename is a safe single-segment .log or .txt filename.
 */
export function isSafeLogFilename(name: string): boolean {
  if (!name || typeof name !== "string") return false;
  if (name.includes("/") || name.includes("\\") || name.includes("..") || name.includes("\0")) {
    return false;
  }
  const base = path.basename(name);
  if (base !== name) return false;
  const ext = path.extname(base).toLowerCase();
  return ext === ".log" || ext === ".txt";
}

/**
 * Resolves a log filename inside an allowlisted directory, blocking path traversal.
 */
export function resolveSafeLogPath(filename: string, allowedDir: string): string | null {
  if (!isSafeLogFilename(filename)) return null;
  const root = path.resolve(allowedDir);
  const resolved = path.resolve(root, filename);
  if (!resolved.startsWith(root + path.sep)) {
    return null;
  }
  return resolved;
}

export function clampLineLimit(value: unknown, fallback = DEFAULT_LOG_LINES): number {
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num) || Number.isNaN(num)) return fallback;
  const intVal = Math.floor(num);
  if (intVal < 1) return 1;
  if (intVal > MAX_LOG_LINES) return MAX_LOG_LINES;
  return intVal;
}

export function detectLogSeverity(line: string): LogSeverity {
  const lower = (line || "").toLowerCase();
  if (
    lower.includes("[error]") ||
    lower.includes("error:") ||
    lower.includes("fatal") ||
    lower.includes("exception") ||
    lower.includes("unhandled") ||
    /\berr\b/.test(lower)
  ) {
    return "error";
  }
  if (
    lower.includes("[warn]") ||
    lower.includes("warning") ||
    lower.includes("deprecated") ||
    /\bwarn\b/.test(lower)
  ) {
    return "warn";
  }
  return "info";
}

export function filterLogLines(
  lines: string[],
  options: { severity?: LogSeverityFilter; search?: string } = {}
): LogLineEntry[] {
  const severityFilter = options.severity || "all";
  const searchTerm = (options.search || "").trim().toLowerCase();

  const results: LogLineEntry[] = [];
  for (const raw of lines) {
    const clean = redactSecrets(raw);
    if (!clean.trim()) continue;
    const sev = detectLogSeverity(clean);
    if (severityFilter !== "all" && sev !== severityFilter) {
      continue;
    }
    if (searchTerm && !clean.toLowerCase().includes(searchTerm)) {
      continue;
    }
    results.push({
      severity: sev,
      text: clean,
    });
  }
  return results;
}

/**
 * Reads only the tail of a log file up to maxBytes and maxLines.
 */
export function readLogTailFromFile(
  filePath: string,
  maxLines = DEFAULT_LOG_LINES,
  maxBytes = MAX_LOG_READ_BYTES
): { lines: string[]; truncated: boolean } {
  const stat = fs.statSync(filePath);
  const fileSize = stat.size;
  if (fileSize <= 0) {
    return { lines: [], truncated: false };
  }

  const bytesToRead = Math.min(fileSize, maxBytes);
  const startOffset = Math.max(0, fileSize - bytesToRead);
  const buffer = Buffer.alloc(bytesToRead);

  const fd = fs.openSync(filePath, "r");
  try {
    fs.readSync(fd, buffer, 0, bytesToRead, startOffset);
  } finally {
    fs.closeSync(fd);
  }

  let content = buffer.toString("utf8");
  let truncated = startOffset > 0;

  // If we started mid-file, drop the first potentially partial line
  if (startOffset > 0) {
    const firstNewline = content.indexOf("\n");
    if (firstNewline >= 0) {
      content = content.slice(firstNewline + 1);
    }
  }

  const allLines = content.split(/\r?\n/).filter((l) => l.length > 0);
  if (allLines.length > maxLines) {
    truncated = true;
    return {
      lines: allLines.slice(allLines.length - maxLines),
      truncated,
    };
  }

  return { lines: allLines, truncated };
}

interface InternalLogSource {
  info: LogSourceInfo;
  filePath?: string;
}

function scanAllowlistedDirectory(
  dirPath: string,
  prefix: string,
  category: LogSourceInfo["category"],
  labelPrefix: string,
  filterFn?: (fileName: string) => boolean
): InternalLogSource[] {
  const results: InternalLogSource[] = [];
  try {
    if (!fs.existsSync(dirPath)) return results;
    const entries = fs.readdirSync(dirPath, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      if (!isSafeLogFilename(entry.name)) continue;
      if (filterFn && !filterFn(entry.name)) continue;
      const resolved = resolveSafeLogPath(entry.name, dirPath);
      if (!resolved) continue;
      try {
        const stat = fs.statSync(resolved);
        results.push({
          info: {
            id: `${prefix}:${entry.name}`,
            label: `${labelPrefix}: ${entry.name}`,
            category,
            available: true,
            sizeBytes: stat.size,
            updatedAt: stat.mtime.toISOString(),
          },
          filePath: resolved,
        });
      } catch {
        // ignore unreadable file
      }
    }
  } catch {
    // ignore missing or inaccessible directory
  }
  return results;
}

function discoverInternalSources(): InternalLogSource[] {
  const runtimeLines = getRuntimeLogLines();
  const runtimeBytes = runtimeLines.reduce((acc, item) => acc + Buffer.byteLength(item.text, "utf8"), 0);

  const sources: InternalLogSource[] = [
    {
      info: {
        id: "runtime",
        label: "Runtime (Application stdout/stderr)",
        category: "runtime",
        available: true,
        sizeBytes: runtimeBytes,
        updatedAt:
          runtimeLines.length > 0
            ? runtimeLines[runtimeLines.length - 1].timestamp
            : new Date().toISOString(),
      },
    },
  ];

  // 1. Explicit STSUP_LOG_DIR
  if (process.env.STSUP_LOG_DIR && process.env.STSUP_LOG_DIR.trim()) {
    sources.push(
      ...scanAllowlistedDirectory(
        process.env.STSUP_LOG_DIR.trim(),
        "env",
        "app",
        "STSUP_LOG_DIR"
      )
    );
  }

  // 2. Home Assistant / Docker /data/logs & /data/stsup.log
  sources.push(...scanAllowlistedDirectory("/data/logs", "data-logs", "app", "HA /data/logs"));
  try {
    if (fs.existsSync("/data/stsup.log")) {
      const stat = fs.statSync("/data/stsup.log");
      if (stat.isFile()) {
        sources.push({
          info: {
            id: "data-app",
            label: "HA /data/stsup.log",
            category: "app",
            available: true,
            sizeBytes: stat.size,
            updatedAt: stat.mtime.toISOString(),
          },
          filePath: "/data/stsup.log",
        });
      }
    }
  } catch {
    // ignore
  }

  // 3. Home Assistant embedded PostgreSQL logs (/data/postgres/log)
  sources.push(
    ...scanAllowlistedDirectory("/data/postgres/log", "data-pg", "postgres", "PostgreSQL")
  );

  // 4. Linux systemd /var/log/stsup
  sources.push(
    ...scanAllowlistedDirectory("/var/log/stsup", "var-log", "system", "System (/var/log/stsup)")
  );

  // 5. Local ./logs directory
  sources.push(
    ...scanAllowlistedDirectory(
      path.join(process.cwd(), "logs"),
      "local-logs",
      "app",
      "App logs"
    )
  );

  // 6. PM2 logs (~/.pm2/logs) filtered strictly to stsup* / st-sup*
  try {
    const pm2Dir = path.join(os.homedir(), ".pm2", "logs");
    sources.push(
      ...scanAllowlistedDirectory(pm2Dir, "pm2", "pm2", "PM2", (fileName) => {
        const lower = fileName.toLowerCase();
        return (lower.startsWith("stsup") || lower.startsWith("st-sup")) && lower.endsWith(".log");
      })
    );
  } catch {
    // ignore
  }

  return sources;
}

export function discoverLogSources(): LogSourceInfo[] {
  return discoverInternalSources().map((s) => s.info);
}

export function getDiagnosticsSummary(): DiagnosticsSummary {
  let appVersion = "0.4.14";
  try {
    const pkgPath = path.join(process.cwd(), "package.json");
    if (fs.existsSync(pkgPath)) {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
      if (pkg?.version) appVersion = String(pkg.version);
    }
  } catch {
    // ignore
  }

  let deploymentEnv: DiagnosticsSummary["deploymentEnv"] = "standalone";
  if (fs.existsSync("/data/options.json")) {
    deploymentEnv = "home-assistant";
  } else if (fs.existsSync("/.dockerenv")) {
    deploymentEnv = "docker";
  } else if (process.env.PM2_HOME || process.env.pm_id !== undefined) {
    deploymentEnv = "pm2";
  }

  const mem = process.memoryUsage();
  return {
    appVersion,
    nodeVersion: process.version,
    platform: process.platform,
    arch: process.arch,
    uptimeSeconds: Math.floor(process.uptime()),
    memoryUsageMb: Math.round((mem.rss / (1024 * 1024)) * 10) / 10,
    deploymentEnv,
    timestamp: new Date().toISOString(),
  };
}

export function getDiagnosticsLogs(options: {
  sourceId?: string | null;
  lines?: unknown;
  severity?: LogSeverityFilter;
  search?: string;
  maxBytes?: number;
}): DiagnosticsLogsResult | { error: "INVALID_SOURCE" } {
  const internalSources = discoverInternalSources();
  const requestedId = (options.sourceId || "runtime").trim();
  const matched = internalSources.find((s) => s.info.id === requestedId);

  if (!matched) {
    return { error: "INVALID_SOURCE" };
  }

  const lineLimit = clampLineLimit(options.lines, DEFAULT_LOG_LINES);
  const maxBytes = options.maxBytes ?? MAX_LOG_READ_BYTES;
  const severityFilter = options.severity || "all";
  const search = options.search || "";

  let rawEntries: LogLineEntry[] = [];
  let truncated = false;

  if (matched.info.id === "runtime") {
    const bufferLines = getRuntimeLogLines();
    const sliced =
      bufferLines.length > lineLimit
        ? bufferLines.slice(bufferLines.length - lineLimit)
        : bufferLines;
    truncated = bufferLines.length > lineLimit;

    const searchTerm = search.trim().toLowerCase();
    rawEntries = sliced
      .map((entry) => ({
        timestamp: entry.timestamp,
        severity: entry.severity,
        text: `[${entry.timestamp}] [${entry.severity.toUpperCase()}] ${redactSecrets(entry.text)}`,
      }))
      .filter((entry) => {
        if (severityFilter !== "all" && entry.severity !== severityFilter) return false;
        if (searchTerm && !entry.text.toLowerCase().includes(searchTerm)) return false;
        return true;
      });
  } else if (matched.filePath) {
    const tail = readLogTailFromFile(matched.filePath, lineLimit, maxBytes);
    truncated = tail.truncated;
    rawEntries = filterLogLines(tail.lines, {
      severity: severityFilter,
      search,
    });
  }

  return {
    summary: getDiagnosticsSummary(),
    sources: internalSources.map((s) => s.info),
    activeSource: matched.info,
    lines: rawEntries,
    totalLines: rawEntries.length,
    truncated,
    fetchedAt: new Date().toISOString(),
  };
}
