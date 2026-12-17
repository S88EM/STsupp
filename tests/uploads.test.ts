import { test, describe } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";
import {
  resolveUploadFilePath,
  getExtensionForUpload,
  getMimeTypeFromFilename,
  isSafeInlineMimeType,
  parseByteRange,
  createFileWebStream,
} from "../src/lib/uploads";
import { canDeleteAttachment } from "../src/lib/utils";

describe("uploads utility", () => {
  const baseDir = path.resolve("/tmp/stsup-uploads-test");

  describe("resolveUploadFilePath", () => {
    test("accepts safe filenames inside baseDir", () => {
      const resolved = resolveUploadFilePath("1730000000-abc123.png", baseDir);
      assert.equal(resolved, path.join(baseDir, "1730000000-abc123.png"));
    });

    test("rejects path traversal and unsafe filenames", () => {
      assert.equal(resolveUploadFilePath("../secret.txt", baseDir), null);
      assert.equal(resolveUploadFilePath("..\\secret.txt", baseDir), null);
      assert.equal(resolveUploadFilePath("nested/file.png", baseDir), null);
      assert.equal(resolveUploadFilePath("nested\\file.png", baseDir), null);
      assert.equal(resolveUploadFilePath(".", baseDir), null);
      assert.equal(resolveUploadFilePath("..", baseDir), null);
      assert.equal(resolveUploadFilePath("", baseDir), null);
      assert.equal(resolveUploadFilePath("photo.png\0.exe", baseDir), null);
    });
  });

  describe("getExtensionForUpload", () => {
    test("preserves and lowercases valid extensions", () => {
      assert.equal(getExtensionForUpload("IMG_001.JPG", "image/jpeg"), ".jpg");
      assert.equal(getExtensionForUpload("Screenshot.PNG", "image/png"), ".png");
      assert.equal(getExtensionForUpload("archive.tar.gz", "application/gzip"), ".gz");
    });

    test("infers extension from MIME type when filename has no extension", () => {
      assert.equal(getExtensionForUpload("blob", "image/jpeg"), ".jpg");
      assert.equal(getExtensionForUpload("clipboard", "image/png"), ".png");
      assert.equal(getExtensionForUpload("photo", "image/webp"), ".webp");
      assert.equal(getExtensionForUpload("document", "application/pdf"), ".pdf");
    });

    test("ignores malformed extensions and falls back to MIME type or empty string", () => {
      assert.equal(getExtensionForUpload("photo.invalid_long_ext", "image/jpeg"), ".jpg");
      assert.equal(getExtensionForUpload("photo.bad!ext", "image/png"), ".png");
      assert.equal(getExtensionForUpload("unknown", "application/octet-stream"), "");
    });
  });

  describe("getMimeTypeFromFilename & isSafeInlineMimeType", () => {
    test("determines MIME types accurately and enforces inline safety", () => {
      const pngMime = getMimeTypeFromFilename("photo.png");
      assert.equal(pngMime, "image/png");
      assert.equal(isSafeInlineMimeType(pngMime), true);

      const jpgMime = getMimeTypeFromFilename("photo.jpg", "application/octet-stream");
      assert.equal(jpgMime, "image/jpeg");
      assert.equal(isSafeInlineMimeType(jpgMime), true);

      const pdfMime = getMimeTypeFromFilename("doc.pdf");
      assert.equal(pdfMime, "application/pdf");
      assert.equal(isSafeInlineMimeType(pdfMime), true);

      const mp4Mime = getMimeTypeFromFilename("clip.mp4");
      assert.equal(mp4Mime, "video/mp4");
      assert.equal(isSafeInlineMimeType(mp4Mime), true);
    });

    test("blocks active content and binaries from inline disposition", () => {
      const svgMime = getMimeTypeFromFilename("vector.svg", "image/png");
      assert.equal(svgMime, "image/svg+xml");
      assert.equal(isSafeInlineMimeType(svgMime), false);

      const htmlMime = getMimeTypeFromFilename("page.html", "text/plain");
      assert.equal(htmlMime, "text/html");
      assert.equal(isSafeInlineMimeType(htmlMime), false);

      const binMime = getMimeTypeFromFilename("installer.exe");
      assert.equal(binMime, "application/octet-stream");
      assert.equal(isSafeInlineMimeType(binMime), false);
    });
  });

  describe("parseByteRange", () => {
    const twentyMb = 20 * 1024 * 1024;

    test("returns null when Range header is missing", () => {
      assert.equal(parseByteRange(null, twentyMb), null);
    });

    test("parses explicit, open-ended (>10MB offset), suffix, and clamped ranges", () => {
      assert.deepEqual(parseByteRange("bytes=0-1023", twentyMb), { start: 0, end: 1023 });
      assert.deepEqual(parseByteRange("bytes=10485760-", twentyMb), {
        start: 10485760,
        end: twentyMb - 1,
      });
      assert.deepEqual(parseByteRange("bytes=-512", twentyMb), {
        start: twentyMb - 512,
        end: twentyMb - 1,
      });
      assert.deepEqual(parseByteRange("bytes=0-99999999", twentyMb), {
        start: 0,
        end: twentyMb - 1,
      });
    });

    test("rejects unsatisfiable, malformed, or empty-file ranges", () => {
      assert.equal(parseByteRange("bytes=99999999-", twentyMb), "invalid");
      assert.equal(parseByteRange("bytes=500-100", twentyMb), "invalid");
      assert.equal(parseByteRange("bytes=abc", twentyMb), "invalid");
      assert.equal(parseByteRange("bytes=0-10", 0), "invalid");
    });
  });

  describe("createFileWebStream", () => {
    test("streams full file and partial byte range accurately", async () => {
      const tmpFile = path.join(os.tmpdir(), `stsup-stream-test-${Date.now()}.bin`);
      const payload = Buffer.from("0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ");
      fs.writeFileSync(tmpFile, payload);

      try {
        const readAll = async (stream: ReadableStream<Uint8Array>): Promise<Buffer> => {
          const reader = stream.getReader();
          const chunks: Uint8Array[] = [];
          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            if (value) chunks.push(value);
          }
          return Buffer.concat(chunks);
        };

        const fullData = await readAll(createFileWebStream(tmpFile));
        assert.equal(fullData.toString(), payload.toString());

        const rangeData = await readAll(
          createFileWebStream(tmpFile, { start: 5, end: 14 })
        );
        assert.equal(rangeData.toString(), payload.subarray(5, 15).toString());
      } finally {
        if (fs.existsSync(tmpFile)) {
          fs.unlinkSync(tmpFile);
        }
      }
    });
  });

  describe("canDeleteAttachment", () => {
    test("allows ADMIN and ENGINEER to delete any attachment", () => {
      const att = { uploaderId: "client-1" };
      const legacyAtt = { uploaderId: null };
      assert.equal(canDeleteAttachment({ id: "admin-1", role: "ADMIN" }, att), true);
      assert.equal(canDeleteAttachment({ id: "admin-1", role: "ADMIN" }, legacyAtt), true);
      assert.equal(canDeleteAttachment({ id: "eng-1", role: "ENGINEER" }, att), true);
      assert.equal(canDeleteAttachment({ id: "eng-1", role: "ENGINEER" }, legacyAtt), true);
    });

    test("allows CLIENT to delete only their own attachments", () => {
      assert.equal(
        canDeleteAttachment({ id: "client-1", role: "CLIENT" }, { uploaderId: "client-1" }),
        true
      );
      assert.equal(
        canDeleteAttachment({ userId: "client-1", role: "CLIENT" }, { uploaderId: "client-1" }),
        true
      );
      assert.equal(
        canDeleteAttachment({ id: "client-1", role: "CLIENT" }, { uploaderId: "client-2" }),
        false
      );
      assert.equal(
        canDeleteAttachment({ id: "client-1", role: "CLIENT" }, { uploaderId: null }),
        false
      );
    });

    test("rejects unauthenticated or missing attachment", () => {
      assert.equal(canDeleteAttachment(null, { uploaderId: "client-1" }), false);
      assert.equal(canDeleteAttachment({ id: "admin-1", role: "ADMIN" }, null), false);
    });
  });
});
