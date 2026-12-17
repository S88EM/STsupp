"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  CheckSquare,
  LayoutGrid,
  ListTodo,
  Plus,
  Menu,
  X,
  BarChart3,
  LifeBuoy,
  Users,
  Settings,
  Layers,
  LogOut,
  Ticket,
  UserCheck,
} from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { getMobileNavPolicy } from "@/lib/pwa";
import { ThemeSwitcherButton } from "@/components/theme/ThemeSwitcher";
import { LanguageSwitcher } from "@/components/i18n/LanguageSwitcher";
import type { JiraNavSection } from "@/components/jira/ProjectSidebar";

export interface MobileBottomNavProps {
  mode: "workspace" | "portal";
  userRole?: string | null;
  userName?: string | null;
  userEmail?: string | null;
  // Workspace props
  activeSection?: JiraNavSection;
  onSelectSection?: (section: JiraNavSection) => void;
  onCreateIssue?: () => void;
  currentProjectId?: string;
  projects?: Array<{ id: string; name: string; key: string }>;
  onOpenProjectSettings?: () => void;
  // Portal props
  scopeFilter?: "all" | "my";
  onScopeFilterChange?: (scope: "all" | "my") => void;
  selectedPortalProjectId?: string;
  onSelectPortalProject?: (projectId: string) => void;
  onCreateTicket?: () => void;
  onLogout?: () => void;
}

export const MobileBottomNav: React.FC<MobileBottomNavProps> = ({
  mode,
  userRole,
  userName,
  userEmail,
  activeSection,
  onSelectSection,
  onCreateIssue,
  currentProjectId,
  projects = [],
  onOpenProjectSettings,
  scopeFilter = "all",
  onScopeFilterChange,
  selectedPortalProjectId = "",
  onSelectPortalProject,
  onCreateTicket,
  onLogout,
}) => {
  const { dict } = useI18n();
  const [drawerOpen, setDrawerOpen] = useState(false);

  const policy = getMobileNavPolicy(userRole);
  const isPortalOrClient = mode === "portal" || policy.isClient;

  const handlePrimaryAction = () => {
    if (isPortalOrClient) {
      onCreateTicket?.();
    } else {
      onCreateIssue?.();
    }
  };

  return (
    <>
      {/* Slide-up Mobile Drawer */}
      {drawerOpen && (
        <div className="md:hidden fixed inset-0 z-50 flex flex-col justify-end">
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-xs"
            onClick={() => setDrawerOpen(false)}
          />
          <div className="relative z-10 bg-card border-t border-border rounded-t-2xl shadow-2xl max-h-[82vh] overflow-y-auto p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] space-y-4 animate-in slide-in-from-bottom-4 duration-150">
            {/* Drawer Header */}
            <div className="flex items-center justify-between pb-3 border-b border-border/80">
              <div className="min-w-0">
                <div className="text-sm font-bold text-foreground truncate">
                  {userName || "STsup"}
                </div>
                {userEmail && (
                  <div className="text-[11px] text-muted-foreground truncate">{userEmail}</div>
                )}
              </div>
              <button
                onClick={() => setDrawerOpen(false)}
                aria-label={dict.common.close}
                className="p-2 rounded-xl bg-secondary/60 hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isPortalOrClient ? (
              /* CLIENT / Portal Drawer — strictly scoped to /portal flows */
              <div className="space-y-3">
                {projects.length > 1 && onSelectPortalProject && (
                  <div className="space-y-1.5">
                    <label className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider block">
                      {dict.pwa.switchProject}
                    </label>
                    <select
                      value={selectedPortalProjectId}
                      onChange={(e) => {
                        onSelectPortalProject(e.target.value);
                        setDrawerOpen(false);
                      }}
                      className="w-full text-xs px-3 py-2 rounded-xl bg-secondary/60 border border-border text-foreground font-medium"
                    >
                      <option value="">
                        {dict.common.all} ({projects.length})
                      </option>
                      {projects.map((p) => (
                        <option key={p.id} value={p.id}>
                          [{p.key}] {p.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {!policy.isClient && (
                  <Link
                    href={policy.defaultHref}
                    onClick={() => setDrawerOpen(false)}
                    className="flex items-center gap-2.5 px-3 py-2.5 rounded-xl bg-secondary/50 hover:bg-secondary text-xs font-medium text-foreground transition-colors"
                  >
                    <LayoutGrid className="w-4 h-4 text-primary" />
                    <span>{dict.nav.devPanel}</span>
                  </Link>
                )}
              </div>
            ) : (
              /* ENGINEER / ADMIN Workspace Drawer */
              <div className="space-y-4">
                {/* Project Switcher */}
                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
                    {dict.pwa.switchProject}
                  </div>
                  <div className="grid grid-cols-1 gap-1 max-h-40 overflow-y-auto">
                    {policy.canAccessAllProjects && (
                      <Link
                        href="/projects/all"
                        onClick={() => setDrawerOpen(false)}
                        className={`flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-medium transition-colors ${
                          currentProjectId === "all"
                            ? "bg-primary/15 text-primary border border-primary/25"
                            : "bg-secondary/40 text-foreground hover:bg-secondary"
                        }`}
                      >
                        <Layers className="w-4 h-4" />
                        <span>{dict.nav.allProjects}</span>
                      </Link>
                    )}
                    {projects.map((p) => (
                      <Link
                        key={p.id}
                        href={`/projects/${p.id}`}
                        onClick={() => setDrawerOpen(false)}
                        className={`flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-medium transition-colors ${
                          currentProjectId === p.id
                            ? "bg-primary/15 text-primary border border-primary/25"
                            : "bg-secondary/40 text-foreground hover:bg-secondary"
                        }`}
                      >
                        <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-card border border-border">
                          {p.key}
                        </span>
                        <span className="truncate">{p.name}</span>
                      </Link>
                    ))}
                  </div>
                </div>

                {/* Extra Actions & Admin Links */}
                <div className="grid grid-cols-2 gap-2">
                  {policy.canAccessReports && onSelectSection && (
                    <button
                      onClick={() => {
                        onSelectSection("reports");
                        setDrawerOpen(false);
                      }}
                      className="flex items-center gap-2 px-3 py-2.5 rounded-xl bg-secondary/50 hover:bg-secondary text-xs font-medium text-foreground"
                    >
                      <BarChart3 className="w-4 h-4 text-cyan-400" />
                      <span>{dict.nav.reports}</span>
                    </button>
                  )}

                  <Link
                    href="/portal"
                    onClick={() => setDrawerOpen(false)}
                    className="flex items-center gap-2 px-3 py-2.5 rounded-xl bg-secondary/50 hover:bg-secondary text-xs font-medium text-foreground"
                  >
                    <LifeBuoy className="w-4 h-4 text-primary" />
                    <span className="truncate">{dict.nav.portal}</span>
                  </Link>

                  {policy.canAccessUsers && (
                    <Link
                      href="/users"
                      onClick={() => setDrawerOpen(false)}
                      className="flex items-center gap-2 px-3 py-2.5 rounded-xl bg-secondary/50 hover:bg-secondary text-xs font-medium text-foreground"
                    >
                      <Users className="w-4 h-4 text-primary" />
                      <span>{dict.nav.users}</span>
                    </Link>
                  )}

                  {policy.canAccessSettings && (
                    <Link
                      href="/settings"
                      onClick={() => setDrawerOpen(false)}
                      className="flex items-center gap-2 px-3 py-2.5 rounded-xl bg-secondary/50 hover:bg-secondary text-xs font-medium text-foreground"
                    >
                      <Settings className="w-4 h-4 text-primary" />
                      <span>{dict.nav.settings}</span>
                    </Link>
                  )}

                  {policy.canAccessSettings && onOpenProjectSettings && (
                    <button
                      onClick={() => {
                        setDrawerOpen(false);
                        onOpenProjectSettings();
                      }}
                      className="col-span-2 flex items-center gap-2 px-3 py-2.5 rounded-xl bg-secondary/50 hover:bg-secondary text-xs font-medium text-foreground"
                    >
                      <Settings className="w-4 h-4 text-muted-foreground" />
                      <span>{dict.nav.projectSettings}</span>
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Theme, Language & Logout */}
            <div className="pt-3 border-t border-border/80 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <LanguageSwitcher variant="toggle" />
                <ThemeSwitcherButton />
              </div>
              {onLogout && (
                <button
                  onClick={() => {
                    setDrawerOpen(false);
                    onLogout();
                  }}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-destructive/15 text-destructive text-xs font-semibold"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>{dict.nav.logout}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Fixed Bottom Navigation Bar (Mobile only) */}
      <nav
        aria-label={dict.pwa.menu}
        className="md:hidden fixed bottom-0 inset-x-0 z-40 border-t border-border bg-card/95 backdrop-blur-md pb-[env(safe-area-inset-bottom)]"
      >
        {isPortalOrClient ? (
          <div className="grid grid-cols-4 h-14 items-center px-1">
            <button
              onClick={() => onScopeFilterChange?.("all")}
              className={`flex flex-col items-center justify-center gap-0.5 py-1 rounded-lg text-[10px] font-medium transition-colors ${
                scopeFilter === "all" ? "text-primary font-semibold" : "text-muted-foreground"
              }`}
            >
              <Ticket className="w-4 h-4" />
              <span className="truncate max-w-[76px]">{dict.pwa.allTickets}</span>
            </button>

            <button
              onClick={() => onScopeFilterChange?.("my")}
              className={`flex flex-col items-center justify-center gap-0.5 py-1 rounded-lg text-[10px] font-medium transition-colors ${
                scopeFilter === "my" ? "text-primary font-semibold" : "text-muted-foreground"
              }`}
            >
              <UserCheck className="w-4 h-4" />
              <span className="truncate max-w-[76px]">{dict.pwa.myTickets}</span>
            </button>

            <button
              onClick={handlePrimaryAction}
              aria-label={dict.portal.newTicket}
              className="flex flex-col items-center justify-center"
            >
              <span className="w-10 h-10 rounded-full bg-primary text-primary-foreground shadow-md shadow-primary/30 flex items-center justify-center">
                <Plus className="w-5 h-5" />
              </span>
            </button>

            <button
              onClick={() => setDrawerOpen(true)}
              className="flex flex-col items-center justify-center gap-0.5 py-1 rounded-lg text-[10px] font-medium text-muted-foreground hover:text-foreground transition-colors"
            >
              <Menu className="w-4 h-4" />
              <span>{dict.pwa.menu}</span>
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-5 h-14 items-center px-1">
            <button
              onClick={() => onSelectSection?.("issues")}
              className={`flex flex-col items-center justify-center gap-0.5 py-1 rounded-lg text-[10px] font-medium transition-colors ${
                activeSection === "issues" ? "text-primary font-semibold" : "text-muted-foreground"
              }`}
            >
              <CheckSquare className="w-4 h-4" />
              <span className="truncate max-w-[64px]">{dict.nav.issues}</span>
            </button>

            <button
              onClick={() => onSelectSection?.("board")}
              className={`flex flex-col items-center justify-center gap-0.5 py-1 rounded-lg text-[10px] font-medium transition-colors ${
                activeSection === "board" ? "text-primary font-semibold" : "text-muted-foreground"
              }`}
            >
              <LayoutGrid className="w-4 h-4" />
              <span className="truncate max-w-[64px]">{dict.nav.board}</span>
            </button>

            <button
              onClick={handlePrimaryAction}
              aria-label={dict.nav.createIssue}
              className="flex flex-col items-center justify-center"
            >
              <span className="w-10 h-10 rounded-full bg-primary text-primary-foreground shadow-md shadow-primary/30 flex items-center justify-center">
                <Plus className="w-5 h-5" />
              </span>
            </button>

            <button
              onClick={() => onSelectSection?.("backlog")}
              className={`flex flex-col items-center justify-center gap-0.5 py-1 rounded-lg text-[10px] font-medium transition-colors ${
                activeSection === "backlog" ? "text-primary font-semibold" : "text-muted-foreground"
              }`}
            >
              <ListTodo className="w-4 h-4" />
              <span className="truncate max-w-[64px]">{dict.nav.backlog}</span>
            </button>

            <button
              onClick={() => setDrawerOpen(true)}
              className="flex flex-col items-center justify-center gap-0.5 py-1 rounded-lg text-[10px] font-medium text-muted-foreground hover:text-foreground transition-colors"
            >
              <Menu className="w-4 h-4" />
              <span>{dict.pwa.menu}</span>
            </button>
          </div>
        )}
      </nav>
    </>
  );
};
