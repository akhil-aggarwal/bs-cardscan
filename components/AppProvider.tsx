"use client";
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import {
  onAuthStateChanged, signInWithEmailAndPassword, signInWithPopup, signInWithRedirect, getRedirectResult, GoogleAuthProvider, signOut, type User,
} from "firebase/auth";
import { deleteDoc, doc, getCountFromServer, getDoc, getDocs, limit, onSnapshot, orderBy, query, setDoc } from "firebase/firestore";
import AppUpdates from "./AppUpdates";
import QueueProvider from "./QueueProvider";
import { auth, db, firebaseConfigured } from "@/lib/firebase";
import { asLead, asSettings, correctedFields, DEFAULT_SETTINGS, NO_DETAILS, templatesFromMe, type Lead, type MyDetails, type Settings } from "@/lib/leads";
import MyDetailsFields from "./MyDetailsFields";
import { logError } from "@/lib/log";
import { clearDataOwner, col, docIn, setDataOwner } from "@/lib/paths";
import { asControl, asInvite, asUsage, CONSENT_TEXT, DEFAULT_CONTROL, isOwner, quotaDay, type Control, type Invite, type Usage } from "@/lib/access";
import { getDeviceInfo, type DeviceInfo } from "@/lib/device";
import { APP_VERSION } from "@/lib/version";
import { SplashLoader } from "./Loader";

type RawDoc = { id: string; data: Record<string, unknown> };

export type Profile = { uid: string; email: string; name: string; company: string; joinedAt: number; consentAt: number; lastSeen: number; version: string; device?: Partial<DeviceInfo> };
export type Limits = {
  cardLimit: number | null; // null = no limit (you)
  dailyCap: number | null;
  usedToday: number;
  paused: boolean;
  friendsLeft: number | null;
};

type Ctx = {
  user: User;
  uid: string;
  owner: boolean;
  control: Control;
  invite: Invite | null;
  profile: Profile | null;
  usage: Usage;
  limits: Limits;
  /** Full card photos are kept only if your setting allows it (and, for friends, the admin allows it). */
  canKeepPhotos: boolean;
  leads: Lead[];
  loading: boolean;
  offline: boolean;
  settings: Settings;
  saveLead: (id: string, data: Omit<Lead, "id"> & { ai?: Record<string, string> | null }) => Promise<void>;
  patchLead: (id: string, changes: Partial<Omit<Lead, "id">>) => Promise<void>;
  deleteLead: (id: string) => Promise<void>;
  /** Card photos are kept in their own small collection so the dashboard list stays fast. */
  savePhotos: (id: string, front: string, back: string, onlyIfNone?: boolean) => Promise<void>;
  loadPhotos: (id: string) => Promise<{ front: string; back: string } | null>;
  deletePhotos: (id: string) => Promise<void>;
  countPhotos: () => Promise<number>;
  deleteAllPhotos: () => Promise<number>;
  saveSettings: (s: Settings) => Promise<void>;
  logout: () => void;
};
const AppCtx = createContext<Ctx | null>(null);
export const useApp = () => {
  const c = useContext(AppCtx);
  if (!c) throw new Error("useApp outside provider");
  return c;
};

export function newLeadId() {
  return "L" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

export default function AppProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [raw, setRaw] = useState<RawDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [offline, setOffline] = useState(false);
  const pathname = usePathname();
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  // access is remembered per account, so switching accounts never briefly reuses the last person's answer
  const [accessFor, setAccessFor] = useState<{ uid: string; state: "checking" | "ok" | "denied" | "error" }>({ uid: "", state: "checking" });
  const access = user && accessFor.uid === user.uid ? accessFor.state : "checking";
  const [control, setControl] = useState<Control>(DEFAULT_CONTROL);
  const [inviteRaw, setInviteRaw] = useState<Record<string, unknown> | null>(null);
  const [profile, setProfile] = useState<Profile | null | undefined>(undefined);
  const [day, setDay] = useState(quotaDay());
  const [usageRaw, setUsageRaw] = useState<Record<string, unknown> | undefined>(undefined);
  const seen = useRef(false);

  useEffect(() => (firebaseConfigured ? onAuthStateChanged(auth, setUser) : setUser(null)), []);

  // Catch any unexpected crash and keep it in the error log.
  useEffect(() => {
    const onErr = (e: ErrorEvent) => logError("app crash", e.error || e.message, { file: e.filename, line: e.lineno });
    const onRej = (e: PromiseRejectionEvent) => logError("unhandled", e.reason);
    window.addEventListener("error", onErr);
    window.addEventListener("unhandledrejection", onRej);
    return () => {
      window.removeEventListener("error", onErr);
      window.removeEventListener("unhandledrejection", onRej);
    };
  }, []);

  const owner = isOwner(user?.email);
  const uid = user?.uid || "";
  const email = (user?.email || "").toLowerCase();

  // 1. Who is this? You use the original collections; an invited friend gets their own space.
  useEffect(() => {
    clearDataOwner();
    seen.current = false;
    setProfile(undefined);
    if (!user) return;
    const setAccess = (state: "checking" | "ok" | "denied" | "error") => setAccessFor({ uid: user.uid, state });
    if (isOwner(user.email)) { setDataOwner(null); setAccess("ok"); return; }
    setAccess("checking");
    const em = (user.email || "").toLowerCase();
    if (!em) { setAccess("denied"); return; }
    // Live: if you remove or change a friend in Admin, their app follows straight away.
    return onSnapshot(doc(db, "invites", em), (d) => {
      if (d.exists()) { setInviteRaw(d.data()); setDataOwner(user.uid); setAccess("ok"); }
      else { setInviteRaw(null); clearDataOwner(); setAccess("denied"); }
    }, (e) => { console.error(e); setAccess((e as { code?: string })?.code === "permission-denied" ? "denied" : "error"); });
  }, [user]);

  // 2. Your controls and today's Gemini use (everyone reads these).
  useEffect(() => {
    if (!user || access !== "ok") return;
    const t = setInterval(() => setDay(quotaDay()), 60_000);
    const a = onSnapshot(doc(db, "control", "main"), (d) => setControl(asControl(d.data())), () => {});
    return () => { clearInterval(t); a(); };
  }, [user, access]);
  useEffect(() => {
    if (!user || access !== "ok") return;
    return onSnapshot(doc(db, "usage", day), (d) => setUsageRaw(d.data()), () => {});
  }, [user, access, day]);

  // 3. A friend's profile (name and consent).
  useEffect(() => {
    if (!user || access !== "ok" || owner) return;
    return onSnapshot(doc(db, "testers", user.uid), (d) => setProfile(d.exists() ? (d.data() as Profile) : null),
      (e) => { logError("loading profile", e); setProfile(null); });
  }, [user, access, owner]);
  useEffect(() => {
    if (!user || owner || !profile?.consentAt || seen.current) return;
    seen.current = true;
    void getDeviceInfo().catch(() => null).then((device) =>
      setDoc(doc(db, "testers", user.uid), { lastSeen: Date.now(), version: APP_VERSION, ...(device ? { device } : {}) }, { merge: true }).catch(() => {}));
  }, [user, owner, profile]);

  useEffect(() => {
    if (!user || access !== "ok") return;
    setLoading(true);
    let gaveUp = false;
    const timer = setTimeout(() => { gaveUp = true; setOffline(true); setLoading(false); }, 10000);
    const unsubLeads = onSnapshot(
      query(col("leads"), orderBy("createdAt", "desc")),
      { includeMetadataChanges: true },
      (snap) => {
        // A fresh install has an empty phone cache: don't show "0 cards" until the server has answered.
        if (snap.metadata.fromCache && snap.empty && !gaveUp) return;
        setRaw(snap.docs.map((d) => ({ id: d.id, data: d.data() })));
        setLoading(false);
        if (!snap.metadata.fromCache) {
          clearTimeout(timer);
          setOffline(false);
        }
      },
      (err) => {
        logError("loading leads", err);
        clearTimeout(timer);
        setLoading(false);
        setOffline(true);
      },
    );
    let setupDone = false;
    const isMe = isOwner(user.email);
    const unsubSet = onSnapshot(docIn("settings", "main"), { includeMetadataChanges: true }, (s) => {
      const d = s.data();
      setSettings(asSettings(d));
      // (Your account only) first run of version 2: create "Indusfood 2026" and file earlier cards under it.
      if (isMe && !s.metadata.fromCache && !setupDone && !Array.isArray(d?.exhibitions)) {
        setupDone = true;
        const ex = { id: "indusfood-2026", name: "Indusfood 2026", city: "", start: "", end: "" };
        setDoc(docIn("settings", "main"), { exhibitions: [ex], currentEx: ex.id, legacyEx: ex.id, autoSwitch: true }, { merge: true })
          .catch((e) => logError("first-time setup", e));
      }
    }, (e) => logError("loading settings", e));
    return () => {
      clearTimeout(timer);
      unsubLeads();
      unsubSet();
    };
  }, [user, access]);

  const leads = useMemo(() => raw.map((r) => asLead(r.id, r.data, settings.legacyEx)), [raw, settings.legacyEx]);

  // Friends only: report TOTALS to the admin (how many cards and photos, how often the AI was right).
  // No names, numbers or other card details ever leave the friend's own space.
  const lastStats = useRef("");
  useEffect(() => {
    if (!user || owner || access !== "ok" || loading || !profile?.consentAt) return;
    const t = setTimeout(async () => {
      let aiCards = 0, corrected = 0;
      const fields: Record<string, number> = {};
      for (const r of raw) {
        const ai = r.data.ai as Record<string, unknown> | null | undefined;
        if (!ai) continue;
        aiCards++;
        const cf = correctedFields(r.data, ai);
        if (cf.length) corrected++;
        for (const k of cf) fields[k] = (fields[k] || 0) + 1;
      }
      const photos = await getCountFromServer(col("photos")).then((c) => c.data().count).catch(() => -1);
      const stats = { cards: raw.length, photos: Math.max(0, photos), aiCards, corrected, fields };
      const key = JSON.stringify(stats);
      if (key === lastStats.current || photos < 0) return;
      lastStats.current = key;
      setDoc(doc(db, "testers", user.uid), { stats: { ...stats, at: Date.now() } }, { merge: true }).catch(() => {});
    }, 4000);
    return () => clearTimeout(t);
  }, [user, owner, access, loading, profile?.consentAt, raw]);

  const invite = useMemo(() => (owner || !inviteRaw ? null : asInvite(email, inviteRaw, control)), [owner, inviteRaw, email, control]);
  const usage = useMemo(() => asUsage(usageRaw), [usageRaw]);
  const limits = useMemo<Limits>(() => ({
    cardLimit: owner ? null : invite?.cardLimit ?? control.defaultCardLimit,
    dailyCap: owner ? null : invite?.dailyCap ?? control.defaultDailyCap,
    usedToday: usage.byUser[uid] || 0,
    paused: !owner && (control.friendsPaused || invite?.status === "paused"),
    friendsLeft: owner ? null : Math.max(0, control.friendsDailyTotal - usage.friends),
  }), [owner, invite, control, usage, uid]);

  const value = useMemo<Ctx | null>(() => {
    if (!user || access !== "ok") return null;
    return {
      user, uid, owner, control, invite, profile: profile || null, usage, limits,
      canKeepPhotos: settings.keepPhotos && (owner || control.friendPhotos),
      leads, loading, offline, settings,
      // Writes resolve once queued locally; Firestore syncs them when the network is back.
      saveLead: async (id, data) => {
        setDoc(docIn("leads", id), data).catch((e) => logError("saving lead", e, { id }));
      },
      patchLead: async (id, changes) => {
        setDoc(docIn("leads", id), { ...changes, updatedAt: Date.now() }, { merge: true }).catch((e) => logError("updating lead", e, { id }));
      },
      deleteLead: async (id) => {
        deleteDoc(docIn("leads", id)).catch((e) => logError("deleting lead", e, { id }));
        deleteDoc(docIn("photos", id)).catch(() => {});
      },
      savePhotos: async (id, front, back, onlyIfNone) => {
        if (!front && !back) return;
        try {
          if (onlyIfNone && (await getDoc(docIn("photos", id))).exists()) return;
        } catch { /* offline: just write */ }
        setDoc(docIn("photos", id), { front: front || "", back: back || "", at: Date.now() })
          .catch((e) => logError("saving card photos", e, { id, kb: Math.round((front.length + back.length) / 1024) }));
      },
      loadPhotos: async (id) => {
        try {
          const d = (await getDoc(docIn("photos", id))).data();
          const ok = (v: unknown) => (typeof v === "string" && v.startsWith("data:image/jpeg;base64,") ? v : "");
          return d ? { front: ok(d.front), back: ok(d.back) } : null;
        } catch (e) {
          logError("loading card photos", e, { id });
          return null;
        }
      },
      deletePhotos: async (id) => {
        await deleteDoc(docIn("photos", id)).catch((e) => logError("deleting card photo", e, { id }));
      },
      countPhotos: async () => (await getCountFromServer(col("photos"))).data().count,
      deleteAllPhotos: async () => {
        let n = 0;
        // in batches, so a big clean-up doesn't time out
        for (;;) {
          const snap = await getDocs(query(col("photos"), limit(200)));
          if (snap.empty) break;
          await Promise.all(snap.docs.map((d) => deleteDoc(d.ref)));
          n += snap.size;
        }
        return n;
      },
      saveSettings: async (s) => {
        setSettings(s);
        setDoc(docIn("settings", "main"), s).catch((e) => logError("saving settings", e));
      },
      logout: () => void signOut(auth),
    };
  }, [user, uid, owner, access, control, invite, profile, usage, limits, leads, loading, offline, settings]);

  // Public pages (privacy policy) open without signing in.
  if (pathname?.startsWith("/privacy")) return <>{children}</>;
  if (!firebaseConfigured) {
    return (
      <div className="center">
        <div className="card">
          <h1>Almost there</h1>
          <p>Firebase settings are missing. Add the <code>NEXT_PUBLIC_FIREBASE_…</code> values from <code>.env.example</code> to your hosting settings (or <code>.env.local</code>) and redeploy.</p>
        </div>
      </div>
    );
  }
  if (user === undefined) return <SplashLoader />;
  if (!user) return <Login />;
  if (access === "checking") return <SplashLoader text="Checking your access…" />;
  if (access !== "ok" || !value) return <NotInvited email={email} error={access === "error"} />;
  if (!owner && profile === undefined) return <SplashLoader />;
  if (!owner && !profile?.consentAt) return <Welcome uid={uid} email={email} defaultName={user.displayName || ""} keepPhotos={control.friendPhotos} />;
  return <AppCtx.Provider value={value}><QueueProvider>{children}<AppUpdates /></QueueProvider></AppCtx.Provider>;
}

function Login() {
  const [email, setEmail] = useState("");
  const [pw, setPw] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const fail = (e: unknown) => {
    logError("sign in", e);
    const code = (e as { code?: string })?.code || "";
    setErr(
      code.includes("invalid-credential") || code.includes("wrong-password") || code.includes("user-not-found")
        ? "Email or password is wrong."
        : code.includes("popup-closed") || code.includes("cancelled-popup")
          ? "Google sign-in was closed. Try again."
          : code.includes("popup-blocked") || code.includes("operation-not-supported") || code.includes("web-storage") || code.includes("disallowed")
            ? "Google sign-in can't open here. Open melamemo.vercel.app in Safari (iPhone) or Chrome (Android)."
          : "Could not sign in. Check your internet and try again.",
    );
    setBusy(false);
  };
  // Where we are: iPhone/iPad, opened from the home screen, and whether sign-in pages are served from this domain.
  const env = useMemo(() => {
    if (typeof window === "undefined") return { ios: false, standalone: false, sameDomain: false, inApp: "" };
    const nav = navigator as Navigator & { standalone?: boolean };
    const ios = /iPad|iPhone|iPod/.test(nav.userAgent) || (nav.platform === "MacIntel" && nav.maxTouchPoints > 1);
    const standalone = window.matchMedia?.("(display-mode: standalone)").matches || nav.standalone === true;
    const sameDomain = process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN === window.location.host;
    // Apps that open links in their own built-in browser, where Google blocks sign-in.
    const ua = nav.userAgent;
    const inApp = /WhatsApp/i.test(ua) ? "WhatsApp" : /Instagram/i.test(ua) ? "Instagram" : /FBAN|FBAV|FB_IAB/.test(ua) ? "Facebook"
      : /LinkedInApp/i.test(ua) ? "LinkedIn" : /Snapchat/i.test(ua) ? "Snapchat" : /GSA\//.test(ua) ? "the Google app"
        : /; wv\)/.test(ua) ? "this app" : "";
    return { ios, standalone, sameDomain, inApp };
  }, []);
  const useRedirect = env.sameDomain && (env.ios || env.standalone);
  // Finish a redirect sign-in (and show its error, if any) when we come back to the app.
  useEffect(() => { if (env.sameDomain) getRedirectResult(auth).catch(fail); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const google = () => {
    setBusy(true);
    setErr("");
    const provider = new GoogleAuthProvider();
    (useRedirect ? signInWithRedirect(auth, provider) : signInWithPopup(auth, provider)).catch(fail);
  };
  return (
    <div className="center">
      <form
        className="card"
        onSubmit={(e) => {
          e.preventDefault();
          setBusy(true);
          setErr("");
          signInWithEmailAndPassword(auth, email.trim(), pw).catch(fail);
        }}
      >
        <div className="brandmark">MelaMemo</div>
        <h1>Sign in</h1>
        <p className="muted">Your cards are private to your account. <a href="/privacy">Privacy policy</a></p>
        {env.inApp ? <OpenInBrowser where={env.inApp} ios={env.ios} /> : (
          <button type="button" className="btn" disabled={busy} onClick={google}>
            Continue with Google
          </button>
        )}
        {!env.inApp && env.ios && env.standalone && !env.sameDomain && (
          <p className="status">Google sign-in doesn&apos;t work from the Home Screen icon yet. Open melamemo.vercel.app in Safari and sign in there.</p>
        )}
        <p className="or">or</p>
        <label className="f">Email<input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></label>
        <label className="f">Password<input type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} required /></label>
        <button className="btn pri" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
        {err && <p className="status err">{err}</p>}
      </form>
    </div>
  );
}

/** Shown inside WhatsApp/Instagram etc., where Google refuses to sign in. */
function OpenInBrowser({ where, ios }: { where: string; ios: boolean }) {
  const [copied, setCopied] = useState(false);
  const url = typeof window !== "undefined" ? window.location.origin + "/" : "https://melamemo.vercel.app/";
  const host = url.replace(/^https?:\/\//, "").replace(/\/$/, "");
  const open = ios ? `x-safari-${url}` : `intent://${host}/#Intent;scheme=https;package=com.android.chrome;end`;
  const copy = async () => {
    try { await navigator.clipboard.writeText(url); setCopied(true); } catch { setCopied(false); }
  };
  return (
    <div className="inapp">
      <p><b>You&apos;re inside {where}.</b> Google sign-in doesn&apos;t work in {where}&apos;s built-in browser.</p>
      <a className="btn pri" href={open}>{ios ? "Open in Safari" : "Open in Chrome"}</a>
      <button type="button" className="btn" onClick={copy}>{copied ? "Link copied ✓" : "Copy link"}</button>
      <p className="m">{ios
        ? "If nothing happens: tap ⋯ or the Share icon, then Open in Safari. Or copy the link and paste it in Safari."
        : "If nothing happens: tap ⋮, then Open in Chrome. Or copy the link and paste it in Chrome."}</p>
    </div>
  );
}

function NotInvited({ email, error }: { email: string; error: boolean }) {
  return (
    <div className="center">
      <div className="card">
        <div className="brandmark">MelaMemo</div>
        <h1>{error ? "Couldn't check your access" : "Not invited yet"}</h1>
        {error
          ? <p className="muted">Check your internet and open the app again.</p>
          : <p className="muted">This app is in a private test. Ask Akhil to invite <b>{email || "your email"}</b>, then open the app again.</p>}
        <button className="btn" onClick={() => void signOut(auth)}>Sign in with another account</button>
      </div>
    </div>
  );
}

/** A friend's first visit: their name, company and agreement to the test terms. */
function Welcome({ uid, email, defaultName, keepPhotos }: { uid: string; email: string; defaultName: string; keepPhotos: boolean }) {
  const [me, setMe] = useState<MyDetails>({ ...NO_DETAILS, name: defaultName });
  const [ok, setOk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function start() {
    if (!me.name.trim()) { setErr("Please enter your name."); return; }
    setBusy(true); setErr("");
    try {
      const clean: MyDetails = { name: me.name.trim(), company: me.company.trim(), designation: me.designation.trim(), phone: me.phone.trim(), offer: me.offer.trim() };
      const n = clean.name, c = clean.company, now = Date.now();
      await setDoc(doc(db, "users", uid, "settings", "main"), {
        ...DEFAULT_SETTINGS, ...templatesFromMe(clean), me: clean, keepPhotos,
      });
      await setDoc(doc(db, "testers", uid), { uid, email, name: n, company: c, joinedAt: now, consentAt: now, lastSeen: now, version: APP_VERSION }, { merge: true });
    } catch (e) {
      logError("welcome", e);
      setErr("Couldn't save. Check your internet and try again.");
      setBusy(false);
    }
  }
  return (
    <div className="center">
      <form className="card" onSubmit={(e) => { e.preventDefault(); void start(); }}>
        <div className="brandmark">MelaMemo</div>
        <h1>Welcome</h1>
        <p className="muted small">A few details to write your WhatsApp messages to buyers and vendors. You can change them later in Settings.</p>
        <MyDetailsFields me={me} onChange={setMe} />
        <div className="consent">
          <p>{CONSENT_TEXT} <a href="/privacy" target="_blank" rel="noopener">Read the full privacy policy</a>.</p>
          <label><input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} /> I understand and agree</label>
        </div>
        <button className="btn pri" disabled={!ok || busy}>{busy ? "Starting…" : "Start scanning"}</button>
        {err && <p className="status err">{err}</p>}
        <button type="button" className="linkbtn" onClick={() => void signOut(auth)}>Use another account</button>
      </form>
    </div>
  );
}
