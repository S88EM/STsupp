import { NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import { Readable } from "stream";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, hasProjectAccess } from "@/lib/auth";
import {
  getUploadsDir,
  resolveUploadFilePath,
  getMimeTypeFromFilename,
  isSafeInlineMimeType,
} from "@/lib/uploads";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(
  _req: Request,
  { params }: { params: { filename: string } }
) {
  try {
    const currentUser = await getCurrentUser();
    if (!currentUser) {
      return NextResponse.json({ error: "Необхідно авторизуватися" }, { status: 401 });
    }

    let rawFilename = params.filename || "";
    try {
      rawFilename = decodeURIComponent(rawFilename);
    } catch {
      // Keep raw filename if decodeURIComponent throws on malformed percent-encoding
    }

    const primaryPath = resolveUploadFilePath(rawFilename, getUploadsDir());
    if (!primaryPath) {
      return NextResponse.json({ error: "Некоректне ім'я файлу" }, { status: 400 });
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
        return NextResponse.json({ error: "Доступ заборонено" }, { status: 403 });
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
      return NextResponse.json({ error: "Файл не знайдено" }, { status: 404 });
    }

    const contentType = getMimeTypeFromFilename(rawFilename, attachment?.mimeType);
    const dispositionType = isSafeInlineMimeType(contentType) ? "inline" : "attachment";
    const downloadName = attachment?.fileName || rawFilename;
    const asciiName = downloadName.replace(/[^\x20-\x7E]/g, "_").replace(/["\\]/g, "_");
    const contentDisposition = `${dispositionType}; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(
      downloadName
    )}`;

    const nodeStream = fs.createReadStream(existingPath);
    const webStream = Readable.toWeb(nodeStream) as unknown as ReadableStream;

    return new NextResponse(webStream, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Content-Length": String(stat.size),
        "Content-Disposition": contentDisposition,
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy":
          "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'",
        "Cache-Control": "private, max-age=3600",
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
