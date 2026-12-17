import fs from "fs";
import path from "path";

const MIME_TO_EXTENSION: Record<string, string> = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/gif": ".gif",
  "image/webp": ".webp",
  "image/avif": ".avif",
  "image/bmp": ".bmp",
  "image/svg+xml": ".svg",
  "image/heic": ".heic",
  "image/heif": ".heif",
  "application/pdf": ".pdf",
  "video/mp4": ".mp4",
  "video/webm": ".webm",
  "video/quicktime": ".mov",
  "text/plain": ".txt",
};

const EXTENSION_TO_MIME: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".bmp": "image/bmp",
  ".ico": "image/x-icon",
  ".svg": "image/svg+xml",
  ".heic": "image/heic",
  ".heif": "image/heif",
  ".pdf": "application/pdf",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".txt": "text/plain; charset=utf-8",
  ".log": "text/plain; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".csv": "text/csv; charset=utf-8",
  ".zip": "application/zip",
  ".gz": "application/gzip",
  ".doc": "application/msword",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".xls": "application/vnd.ms-excel",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".html": "text/html",
  ".htm": "text/html",
};

const SAFE_INLINE_MIME_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
  "image/avif",
  "image/bmp",
  "image/x-icon",
  "application/pdf",
  "video/mp4",
  "video/webm",
  "video/quicktime",
  "audio/mpeg",
  "audio/wav",
  "audio/ogg",
  "text/plain",
]);

/**
 * Returns the persistent directory for storing uploaded attachments.
 * Uses UPLOAD_DIR if configured, falls back to /data/uploads (Home Assistant / Docker),
 * or ./public/uploads in local development.
 */
export function getUploadsDir(): string {
  if (process.env.UPLOAD_DIR && process.env.UPLOAD_DIR.trim()) {
    return path.resolve(process.env.UPLOAD_DIR.trim());
  }
  if (fs.existsSync("/data/uploads")) {
    return "/data/uploads";
  }
  return path.join(process.cwd(), "public", "uploads");
}

/**
 * Safely resolves an uploaded filename against a base directory,
 * guarding against path traversal and invalid filenames.
 */
export function resolveUploadFilePath(rawFilename: string, baseDir?: string): string | null {
  if (!rawFilename || typeof rawFilename !== "string") return null;
  if (
    rawFilename.includes("\0") ||
    rawFilename.includes("/") ||
    rawFilename.includes("\\") ||
    rawFilename.includes("..") ||
    rawFilename === "." ||
    rawFilename === ".."
  ) {
    return null;
  }

  if (path.basename(rawFilename) !== rawFilename) {
    return null;
  }

  const root = path.resolve(baseDir || getUploadsDir());
  const fullPath = path.resolve(root, rawFilename);
  if (!fullPath.startsWith(root + path.sep)) {
    return null;
  }

  return fullPath;
}

/**
 * Extracts a safe lowercase extension from filename or falls back to MIME type mapping.
 */
export function getExtensionForUpload(fileName: string, mimeType?: string): string {
  const rawExt = path.extname(fileName || "").toLowerCase();
  if (/^\.[a-z0-9]{1,10}$/.test(rawExt)) {
    return rawExt;
  }

  const normalizedMime = (mimeType || "").split(";")[0].trim().toLowerCase();
  return MIME_TO_EXTENSION[normalizedMime] || "";
}

/**
 * Determines the Content-Type header value from filename extension or stored fallback MIME type.
 */
export function getMimeTypeFromFilename(filename: string, fallbackMime?: string | null): string {
  const ext = path.extname(filename || "").toLowerCase();
  if (ext === ".svg") return "image/svg+xml";
  if (ext === ".html" || ext === ".htm") return "text/html";

  const trimmedFallback = (fallbackMime || "").trim();
  if (trimmedFallback && trimmedFallback.toLowerCase() !== "application/octet-stream") {
    return trimmedFallback;
  }

  return EXTENSION_TO_MIME[ext] || "application/octet-stream";
}

/**
 * Returns true only for MIME types safe to render inline in the browser without script execution risk.
 */
export function isSafeInlineMimeType(mimeType: string): boolean {
  const baseMime = (mimeType || "").split(";")[0].trim().toLowerCase();
  return SAFE_INLINE_MIME_TYPES.has(baseMime);
}

export interface ByteRange {
  start: number;
  end: number;
}

/**
 * Parses an HTTP Range header (single byte range) against a known file size.
 * Returns null when no Range header is provided, "invalid" when unsatisfiable/malformed,
 * or { start, end } inclusive byte offsets.
 */
export function parseByteRange(
  rangeHeader: string | null,
  fileSize: number
): ByteRange | "invalid" | null {
  if (!rangeHeader) return null;
  if (!Number.isInteger(fileSize) || fileSize <= 0) return "invalid";

  const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
  if (!match) return "invalid";

  const [, startStr, endStr] = match;
  if (!startStr && !endStr) return "invalid";

  let start: number;
  let end: number;

  if (!startStr) {
    const suffix = Number(endStr);
    if (!Number.isInteger(suffix) || suffix <= 0) return "invalid";
    start = Math.max(0, fileSize - suffix);
    end = fileSize - 1;
  } else if (!endStr) {
    start = Number(startStr);
    end = fileSize - 1;
  } else {
    start = Number(startStr);
    end = Math.min(Number(endStr), fileSize - 1);
  }

  if (
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    start < 0 ||
    start > end ||
    start >= fileSize
  ) {
    return "invalid";
  }

  return { start, end };
}

/**
 * Creates a Web ReadableStream backed by fs.createReadStream with abort and cancel cleanup.
 */
export function createFileWebStream(
  filePath: string,
  options?: { start?: number; end?: number; signal?: AbortSignal }
): ReadableStream<Uint8Array> {
  const nodeStream = fs.createReadStream(filePath, {
    start: options?.start,
    end: options?.end,
    highWaterMark: 64 * 1024,
  });

  const signal = options?.signal;
  const onAbort = () => {
    nodeStream.destroy();
  };

  const cleanup = () => {
    if (signal) {
      signal.removeEventListener("abort", onAbort);
    }
  };

  if (signal) {
    if (signal.aborted) {
      nodeStream.destroy();
    } else {
      signal.addEventListener("abort", onAbort, { once: true });
    }
  }

  const iterator = nodeStream[Symbol.asyncIterator]();

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { value, done } = await iterator.next();
        if (done) {
          cleanup();
          controller.close();
          return;
        }
        const buf = Buffer.isBuffer(value) ? value : Buffer.from(value);
        controller.enqueue(new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength));
      } catch (err) {
        cleanup();
        nodeStream.destroy();
        controller.error(err);
      }
    },
    cancel() {
      cleanup();
      nodeStream.destroy();
    },
  });
}
