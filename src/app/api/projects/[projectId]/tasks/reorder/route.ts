import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, hasProjectAccess, canChangeTaskStatus } from "@/lib/auth";
import { notifyStatusChange } from "@/lib/notifications";
import { logAuditEvent, AUDIT_ACTIONS } from "@/lib/audit";

export async function POST(
  req: Request,
  { params }: { params: { projectId: string } }
) {
  try {
    const { projectId } = params;
    const currentUser = await getCurrentUser();
    if (!currentUser) {
      return NextResponse.json({ error: "Необхідно авторизуватись" }, { status: 401 });
    }

    const hasAccess = await hasProjectAccess(currentUser.userId, projectId, currentUser.role);
    if (!hasAccess) {
      return NextResponse.json({ error: "У вас немає доступу до цього проєкту" }, { status: 403 });
    }

    // CLIENT role is forbidden from reordering or moving tasks between statuses/columns
    if (!canChangeTaskStatus(currentUser.role)) {
      return NextResponse.json(
        { error: "Клієнти не мають права переводити задачу в інші статуси" },
        { status: 403 }
      );
    }
    const body = await req.json();
    const {
      taskId,
      destinationColumnId,
      updatedTasks, // array of { id: string; columnId: string; orderIndex: number }
    } = body;

    if (!Array.isArray(updatedTasks) || updatedTasks.length === 0) {
      return NextResponse.json({ error: "updatedTasks array is required" }, { status: 400 });
    }

    const requestedTaskIds = Array.from(new Set(updatedTasks.map((t: any) => t?.id).filter(Boolean)));
    const requestedColIds = Array.from(new Set(updatedTasks.map((t: any) => t?.columnId).filter(Boolean)));

    if (requestedTaskIds.length !== updatedTasks.length) {
      return NextResponse.json({ error: "Некоректний формат updatedTasks" }, { status: 400 });
    }

    const [dbTasks, dbColumns] = await Promise.all([
      prisma.task.findMany({
        where: { id: { in: requestedTaskIds } },
        select: { id: true, projectId: true },
      }),
      prisma.column.findMany({
        where: { id: { in: requestedColIds } },
        select: { id: true, projectId: true },
      }),
    ]);

    if (dbTasks.length !== requestedTaskIds.length) {
      return NextResponse.json({ error: "Деякі задачі не знайдено" }, { status: 404 });
    }

    const taskProjectMap = new Map(dbTasks.map((t) => [t.id, t.projectId]));
    const colProjectMap = new Map(dbColumns.map((c) => [c.id, c.projectId]));
    const checkedProjects = new Set<string>();

    for (const item of updatedTasks) {
      const taskProjId = taskProjectMap.get(item.id);
      const colProjId = colProjectMap.get(item.columnId);
      if (!taskProjId || !colProjId || taskProjId !== colProjId) {
        return NextResponse.json(
          { error: "Задача та цільова колонка повинні належати одному проекту" },
          { status: 400 }
        );
      }
      if (projectId !== "all" && taskProjId !== projectId) {
        return NextResponse.json(
          { error: "Задача не належить вказаному проекту" },
          { status: 403 }
        );
      }
      if (!checkedProjects.has(taskProjId)) {
        const projAllowed = await hasProjectAccess(currentUser.userId, taskProjId, currentUser.role);
        if (!projAllowed) {
          return NextResponse.json(
            { error: "У вас немає доступу до одного з проєктів" },
            { status: 403 }
          );
        }
        checkedProjects.add(taskProjId);
      }
    }

    let oldColumnId: string | null = null;
    let actualProjectId = projectId;
    if (taskId && destinationColumnId) {
      const currentTask = await prisma.task.findUnique({
        where: { id: taskId },
        select: { columnId: true, projectId: true },
      });
      if (currentTask) {
        actualProjectId = currentTask.projectId;
        if (currentTask.columnId !== destinationColumnId) {
          oldColumnId = currentTask.columnId;
        }
      }
    }

    // Run updates in a single Prisma transaction using primary key id
    await prisma.$transaction(
      updatedTasks.map((t) =>
        prisma.task.update({
          where: { id: t.id },
          data: {
            columnId: t.columnId,
            orderIndex: t.orderIndex,
          },
        })
      )
    );

    // Notify status change if task moved between columns
    if (taskId && destinationColumnId && oldColumnId) {
      notifyStatusChange({
        taskId,
        oldColumnId,
        newColumnId: destinationColumnId,
        updatedByUserId: currentUser?.userId,
        origin: req.headers.get("origin") || undefined,
      }).catch((err) => console.error("notifyStatusChange on reorder error:", err));

      Promise.all([
        prisma.column.findUnique({ where: { id: oldColumnId }, select: { name: true } }),
        prisma.column.findUnique({ where: { id: destinationColumnId }, select: { name: true } }),
        prisma.task.findUnique({ where: { id: taskId }, select: { code: true, title: true } }),
      ]).then(([oldCol, newCol, movedTask]) => {
        if (oldCol && newCol && movedTask) {
          logAuditEvent({
            actor: {
              userId: currentUser.userId,
              email: currentUser.email,
              name: currentUser.name,
            },
            action: AUDIT_ACTIONS.TASK_UPDATE,
            targetType: "TASK",
            targetId: taskId,
            details: {
              projectId: actualProjectId,
              taskCode: movedTask.code,
              taskTitle: movedTask.title,
              actorRole: currentUser.role,
              changes: {
                status: {
                  old: oldCol.name,
                  new: newCol.name,
                  oldColumnId,
                  newColumnId: destinationColumnId,
                },
              },
            },
            ipAddress: req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || null,
          }).catch((err) => console.error("logAuditEvent on reorder error:", err));
        }
      }).catch((err) => console.error("Error logging audit event for reorder:", err));
    }

    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error("POST /api/projects/[id]/tasks/reorder error:", error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
