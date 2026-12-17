import { test, describe } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import path from "path";
import { shouldCacheRequest, getMobileNavPolicy } from "../src/lib/pwa";

describe("PWA manifest, caching boundaries, and mobile role policy", () => {
  describe("public/manifest.json and icons", () => {
    test("manifest.json has valid standalone PWA metadata and all icons exist on disk", () => {
      const publicDir = path.resolve(process.cwd(), "public");
      const manifestPath = path.join(publicDir, "manifest.json");
      assert.equal(fs.existsSync(manifestPath), true);

      const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
      assert.equal(manifest.display, "standalone");
      assert.equal(manifest.start_url, "/");
      assert.ok(manifest.theme_color);
      assert.ok(manifest.background_color);
      assert.ok(Array.isArray(manifest.icons) && manifest.icons.length >= 3);

      const sizes = manifest.icons.map((i: any) => i.sizes);
      assert.equal(sizes.includes("192x192"), true);
      assert.equal(sizes.includes("512x512"), true);
      assert.equal(
        manifest.icons.some((i: any) => i.purpose === "maskable"),
        true
      );

      for (const icon of manifest.icons) {
        const rel = String(icon.src).replace(/^\//, "");
        assert.equal(fs.existsSync(path.join(publicDir, rel)), true, `Missing icon: ${icon.src}`);
      }

      assert.equal(fs.existsSync(path.join(publicDir, "icons", "apple-touch-icon.png")), true);
    });
  });

  describe("shouldCacheRequest (Service Worker caching boundaries)", () => {
    test("allows GET requests for static public assets and Next.js static chunks", () => {
      assert.equal(shouldCacheRequest("/manifest.json", "GET"), true);
      assert.equal(shouldCacheRequest("/icons/icon-192.png", "GET"), true);
      assert.equal(shouldCacheRequest("/_next/static/chunks/main-123.js", "GET"), true);
      assert.equal(shouldCacheRequest("/favicon.ico", "GET"), true);
    });

    test("never caches /api/** or /uploads/** or /api/uploads/[filename]", () => {
      assert.equal(shouldCacheRequest("/api/tasks", "GET"), false);
      assert.equal(shouldCacheRequest("/api/auth/me", "GET"), false);
      assert.equal(shouldCacheRequest("/api/settings/smtp", "GET"), false);
      assert.equal(shouldCacheRequest("/api/uploads/video.mp4", "GET"), false);
      assert.equal(shouldCacheRequest("/uploads/video.mp4", "GET"), false);
    });

    test("never caches Range (206), ?download=1, or non-GET (HEAD/POST/PATCH/DELETE)", () => {
      assert.equal(shouldCacheRequest("/icons/icon-192.png", "GET", true, false), false);
      assert.equal(shouldCacheRequest("/icons/icon-192.png", "GET", false, true), false);
      assert.equal(shouldCacheRequest("/api/uploads/large.zip", "HEAD", false, false), false);
      assert.equal(shouldCacheRequest("/api/uploads/large.zip?download=1", "GET", false, true), false);
      assert.equal(shouldCacheRequest("/manifest.json", "HEAD"), false);
      assert.equal(shouldCacheRequest("/manifest.json", "POST"), false);
    });

    test("never caches authenticated page routes", () => {
      assert.equal(shouldCacheRequest("/portal", "GET"), false);
      assert.equal(shouldCacheRequest("/projects/all", "GET"), false);
      assert.equal(shouldCacheRequest("/boards", "GET"), false);
      assert.equal(shouldCacheRequest("/issues", "GET"), false);
      assert.equal(shouldCacheRequest("/browse/SUP-1", "GET"), false);
      assert.equal(shouldCacheRequest("/users", "GET"), false);
      assert.equal(shouldCacheRequest("/settings", "GET"), false);
    });
  });

  describe("getMobileNavPolicy", () => {
    test("restricts CLIENT strictly to /portal without boards, all projects, users, or settings", () => {
      const policy = getMobileNavPolicy("CLIENT");
      assert.equal(policy.isClient, true);
      assert.equal(policy.canAccessBoards, false);
      assert.equal(policy.canAccessAllProjects, false);
      assert.equal(policy.canAccessUsers, false);
      assert.equal(policy.canAccessSettings, false);
      assert.equal(policy.canAccessReports, false);
      assert.equal(policy.defaultHref, "/portal");
    });

    test("grants ENGINEER boards and projects access without admin routes", () => {
      const policy = getMobileNavPolicy("ENGINEER");
      assert.equal(policy.isClient, false);
      assert.equal(policy.canAccessBoards, true);
      assert.equal(policy.canAccessAllProjects, true);
      assert.equal(policy.canAccessUsers, false);
      assert.equal(policy.canAccessSettings, false);
      assert.equal(policy.canAccessReports, false);
    });

    test("grants ADMIN full mobile navigation access", () => {
      const policy = getMobileNavPolicy("ADMIN");
      assert.equal(policy.isClient, false);
      assert.equal(policy.canAccessBoards, true);
      assert.equal(policy.canAccessAllProjects, true);
      assert.equal(policy.canAccessUsers, true);
      assert.equal(policy.canAccessSettings, true);
      assert.equal(policy.canAccessReports, true);
    });

    test("defaults unknown or null roles to strictest CLIENT-like policy", () => {
      for (const role of [null, undefined, "", "UNKNOWN"]) {
        const policy = getMobileNavPolicy(role);
        assert.equal(policy.isClient, true);
        assert.equal(policy.canAccessUsers, false);
        assert.equal(policy.canAccessSettings, false);
      }
    });
  });
});
