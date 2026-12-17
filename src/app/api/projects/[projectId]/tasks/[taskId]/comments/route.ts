import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, verifyTaskAccess } from "@/lib/auth";
import { notifyNewComment } from "@/lib/notifications";

export async function POST(
  req: Request,
  { params }: { params: { projectId: string; taskId: string } }
) {
  try {
    const { projectId, taskId } = params;
    const currentUser = await getCurrentUser();

    if (!currentUser) {
      return NextResponse.json({ error: "Необхідно авторизуватися для додавання коментаря" }, { status: 401 });
    }

    const access = await verifyTaskAccess(currentUser, projectId, taskId);
    if (!access.ok) {
      return NextResponse.json({ error: access.error }, { status: access.status });
    }

    const body = await req.json();
    const { content } = body;

    if (!content?.trim()) {
      return NextResponse.json({ error: "Текст коментаря обов'язковий" }, { status: 400 });
    }

    const authorId = currentUser.userId;

    const comment = await prisma.comment.create({
      data: {
        taskId,
        content: content.trim(),
        authorType: "USER",
        authorName: null,
        authorId,
      },
      include: {
        author: { select: { id: true, name: true, email: true, avatarUrl: true } },
      },
    });

    notifyNewComment({
      taskId,
      commentId: comment.id,
      authorId,
      origin: req.headers.get("origin") || undefined,
    }).catch((err) => console.error("notifyNewComment error:", err));

    return NextResponse.json(comment, { status: 201 });
  } catch (error: any) {
    console.error("POST comment error:", error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
