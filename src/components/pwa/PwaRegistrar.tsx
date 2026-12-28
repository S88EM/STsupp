"use client";

import React, { useEffect, useState } from "react";
import { Download, WifiOff, X } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

const DISMISS_KEY = "stsup_pwa_install_dismissed";

export const PwaRegistrar: React.FC = () => {
  const { dict } = useI18n();
  const [isOffline, setIsOffline] = useState(false);
  const [offlineDismissed, setOfflineDismissed] = useState(false);
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [showInstallBanner, setShowInstallBanner] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;

    // Register Service Worker safely
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("/sw.js", { scope: "/" })
        .catch((err) => {
          console.warn("[PWA] Service Worker registration skipped:", err);
        });
    }

    // Track online/offline state with real server reachability check
    // (navigator.onLine can report false in local/VPN networks even when STsup is reachable)
    const verifyConnectivity = async () => {
      if (navigator.onLine) {
        setIsOffline(false);
        setOfflineDismissed(false);
        return;
      }
      try {
        const res = await fetch(`/manifest.json?_ping=${Date.now()}`, {
          method: "HEAD",
          cache: "no-store",
        });
        if (res.ok) {
          setIsOffline(false);
          return;
        }
      } catch {
        // Server truly unreachable
      }
      setIsOffline(true);
    };

    verifyConnectivity();
    const handleOnline = () => {
      setIsOffline(false);
      setOfflineDismissed(false);
    };
    const handleOffline = () => {
      verifyConnectivity();
    };
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);

    // Handle install prompt (only when not already standalone and not dismissed)
    const isStandalone =
      window.matchMedia?.("(display-mode: standalone)").matches ||
      (window.navigator as any).standalone === true;

    let dismissed = false;
    try {
      dismissed = sessionStorage.getItem(DISMISS_KEY) === "1";
    } catch (e) {}

    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      if (isStandalone || dismissed) return;
      setDeferredPrompt(e as BeforeInstallPromptEvent);
      setShowInstallBanner(true);
    };

    const handleAppInstalled = () => {
      setShowInstallBanner(false);
      setDeferredPrompt(null);
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstall);
    window.addEventListener("appinstalled", handleAppInstalled);

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("beforeinstallprompt", handleBeforeInstall);
      window.removeEventListener("appinstalled", handleAppInstalled);
    };
  }, []);

  const handleInstallClick = async () => {
    if (!deferredPrompt) return;
    try {
      await deferredPrompt.prompt();
      await deferredPrompt.userChoice;
    } catch (e) {}
    setShowInstallBanner(false);
    setDeferredPrompt(null);
  };

  const handleDismiss = () => {
    setShowInstallBanner(false);
    try {
      sessionStorage.setItem(DISMISS_KEY, "1");
    } catch (e) {}
  };

  return (
    <>
      {isOffline && !offlineDismissed && (
        <div
          role="status"
          className="fixed top-2 left-1/2 -translate-x-1/2 z-[100] max-w-[92vw] sm:max-w-md px-3.5 py-2 rounded-xl bg-amber-500/95 text-slate-950 shadow-xl border border-amber-300/60 flex items-center gap-2.5 text-xs backdrop-blur-md"
        >
          <WifiOff className="w-4 h-4 flex-shrink-0" />
          <div className="min-w-0 flex-1">
            <div className="font-bold leading-tight">{dict.pwa.offlineTitle}</div>
            <div className="text-[11px] opacity-90 leading-tight">{dict.pwa.offlineDesc}</div>
          </div>
          <button
            type="button"
            onClick={() => setOfflineDismissed(true)}
            aria-label={dict.pwa.dismiss}
            className="p-1 rounded-lg hover:bg-black/10 transition-colors cursor-pointer flex-shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {showInstallBanner && !isOffline && (
        <div className="fixed bottom-20 md:bottom-4 right-3 left-3 md:left-auto md:w-80 z-50 rounded-2xl bg-card/95 border border-border shadow-2xl p-3 flex items-center justify-between gap-2.5 backdrop-blur-md animate-in fade-in-50 slide-in-from-bottom-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-primary/15 text-primary flex items-center justify-center flex-shrink-0">
              <Download className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-bold text-foreground truncate">{dict.pwa.installTitle}</div>
              <div className="text-[11px] text-muted-foreground truncate">{dict.pwa.installDesc}</div>
            </div>
          </div>
          <div className="flex items-center gap-1.5 flex-shrink-0">
            <button
              onClick={handleInstallClick}
              className="px-2.5 py-1.5 rounded-lg bg-primary hover:bg-primary/90 text-primary-foreground text-[11px] font-semibold transition-colors cursor-pointer"
            >
              {dict.pwa.installBtn}
            </button>
            <button
              onClick={handleDismiss}
              aria-label={dict.pwa.dismiss}
              className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </>
  );
};
