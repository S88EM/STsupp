import { test, describe } from "node:test";
import assert from "node:assert/strict";
import path from "path";
import {
  resolveUploadFilePath,
  getExtensionForUpload,
  getMimeTypeFromFilename,
  isSafeInlineMimeType,
} from "../src/lib/uploads";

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
});
