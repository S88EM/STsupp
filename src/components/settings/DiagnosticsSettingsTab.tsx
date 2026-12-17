"use client";

import React, { useState, useEffect, useCallback } from "react";
import {
  Terminal,
  RefreshCw,
  Download,
  Search,
  ShieldCheck,
  AlertCircle,
  Loader2,
} from "lucide-react";
import { useI18n } from "@/lib/i18n";

interface LogSourceInfo {
  id: string;
  label: string;
  category: string;
  available: boolean;
  sizeBytes: number;
  updatedAt?: string;
}

interface DiagnosticsSummary {
  appVersion: string;
  nodeVersion: string;
  platform: string;
  arch: string;
  uptimeSeconds: number;
  memoryUsageMb: number;
  deploymentEnv: string;
  timestamp: string;
}

interface LogLineEntry {
  timestamp?: string;
  severity: "error" | "warn" | "info";
  text: string;
}

interface DiagnosticsResponse {
  summary: DiagnosticsSummary;
  sources: LogSourceInfo[];
  activeSource: LogSourceInfo;
  lines: LogLineEntry[];
  totalLines: number;
  truncated: boolean;
  fetchedAt: string;
}

interface DiagnosticsSettingsTabProps {
  isActive?: boolean;
}

function formatUptime(seconds: number): string {
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  if (hrs > 0) return `${hrs}h ${mins}m`;
  if (mins > 0) return `${mins}m ${secs}s`;
  return `${secs}s`;
}

export function DiagnosticsSettingsTab({ isActive = false }: DiagnosticsSettingsTabProps) {
  const { dict } = useI18n();
  const [data, setData] = useState<DiagnosticsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [source, setSource] = useState("runtime");
  const [severity, setSeverity] = useState("all");
  const [linesLimit, setLinesLimit] = useState("200");
  const [searchInput, setSearchInput] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");

  const fetchLogs = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const params = new URLSearchParams({
        source,
        severity,
        lines: linesLimit,
      });
      if (appliedSearch.trim()) {
        params.set("search", appliedSearch.trim());
      }
      const res = await fetch(`/api/settings/diagnostics/logs?${params.toString()}`, {
        cache: "no-store",
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json?.error || dict.diagnostics.loadError);
      }
      setData(json);
    } catch (err: any) {
      setError(err?.message || dict.diagnostics.loadError);
    } finally {
      setLoading(false);
    }
  }, [source, severity, linesLimit, appliedSearch, dict.diagnostics.loadError]);

  useEffect(() => {
    if (isActive) {
      fetchLogs();
    }
  }, [isActive, fetchLogs]);

  const handleDownload = async () => {
    try {
      setDownloading(true);
      setError(null);
      const params = new URLSearchParams({
        source,
        severity,
        lines: String(Math.max(Number(linesLimit) || 200, 1000)),
      });
      if (appliedSearch.trim()) {
        params.set("search", appliedSearch.trim());
      }
      const res = await fetch(`/api/settings/diagnostics/logs/download?${params.toString()}`, {
        cache: "no-store",
      });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        throw new Error(json?.error || dict.diagnostics.downloadError);
      }
      const blob = await res.blob();
      const disposition = res.headers.get("content-disposition") || "";
      const match = disposition.match(/filename="([^"]+)"/i);
      const filename = match?.[1] || `stsup-diagnostics-${source}.log`;

      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
    } catch (err: any) {
      setError(err?.message || dict.diagnostics.downloadError);
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Security Notice */}
      <div className="bg-card border border-border rounded-2xl p-5 sm:p-6 space-y-4 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-base font-bold text-foreground flex items-center gap-2">
              <Terminal className="w-5 h-5 text-primary" />
              <span>{dict.diagnostics.title}</span>
            </h2>
            <p className="text-xs text-muted-foreground">{dict.diagnostics.subtitle}</p>
          </div>

          <div className="flex items-center gap-2 flex-shrink-0">
            <button
              type="button"
              onClick={fetchLogs}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-secondary hover:bg-secondary/80 text-xs font-semibold text-foreground border border-border transition-colors cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
              <span>{dict.diagnostics.refreshBtn}</span>
            </button>

            <button
              type="button"
              onClick={handleDownload}
              disabled={downloading || loading}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-semibold shadow-sm transition-colors cursor-pointer disabled:opacity-50"
            >
              {downloading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              <span>{downloading ? dict.diagnostics.downloading : dict.diagnostics.downloadBtn}</span>
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-xs text-emerald-400">
          <ShieldCheck className="w-4 h-4 flex-shrink-0" />
          <span>{dict.diagnostics.securityNotice}</span>
        </div>

        {/* Summary Cards */}
        {data?.summary && (
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
            <div className="p-3 rounded-xl bg-secondary/40 border border-border/70">
              <div className="text-[10px] text-muted-foreground uppercase">{dict.diagnostics.envVersion}</div>
              <div className="text-xs font-bold text-foreground font-mono mt-0.5">v{data.summary.appVersion}</div>
            </div>
            <div className="p-3 rounded-xl bg-secondary/40 border border-border/70">
              <div className="text-[10px] text-muted-foreground uppercase">{dict.diagnostics.envRuntime}</div>
              <div className="text-xs font-bold text-foreground font-mono mt-0.5 truncate">
                {data.summary.nodeVersion} ({data.summary.platform})
              </div>
            </div>
            <div className="p-3 rounded-xl bg-secondary/40 border border-border/70">
              <div className="text-[10px] text-muted-foreground uppercase">{dict.diagnostics.envMode}</div>
              <div className="text-xs font-bold text-foreground font-mono mt-0.5">{data.summary.deploymentEnv}</div>
            </div>
            <div className="p-3 rounded-xl bg-secondary/40 border border-border/70">
              <div className="text-[10px] text-muted-foreground uppercase">{dict.diagnostics.envUptime}</div>
              <div className="text-xs font-bold text-foreground font-mono mt-0.5">
                {formatUptime(data.summary.uptimeSeconds)}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-secondary/40 border border-border/70 col-span-2 sm:col-span-1">
              <div className="text-[10px] text-muted-foreground uppercase">{dict.diagnostics.envMemory}</div>
              <div className="text-xs font-bold text-foreground font-mono mt-0.5">{data.summary.memoryUsageMb} MB</div>
            </div>
          </div>
        )}
      </div>

      {/* Filters */}
      <div className="bg-card border border-border rounded-2xl p-4 sm:p-5 space-y-4 shadow-sm">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="space-y-1">
            <label className="text-[11px] font-semibold text-muted-foreground block">
              {dict.diagnostics.sourceLabel}
            </label>
            <select
              value={source}
              onChange={(e) => setSource(e.target.value)}
              className="w-full text-xs px-3 py-2 rounded-xl bg-secondary/60 border border-border text-foreground font-medium focus:outline-none focus:ring-1 focus:ring-primary"
            >
              {(data?.sources || [{ id: "runtime", label: "Runtime (Application stdout/stderr)" }]).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label className="text-[11px] font-semibold text-muted-foreground block">
              {dict.diagnostics.severityLabel}
            </label>
            <select
              value={severity}
              onChange={(e) => setSeverity(e.target.value)}
              className="w-full text-xs px-3 py-2 rounded-xl bg-secondary/60 border border-border text-foreground font-medium focus:outline-none focus:ring-1 focus:ring-primary"
            >
              <option value="all">{dict.diagnostics.severityAll}</option>
              <option value="error">{dict.diagnostics.severityError}</option>
              <option value="warn">{dict.diagnostics.severityWarn}</option>
              <option value="info">{dict.diagnostics.severityInfo}</option>
            </select>
          </div>

          <div className="space-y-1">
            <label className="text-[11px] font-semibold text-muted-foreground block">
              {dict.diagnostics.linesLabel}
            </label>
            <select
              value={linesLimit}
              onChange={(e) => setLinesLimit(e.target.value)}
              className="w-full text-xs px-3 py-2 rounded-xl bg-secondary/60 border border-border text-foreground font-medium focus:outline-none focus:ring-1 focus:ring-primary"
            >
              <option value="100">100</option>
              <option value="200">200</option>
              <option value="500">500</option>
              <option value="1000">1000</option>
              <option value="2000">2000</option>
            </select>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              setAppliedSearch(searchInput);
            }}
            className="space-y-1"
          >
            <label className="text-[11px] font-semibold text-muted-foreground block">
              {dict.common.search}
            </label>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                onBlur={() => setAppliedSearch(searchInput)}
                placeholder={dict.diagnostics.searchPlaceholder}
                className="w-full text-xs pl-8 pr-3 py-2 rounded-xl bg-secondary/60 border border-border text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>
          </form>
        </div>

        {error && (
          <div className="flex items-center gap-2 px-3 py-2.5 rounded-xl bg-destructive/15 border border-destructive/30 text-xs text-destructive">
            <AlertCircle className="w-4 h-4 flex-shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Log Output Window */}
        <div className="rounded-xl border border-border bg-slate-950 text-slate-200 overflow-hidden">
          <div className="px-3 py-2 bg-slate-900/90 border-b border-slate-800 flex items-center justify-between text-[11px] text-slate-400 font-mono">
            <span>
              {dict.diagnostics.linesShown}: {data?.totalLines ?? 0}
            </span>
            {data?.truncated && (
              <span className="text-amber-400">{dict.diagnostics.truncatedNotice}</span>
            )}
          </div>

          <div className="max-h-[480px] overflow-auto p-3 font-mono text-[11px] leading-relaxed space-y-1">
            {loading && !data ? (
              <div className="py-10 text-center text-slate-400">{dict.common.loading}</div>
            ) : !data || data.lines.length === 0 ? (
              <div className="py-10 text-center text-slate-400">{dict.diagnostics.emptyLogs}</div>
            ) : (
              data.lines.map((entry, idx) => (
                <div
                  key={idx}
                  className={`px-2 py-0.5 rounded whitespace-pre-wrap break-words ${
                    entry.severity === "error"
                      ? "bg-red-500/10 text-red-300"
                      : entry.severity === "warn"
                      ? "bg-amber-500/10 text-amber-300"
                      : "text-slate-200"
                  }`}
                >
                  {entry.text}
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
