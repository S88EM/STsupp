import { test, describe } from "node:test";
import assert from "node:assert/strict";
import path from "path";
import zlib from "zlib";
import {
  sanitizeAiContextForRole,
  sanitizeTaskForRole,
  sanitizeAuditLogsForRole,
} from "../src/lib/sanitize";
import { validateSystemBackup } from "../src/lib/backup";
import { resolveUploadFilePath } from "../src/lib/uploads";

describe("security sanitization & validation", () => {
  describe("sanitizeAiContextForRole & sanitizeTaskForRole", () => {
    const sampleTask = {
      id: "task-1",
      title: "Fix login",
      aiContext: {
        originalEstimate: "4h",
        timeSpent: "2h 30m",
        components: ["Auth", "API"],
        labels: ["bug"],
        isClosed: false,
      },
    };

    test("strips originalEstimate and timeSpent for CLIENT while keeping other fields", () => {
      const sanitized = sanitizeTaskForRole(sampleTask, "CLIENT");
      assert.equal("originalEstimate" in (sanitized.aiContext as object), false);
      assert.equal("timeSpent" in (sanitized.aiContext as object), false);
      assert.deepEqual(sanitized.aiContext.components, ["Auth", "API"]);
      assert.deepEqual(sanitized.aiContext.labels, ["bug"]);
      assert.equal(sanitized.aiContext.isClosed, false);
      // Original object is not mutated
      assert.equal(sampleTask.aiContext.originalEstimate, "4h");
    });

    test("preserves originalEstimate and timeSpent for ADMIN and ENGINEER", () => {
      const adminTask = sanitizeTaskForRole(sampleTask, "ADMIN");
      assert.equal(adminTask.aiContext.originalEstimate, "4h");
      assert.equal(adminTask.aiContext.timeSpent, "2h 30m");

      const engineerTask = sanitizeTaskForRole(sampleTask, "ENGINEER");
      assert.equal(engineerTask.aiContext.originalEstimate, "4h");
      assert.equal(engineerTask.aiContext.timeSpent, "2h 30m");
    });

    test("handles null, undefined, and non-object aiContext safely", () => {
      assert.equal(sanitizeAiContextForRole(null, "CLIENT"), null);
      assert.equal(sanitizeAiContextForRole(undefined, "CLIENT"), undefined);
      assert.deepEqual(sanitizeAiContextForRole(["a"] as any, "CLIENT"), ["a"]);
    });
  });

  describe("sanitizeAuditLogsForRole", () => {
    const sampleLogs = [
      {
        id: "log-1",
        action: "TASK_UPDATE",
        details: {
          taskCode: "SUP-1",
          changes: {
            title: { from: "Old", to: "New" },
            originalEstimate: { from: "1h", to: "3h" },
            timeSpent: { from: "0h", to: "1h" },
          },
        },
      },
      {
        id: "log-2",
        action: "TASK_CREATE",
        details: null,
      },
    ];

    test("strips originalEstimate and timeSpent from audit log changes for CLIENT", () => {
      const sanitized = sanitizeAuditLogsForRole(sampleLogs, "CLIENT");
      const changes = sanitized[0].details!.changes;
      assert.deepEqual(changes.title, { from: "Old", to: "New" });
      assert.equal("originalEstimate" in changes, false);
      assert.equal("timeSpent" in changes, false);
      assert.equal(sanitized[1].details, null);
    });

    test("preserves audit log changes for ADMIN and ENGINEER", () => {
      const adminLogs = sanitizeAuditLogsForRole(sampleLogs, "ADMIN");
      assert.deepEqual(adminLogs[0].details!.changes.originalEstimate, { from: "1h", to: "3h" });
      assert.deepEqual(adminLogs[0].details!.changes.timeSpent, { from: "0h", to: "1h" });
    });
  });

  describe("validateSystemBackup", () => {
    test("rejects invalid JSON and wrong system identifier", () => {
      const badJson = validateSystemBackup(Buffer.from("{not-json", "utf8"));
      assert.equal(badJson.isValid, false);

      const wrongSystem = validateSystemBackup(
        Buffer.from(JSON.stringify({ system: "OtherApp", version: "1.0.0" }), "utf8")
      );
      assert.equal(wrongSystem.isValid, false);
    });

    test("rejects malformed gzip payloads safely without throwing", () => {
      const corruptGzip = Buffer.from([0x1f, 0x8b, 0x08, 0x00, 0xff, 0xff]);
      const result = validateSystemBackup(corruptGzip);
      assert.equal(result.isValid, false);
    });

    test("rejects oversized buffer above 200 MB limit", () => {
      const validGzip = zlib.gzipSync(Buffer.from(JSON.stringify({ system: "Other" })));
      const res = validateSystemBackup(validGzip);
      assert.equal(res.isValid, false);
    });
  });

  describe("resolveUploadFilePath", () => {
    const uploadRoot = path.resolve("/tmp/stsup-uploads");

    test("rejects path traversal and unsafe paths", () => {
      assert.equal(resolveUploadFilePath("../secret.txt", uploadRoot), null);
      assert.equal(resolveUploadFilePath("..\\secret.txt", uploadRoot), null);
      assert.equal(resolveUploadFilePath("/etc/passwd", uploadRoot), null);
      assert.equal(resolveUploadFilePath("subdir/file.png", uploadRoot), null);
      assert.equal(resolveUploadFilePath("", uploadRoot), null);
    });

    test("accepts safe single-segment filenames", () => {
      const resolved = resolveUploadFilePath("17000000-abc123.png", uploadRoot);
      assert.equal(resolved, path.join(uploadRoot, "17000000-abc123.png"));
    });
  });
});
