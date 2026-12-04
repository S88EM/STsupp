import { NextResponse } from "next/server";
import path from "path";
import fs from "fs";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, hasProjectAccess } from "@/lib/auth";
import {
  getSystemSettings,
  getMaxAttachmentSizeBytes,
  isBlockedExtension,
} from "@/lib/system-settings";
import {
  getUploadsDir,
  getExtensionForUpload,
  resolveUploadFilePath,
} from "@/lib/uploads";

export async function GET(
  req: Request,
  { params }: { params: { projectId: string; taskId: string } }
) {
  try {
    const { projectId, taskId } = params;
    const currentUser = await getCurrentUser();

    if (!currentUser) {
      return NextResponse.json({ error: "Необхідно авторизуватися" }, { status: 401 });
    }

    const hasAccess = await hasProjectAccess(currentUser.userId, projectId, currentUser.role);
    if (!hasAccess) {
      return NextResponse.json({ error: "Доступ заборонено" }, { status: 403 });
    }

    const attachments = await prisma.attachment.findMany({
      where: { taskId },
      orderBy: { createdAt: "desc" },
    });

    return NextResponse.json(attachments);
  } catch (error: any) {
    console.error("GET attachments error:", error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function POST(
  req: Request,
  { params }: { params: { projectId: string; taskId: string } }
) {
  try {
    const { projectId, taskId } = params;
    const currentUser = await getCurrentUser();

    if (!currentUser) {
      return NextResponse.json({ error: "Необхідно авторизуватися" }, { status: 401 });
    }

    const hasAccess = await hasProjectAccess(currentUser.userId, projectId, currentUser.role);
    if (!hasAccess) {
      return NextResponse.json({ error: "Доступ заборонено" }, { status: 403 });
    }

    const task = await prisma.task.findUnique({
      where: { id: taskId },
      select: { id: true, projectId: true },
    });
    if (!task) {
      return NextResponse.json({ error: "Задачу не знайдено" }, { status: 404 });
    }
    if (projectId === "all") {
      const hasTaskProjectAccess = await hasProjectAccess(
        currentUser.userId,
        task.projectId,
        currentUser.role
      );
      if (!hasTaskProjectAccess) {
        return NextResponse.json({ error: "Доступ заборонено" }, { status: 403 });
      }
    }

    const formData = await req.formData();
    const file = formData.get("file") as File | null;

    if (!file) {
      return NextResponse.json({ error: "Файл не надано" }, { status: 400 });
    }

    // 1. Dynamic file size limit from system settings (default: 25 MB)
    const maxSizeBytes = getMaxAttachmentSizeBytes();
    const maxMb = getSystemSettings().maxAttachmentSizeMb;
    if (file.size > maxSizeBytes) {
      return NextResponse.json(
        { error: `Розмір файлу перевищує встановлений ліміт системи (${maxMb} МБ)` },
        { status: 400 }
      );
    }

    // 2. Security validation: block dangerous executable & script extensions from settings
    if (isBlockedExtension(file.name)) {
      return NextResponse.json(
        { error: "Завантаження виконуваних файлів або скриптів заборонено політикою безпеки" },
        { status: 400 }
      );
    }

    const bytes = await file.arrayBuffer();
    const buffer = Buffer.from(bytes);

    // Save to persistent uploads directory (UPLOAD_DIR, /data/uploads, or public/uploads)
    const uploadDir = getUploadsDir();
    if (!fs.existsSync(uploadDir)) {
      fs.mkdirSync(uploadDir, { recursive: true });
    }

    const ext = getExtensionForUpload(file.name, file.type);
    const uniqueFileName = `${Date.now()}-${Math.random().toString(36).substring(2, 9)}${ext}`;
    const filePath = path.join(uploadDir, uniqueFileName);

    await fs.promises.writeFile(filePath, buffer);

    const fileUrl = `/api/uploads/${uniqueFileName}`;

    const attachment = await prisma.attachment.create({
      data: {
        taskId,
        fileName: file.name || uniqueFileName,
        fileUrl,
        fileSize: file.size,
        mimeType: file.type || "application/octet-stream",
      },
    });

    return NextResponse.json(attachment, { status: 201 });
  } catch (error: any) {
    console.error("POST attachment error:", error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function DELETE(
  req: Request,
  { params }: { params: { projectId: string; taskId: string } }
) {
  try {
    const { projectId, taskId } = params;
    const currentUser = await getCurrentUser();

    if (!currentUser) {
      return NextResponse.json({ error: "Необхідно авторизуватися" }, { status: 401 });
    }

    const hasAccess = await hasProjectAccess(currentUser.userId, projectId, currentUser.role);
    if (!hasAccess) {
      return NextResponse.json({ error: "Доступ заборонено" }, { status: 403 });
    }

    const { searchParams } = new URL(req.url);
    const attachmentId = searchParams.get("attachmentId");

    if (!attachmentId) {
      return NextResponse.json({ error: "Attachment ID обов'язковий" }, { status: 400 });
    }

    const attachment = await prisma.attachment.findUnique({
      where: { id: attachmentId, taskId },
    });

    if (attachment) {
      // Attempt to delete physical file from primary uploads directory or legacy fallback
      try {
        const uploadDir = getUploadsDir();
        const baseName = path.basename(attachment.fileUrl);
        const primaryPath = resolveUploadFilePath(baseName, uploadDir);
        if (primaryPath && fs.existsSync(primaryPath)) {
          fs.unlinkSync(primaryPath);
        }

        const legacyDir = path.join(process.cwd(), "public", "uploads");
        const fallbackPath = resolveUploadFilePath(baseName, legacyDir);
        if (fallbackPath && fallbackPath !== primaryPath && fs.existsSync(fallbackPath)) {
          fs.unlinkSync(fallbackPath);
        }
      } catch (e) {
        // ignore physical file delete failure
      }

      await prisma.attachment.delete({
        where: { id: attachmentId },
      });
    }

    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error("DELETE attachment error:", error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
