import { NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, hasProjectAccess } from "@/lib/auth";
import {
  getUploadsDir,
  resolveUploadFilePath,
  getMimeTypeFromFilename,
  isSafeInlineMimeType,
  parseByteRange,
  createFileWebStream,
} from "@/lib/uploads";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type ResolvedUploadResult =
  | { ok: false; response: NextResponse }
  | {
      ok: true;
      rawFilename: string;
      existingPath: string;
      stat: fs.Stats;
      attachment: { fileName: string; mimeType: string | null } | null;
    };

async function resolveAuthorizedUpload(rawParam: string): Promise<ResolvedUploadResult> {
  const currentUser = await getCurrentUser();
  if (!currentUser) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Необхідно авторизуватися" }, { status: 401 }),
    };
  }

  let rawFilename = rawParam || "";
  try {
    rawFilename = decodeURIComponent(rawFilename);
  } catch {
    // Keep raw filename if decodeURIComponent throws on malformed percent-encoding
  }

  const primaryPath = resolveUploadFilePath(rawFilename, getUploadsDir());
  if (!primaryPath) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Некоректне ім'я файлу" }, { status: 400 }),
    };
  }

  const attachment = await prisma.attachment.findFirst({
    where: {
      OR: [
        { fileUrl: `/uploads/${rawFilename}` },
        { fileUrl: `/api/uploads/${rawFilename}` },
      ],
    },
    include: {
      task: { select: { projectId: true } },
    },
  });

  if (attachment?.task?.projectId) {
    const hasAccess = await hasProjectAccess(
      currentUser.userId,
      attachment.task.projectId,
      currentUser.role
    );
    if (!hasAccess) {
      return {
        ok: false,
        response: NextResponse.json({ error: "Доступ заборонено" }, { status: 403 }),
      };
    }
  }

  let existingPath: string | null = null;
  let stat: fs.Stats | null = null;

  if (fs.existsSync(primaryPath)) {
    const candidateStat = fs.statSync(primaryPath);
    if (candidateStat.isFile()) {
      existingPath = primaryPath;
      stat = candidateStat;
    }
  }

  if (!existingPath) {
    const legacyDir = path.join(process.cwd(), "public", "uploads");
    const fallbackPath = resolveUploadFilePath(rawFilename, legacyDir);
    if (fallbackPath && fallbackPath !== primaryPath && fs.existsSync(fallbackPath)) {
      const candidateStat = fs.statSync(fallbackPath);
      if (candidateStat.isFile()) {
        existingPath = fallbackPath;
        stat = candidateStat;
      }
    }
  }

  if (!existingPath || !stat) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Файл не знайдено" }, { status: 404 }),
    };
  }

  return {
    ok: true,
    rawFilename,
    existingPath,
    stat,
    attachment: attachment
      ? { fileName: attachment.fileName, mimeType: attachment.mimeType }
      : null,
  };
}

function buildFileHeaders(
  rawFilename: string,
  attachment: { fileName: string; mimeType: string | null } | null,
  forceDownload: boolean
): Record<string, string> {
  const contentType = getMimeTypeFromFilename(rawFilename, attachment?.mimeType);
  const dispositionType =
    !forceDownload && isSafeInlineMimeType(contentType) ? "inline" : "attachment";
  const downloadName = attachment?.fileName || rawFilename;
  const asciiName = downloadName.replace(/[^\x20-\x7E]/g, "_").replace(/["\\]/g, "_");
  const contentDisposition = `${dispositionType}; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(
    downloadName
  )}`;

  return {
    "Content-Type": contentType,
    "Content-Disposition": contentDisposition,
    "Accept-Ranges": "bytes",
    "X-Content-Type-Options": "nosniff",
    "X-Accel-Buffering": "no",
    "Content-Security-Policy":
      "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'",
    "Cache-Control": "private, max-age=3600, no-transform",
  };
}

export async function HEAD(
  req: Request,
  { params }: { params: { filename: string } }
) {
  try {
    const resolved = await resolveAuthorizedUpload(params.filename);
    if (!resolved.ok) return resolved.response;

    const url = new URL(req.url);
    const forceDownload = url.searchParams.get("download") === "1";
    const baseHeaders = buildFileHeaders(
      resolved.rawFilename,
      resolved.attachment,
      forceDownload
    );

    return new Response(null, {
      status: 200,
      headers: {
        ...baseHeaders,
        "Content-Length": String(resolved.stat.size),
      },
    });
  } catch (error: any) {
    console.error("HEAD /api/uploads/[filename] error:", error);
    return NextResponse.json(
      { error: error?.message || "Помилка читання файлу" },
      { status: 500 }
    );
  }
}

export async function GET(
  req: Request,
  { params }: { params: { filename: string } }
) {
  try {
    const resolved = await resolveAuthorizedUpload(params.filename);
    if (!resolved.ok) return resolved.response;

    const { rawFilename, existingPath, stat, attachment } = resolved;
    const url = new URL(req.url);
    const forceDownload = url.searchParams.get("download") === "1";
    const baseHeaders = buildFileHeaders(rawFilename, attachment, forceDownload);

    const rangeHeader = req.headers.get("range");
    const parsedRange = parseByteRange(rangeHeader, stat.size);

    if (parsedRange === "invalid") {
      return new Response(null, {
        status: 416,
        headers: {
          "Content-Range": `bytes */${stat.size}`,
          "Accept-Ranges": "bytes",
        },
      });
    }

    if (parsedRange) {
      const { start, end } = parsedRange;
      const chunkSize = end - start + 1;
      const webStream = createFileWebStream(existingPath, {
        start,
        end,
        signal: req.signal,
      });

      return new Response(webStream, {
        status: 206,
        headers: {
          ...baseHeaders,
          "Content-Range": `bytes ${start}-${end}/${stat.size}`,
          "Content-Length": String(chunkSize),
        },
      });
    }

    const webStream = createFileWebStream(existingPath, { signal: req.signal });

    return new Response(webStream, {
      status: 200,
      headers: {
        ...baseHeaders,
        "Content-Length": String(stat.size),
      },
    });
  } catch (error: any) {
    console.error("GET /api/uploads/[filename] error:", error);
    return NextResponse.json(
      { error: error?.message || "Помилка читання файлу" },
      { status: 500 }
    );
  }
}
