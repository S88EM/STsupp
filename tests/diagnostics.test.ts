import { test, describe } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";
import {
  redactSecrets,
  isSafeLogFilename,
  resolveSafeLogPath,
  clampLineLimit,
  readLogTailFromFile,
  detectLogSeverity,
  filterLogLines,
  MAX_LOG_LINES,
} from "../src/lib/diagnostics";

describe("diagnostics utility", () => {
  describe("redactSecrets", () => {
    test("redacts PostgreSQL URIs, Telegram tokens, JWTs, Bearer headers, cookies, and passwords", () => {
      const sample = [
        'DATABASE_URL="postgresql://postgres:supersecret123@localhost:5432/stsup"',
        "Telegram token: 123456789:ABCdefGHIjklMNOpqrsTUVwxyz_12345",
        "Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U",
        "Cookie: stsup_session=abc.def.ghi; theme=dark",
        '{"smtpPass":"MySmtpSecret!","botToken":"999:tok","host":"smtp.gmail.com"}',
        "SMTP_PASSWORD=anotherSecretValue",
      ].join("\n");

      const redacted = redactSecrets(sample);

      assert.equal(redacted.includes("supersecret123"), false);
      assert.equal(redacted.includes("ABCdefGHIjklMNOpqrsTUVwxyz"), false);
      assert.equal(redacted.includes("eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9"), false);
      assert.equal(redacted.includes("abc.def.ghi"), false);
      assert.equal(redacted.includes("MySmtpSecret!"), false);
      assert.equal(redacted.includes("anotherSecretValue"), false);
      assert.equal(redacted.includes("smtp.gmail.com"), true);
      assert.equal(redacted.includes("[REDACTED]"), true);
    });

    test("preserves normal log lines without false positives", () => {
      const cleanLine = "[2026-12-17T10:00:00Z] [INFO] Server listening on port 3000";
      assert.equal(redactSecrets(cleanLine), cleanLine);
    });
  });

  describe("isSafeLogFilename & resolveSafeLogPath", () => {
    const allowedDir = path.resolve(os.tmpdir(), "stsup-test-logs");

    test("rejects path traversal and non-log files", () => {
      assert.equal(isSafeLogFilename("../.env"), false);
      assert.equal(isSafeLogFilename("..\\options.json"), false);
      assert.equal(isSafeLogFilename("options.json"), false);
      assert.equal(isSafeLogFilename("run.sh"), false);
      assert.equal(isSafeLogFilename("subdir/app.log"), false);
      assert.equal(resolveSafeLogPath("../secret.log", allowedDir), null);
      assert.equal(resolveSafeLogPath("/etc/passwd", allowedDir), null);
    });

    test("accepts safe .log and .txt filenames inside allowedDir", () => {
      assert.equal(isSafeLogFilename("app.log"), true);
      assert.equal(isSafeLogFilename("error.txt"), true);
      assert.equal(
        resolveSafeLogPath("app.log", allowedDir),
        path.join(allowedDir, "app.log")
      );
    });
  });

  describe("clampLineLimit", () => {
    test("clamps values between 1 and MAX_LOG_LINES", () => {
      assert.equal(clampLineLimit(0, 200), 1);
      assert.equal(clampLineLimit(-50, 200), 1);
      assert.equal(clampLineLimit(99999, 200), MAX_LOG_LINES);
      assert.equal(clampLineLimit("not-a-number", 200), 200);
      assert.equal(clampLineLimit("500", 200), 500);
    });
  });

  describe("readLogTailFromFile", () => {
    test("reads bounded tail lines and flags truncation", () => {
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "stsup-tail-"));
      const logFile = path.join(tmpDir, "test.log");
      try {
        const lines = Array.from({ length: 50 }, (_, i) => `Line ${i + 1}: normal log entry`);
        fs.writeFileSync(logFile, lines.join("\n"), "utf8");

        const result = readLogTailFromFile(logFile, 10, 512 * 1024);
        assert.equal(result.lines.length, 10);
        assert.equal(result.truncated, true);
        assert.equal(result.lines[0], "Line 41: normal log entry");
        assert.equal(result.lines[9], "Line 50: normal log entry");

        // Byte-cap truncation
        const smallCap = readLogTailFromFile(logFile, 100, 120);
        assert.equal(smallCap.truncated, true);
        assert.ok(smallCap.lines.length < 50);
      } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    });
  });

  describe("detectLogSeverity & filterLogLines", () => {
    test("classifies severity, filters by severity and search, and redacts secrets", () => {
      assert.equal(detectLogSeverity("[ERROR] Database failed"), "error");
      assert.equal(detectLogSeverity("[WARN] Slow query detected"), "warn");
      assert.equal(detectLogSeverity("Task SUP-1 created"), "info");

      const raw = [
        "[INFO] Booting STsup",
        "[WARN] Deprecated option used",
        "[ERROR] Failed with password=TopSecret99 on task SUP-42",
      ];

      const errorsOnly = filterLogLines(raw, { severity: "error", search: "sup-42" });
      assert.equal(errorsOnly.length, 1);
      assert.equal(errorsOnly[0].severity, "error");
      assert.equal(errorsOnly[0].text.includes("TopSecret99"), false);
      assert.equal(errorsOnly[0].text.includes("[REDACTED]"), true);
    });
  });
});
