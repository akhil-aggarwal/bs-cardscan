"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useApp } from "./AppProvider";
import { APP_VERSION } from "@/lib/version";
import { WHATS_NEW } from "@/lib/whatsnew";
import { templatesFromMe } from "@/lib/leads";
import { logError } from "@/lib/log";

const SEEN = "mm-seen-version";
export const SHOW_WHATS_NEW = "mm-show-whatsnew";
const CHECK_EVERY = 15 * 60_000;

/**
 * 1. Registers the offline helper (so the app opens without internet).
 * 2. Shows "New version available — tap to update" when a newer version is live.
 * 3. Shows "What's new" once after an update.
 */
export default function AppUpdates() {
  const { settings, saveSettings, profile } = useApp();
  const [update, setUpdate] = useState(false);
  const [news, setNews] = useState(false);
  const [applied, setApplied] = useState(false);
  const reg = useRef<ServiceWorkerRegistration | null>(null);
  const lastCheck = useRef(0);

  // offline helper + noticing a new version
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    let alive = true;
    navigator.serviceWorker.register("/sw.js").then((r) => {
      reg.current = r;
      const watch = (w: ServiceWorker | null) => w?.addEventListener("statechange", () => {
        if (w.state === "installed" && navigator.serviceWorker.controller && alive) setUpdate(true);
      });
      if (r.waiting && navigator.serviceWorker.controller) setUpdate(true);
      // save the code files this page already loaded, so the app opens offline next time
      void navigator.serviceWorker.ready.then((ready) => {
        const urls = performance.getEntriesByType("resource").map((e) => e.name)
          .filter((u) => u.startsWith(location.origin + "/_next/static/"));
        ready.active?.postMessage({ save: urls });
      });
      r.addEventListener("updatefound", () => watch(r.installing));
    }).catch((e) => logError("offline helper", e));
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    const check = async () => {
      if (!navigator.onLine || Date.now() - lastCheck.current < 60_000) return;
      lastCheck.current = Date.now();
      try {
        const r = await fetch("/api/version", { cache: "no-store" });
        const d = await r.json();
        if (d.build && process.env.NEXT_PUBLIC_BUILD_ID && d.build !== process.env.NEXT_PUBLIC_BUILD_ID) setUpdate(true);
        void reg.current?.update().catch(() => {});
      } catch { /* offline */ }
    };
    void check();
    const t = setInterval(check, CHECK_EVERY);
    const vis = () => { if (!document.hidden) void check(); };
    document.addEventListener("visibilitychange", vis);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", vis); };
  }, []);

  // "What's new" once per version (not for someone who has only just joined)
  useEffect(() => {
    const notes = WHATS_NEW[APP_VERSION];
    let seen = "";
    try { seen = localStorage.getItem(SEEN) || ""; } catch { /* ignore */ }
    const justJoined = profile && Date.now() - profile.joinedAt < 3_600_000;
    if (notes && seen !== APP_VERSION) {
      if (justJoined) { try { localStorage.setItem(SEEN, APP_VERSION); } catch { /* ignore */ } }
      else setNews(true);
    }
    const show = () => setNews(true);
    window.addEventListener(SHOW_WHATS_NEW, show);
    return () => window.removeEventListener(SHOW_WHATS_NEW, show);
  }, [profile]);

  const closeNews = () => { setNews(false); try { localStorage.setItem(SEEN, APP_VERSION); } catch { /* ignore */ } };

  function doUpdate() {
    const w = reg.current?.waiting;
    if (w) {
      navigator.serviceWorker.addEventListener("controllerchange", () => window.location.reload(), { once: true });
      w.postMessage("SKIP_WAITING");
      setTimeout(() => window.location.reload(), 3000);
    } else window.location.reload();
  }

  const canShorten = !!settings.me.name.trim() && settings.tpl !== templatesFromMe(settings.me).tpl;

  return (
    <>
      {update && (
        <div className="updbar" role="status">
          <span>✨ New version of MelaMemo available</span>
          <button className="btn" onClick={doUpdate}>Tap to update</button>
        </div>
      )}
      {news && WHATS_NEW[APP_VERSION] && (
        <div className="ov" role="dialog" aria-label="What's new">
          <div className="sheet whatsnew">
            <h2>What&apos;s new in MelaMemo</h2>
            {WHATS_NEW[APP_VERSION].map((n) => (
              <div className="wn" key={n.title}>
                <span className="wn-i" aria-hidden="true">{n.icon}</span>
                <div>
                  <b>{n.title}</b>
                  <p>{n.text}</p>
                  {n.href && <Link className="linkbtn" href={n.href} onClick={closeNews}>Show me</Link>}
                  {n.action === "short-messages" && canShorten && !applied && (
                    <button className="linkbtn" onClick={() => {
                      void saveSettings({ ...settings, ...templatesFromMe(settings.me) });
                      setApplied(true);
                    }}>Use the new short messages</button>
                  )}
                  {n.action === "short-messages" && applied && <p className="m">Done. Your buyer and vendor messages were updated.</p>}
                </div>
              </div>
            ))}
            <div className="row"><button className="btn pri" onClick={closeNews}>Got it</button></div>
          </div>
        </div>
      )}
    </>
  );
}
