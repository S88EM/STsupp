import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { logAuditEvent, AUDIT_ACTIONS } from "@/lib/audit";
import {
  getDiagnosticsLogs,
  LogSeverityFilter,
  MAX_DOWNLOAD_BYTES,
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
        { error: "Завантаження діагностичних логів доступне виключно адміністраторам" },
        { status: 403 }
      );
    }

    const { searchParams } = new URL(req.url);
    const source = searchParams.get("source") || "runtime";
    const linesParam = searchParams.get("lines") || "1000";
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
      maxBytes: MAX_DOWNLOAD_BYTES,
    });

    if ("error" in result) {
      return NextResponse.json(
        { error: "Недопустиме або недоступне джерело логів" },
        { status: 400 }
      );
    }

    const headerLines = [
      "=== STsup Diagnostics Snapshot ===",
      `App Version: v${result.summary.appVersion}`,
      `Environment: ${result.summary.deploymentEnv} (${result.summary.platform}/${result.summary.arch}, Node ${result.summary.nodeVersion})`,
      `Source: ${result.activeSource.label} (${result.activeSource.id})`,
      `Severity Filter: ${severity}`,
      `Search Filter: ${search.trim() ? "[filtered]" : "(none)"}`,
      `Lines Included: ${result.totalLines}${result.truncated ? " (truncated)" : ""}`,
      `Generated At: ${result.fetchedAt}`,
      "==================================",
      "",
    ];

    const bodyText = [...headerLines, ...result.lines.map((l) => l.text)].join("\n");
    const boundedBuffer = Buffer.from(bodyText, "utf8").subarray(0, MAX_DOWNLOAD_BYTES);

    const safeSourceSlug = result.activeSource.id.replace(/[^a-zA-Z0-9_-]/g, "_");
    const dateSlug = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    const filename = `stsup-diagnostics-${safeSourceSlug}-${dateSlug}.log`;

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
      action: AUDIT_ACTIONS.DIAGNOSTICS_LOGS_DOWNLOAD,
      targetType: "SYSTEM",
      targetId: result.activeSource.id,
      details: {
        source: result.activeSource.id,
        filename,
        linesReturned: result.totalLines,
        bytesReturned: boundedBuffer.length,
        severity,
      },
      ipAddress,
    });

    return new NextResponse(boundedBuffer, {
      status: 200,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Content-Length": String(boundedBuffer.length),
        "Cache-Control": "no-store, no-transform",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error: any) {
    console.error("GET /api/settings/diagnostics/logs/download error:", error);
    return NextResponse.json(
      { error: error?.message || "Помилка завантаження діагностичних логів" },
      { status: 500 }
    );
  }
}
