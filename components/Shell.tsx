"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { useApp } from "./AppProvider";
import { useQueue } from "./QueueProvider";
import { effectiveEx, exName } from "@/lib/leads";
import PdfNudge from "./PdfNudge";

const TABS = [
  { href: "/", label: "Scan card" },
  { href: "/dashboard", label: "Dashboard" },
  { href: "/settings", label: "Settings" },
];

export default function Shell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const { leads, loading, offline, settings, owner, control, limits } = useApp();
  const tabs = owner ? [...TABS, { href: "/admin", label: "Admin" }] : TABS;
  const { readyCount } = useQueue();
  return (
    <>
      <header className="top">
        <div className="tbar">
          <Link href="/card" className="me-av" aria-label="My visiting card" title="My visiting card">
            {settings.card?.logo
              // eslint-disable-next-line @next/next/no-img-element
              ? <img src={settings.card.logo} alt="" />
              : <span>{(settings.card?.name || settings.me.name || "Me").trim().slice(0, 1).toUpperCase()}</span>}
            <i aria-hidden="true">Card</i>
          </Link>
          <h1>MelaMemo<span className="gdot" aria-hidden="true" /><small>Now: {exName(effectiveEx(settings), settings)}</small></h1>
          <div className="count"><span className="num">{loading ? "…" : leads.length}</span><small>{limits.cardLimit !== null ? `of ${limits.cardLimit} cards` : "cards"}</small></div>
        </div>
        <nav className="tabs">
          {tabs.map((t) => (
            <Link key={t.href} href={t.href} aria-current={path === t.href ? "page" : undefined}>
              {t.label}{t.href === "/" && readyCount > 0 && <span className="pill" aria-label={`${readyCount} cards to check`}>{readyCount}</span>}
            </Link>
          ))}
        </nav>
      </header>
      {!owner && control.notice && <p className="offline notice">{control.notice}</p>}
      {offline && <p className="offline">No connection — new leads are kept on this phone and will upload when the internet is back.</p>}
      <PdfNudge />
      {children}
    </>
  );
}
