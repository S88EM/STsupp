import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { logAuditEvent, AUDIT_ACTIONS } from "@/lib/audit";
import {
  getDiagnosticsLogs,
  LogSeverityFilter,
} from "@/lib/diagnostics";

export const dynamic = "force-dynamic";

const ALLOWED_SEVERITIES = new Set<LogSeverityFilter>(["all", "error", "warn", "info"]);

export async function GET(req: Request) {
  try {
    const currentUser = await getCurrentUser();
    if (!currentUser) {
      return NextResponse.json({ error: "Необхідно авторизуватись" }, { status: 401 });
    }

    if (currentUser.role !== "ADMIN") {
      return NextResponse.json(
        { error: "Діагностика та логи доступні виключно адміністраторам" },
        { status: 403 }
      );
    }

    const { searchParams } = new URL(req.url);
    const source = searchParams.get("source") || "runtime";
    const linesParam = searchParams.get("lines");
    const severityParam = (searchParams.get("severity") || "all").toLowerCase() as LogSeverityFilter;
    const severity: LogSeverityFilter = ALLOWED_SEVERITIES.has(severityParam)
      ? severityParam
      : "all";
    const search = searchParams.get("search") || "";

    const result = getDiagnosticsLogs({
      sourceId: source,
      lines: linesParam,
      severity,
      search,
    });

    if ("error" in result) {
      return NextResponse.json(
        { error: "Недопустиме або недоступне джерело логів" },
        { status: 400 }
      );
    }

    const ipAddress =
      req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      req.headers.get("x-real-ip") ||
      null;

    await logAuditEvent({
      actor: {
        userId: currentUser.userId,
        email: currentUser.email,
        name: currentUser.name,
      },
      action: AUDIT_ACTIONS.DIAGNOSTICS_LOGS_VIEW,
      targetType: "SYSTEM",
      targetId: result.activeSource.id,
      details: {
        source: result.activeSource.id,
        linesRequested: linesParam || "default",
        linesReturned: result.totalLines,
        severity,
        hasSearch: Boolean(search.trim()),
      },
      ipAddress,
    });

    return NextResponse.json(result, {
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate",
      },
    });
  } catch (error: any) {
    console.error("GET /api/settings/diagnostics/logs error:", error);
    return NextResponse.json(
      { error: error?.message || "Помилка отримання діагностичних логів" },
      { status: 500 }
    );
  }
}
