export const PWA_STATIC_ALLOWLIST_REGEX =
  /^\/(icons\/|manifest\.json$|favicon\.ico$|icon\.png$|logo\.png$|_next\/static\/)/;

/**
 * Determines whether a request is safe to cache in the Service Worker.
 * Strictly allows only GET requests for static public assets/icons and Next.js immutable static chunks.
 * Never caches /api/**, /uploads/**, Range requests (206), ?download=1, HEAD, or authenticated pages.
 */
export function shouldCacheRequest(
  urlPath: string,
  method: string,
  hasRangeHeader = false,
  hasDownloadParam = false
): boolean {
  if (!method || method.toUpperCase() !== "GET") {
    return false;
  }

  if (hasRangeHeader || hasDownloadParam) {
    return false;
  }

  const queryIndex = urlPath.indexOf("?");
  const pathname = queryIndex >= 0 ? urlPath.slice(0, queryIndex) : urlPath;

  if (
    pathname.startsWith("/api/") ||
    pathname === "/api" ||
    pathname.startsWith("/uploads/") ||
    pathname === "/uploads"
  ) {
    return false;
  }

  return PWA_STATIC_ALLOWLIST_REGEX.test(pathname);
}

export type MobileNavRole = "ADMIN" | "ENGINEER" | "CLIENT" | string;

export interface MobileNavPolicy {
  isClient: boolean;
  canAccessBoards: boolean;
  canAccessAllProjects: boolean;
  canAccessUsers: boolean;
  canAccessSettings: boolean;
  canAccessReports: boolean;
  defaultHref: string;
}

/**
 * Returns role-based mobile navigation capabilities.
 * Unknown/missing roles default to the strictest CLIENT-equivalent policy.
 */
export function getMobileNavPolicy(role?: string | null): MobileNavPolicy {
  if (role === "ADMIN") {
    return {
      isClient: false,
      canAccessBoards: true,
      canAccessAllProjects: true,
      canAccessUsers: true,
      canAccessSettings: true,
      canAccessReports: true,
      defaultHref: "/issues",
    };
  }

  if (role === "ENGINEER") {
    return {
      isClient: false,
      canAccessBoards: true,
      canAccessAllProjects: true,
      canAccessUsers: false,
      canAccessSettings: false,
      canAccessReports: false,
      defaultHref: "/issues",
    };
  }

  return {
    isClient: true,
    canAccessBoards: false,
    canAccessAllProjects: false,
    canAccessUsers: false,
    canAccessSettings: false,
    canAccessReports: false,
    defaultHref: "/portal",
  };
}
