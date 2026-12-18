"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  collection, deleteDoc, doc, getCountFromServer, getDocs, limit, orderBy, query, setDoc, updateDoc, where,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useApp, type Profile } from "@/components/AppProvider";
import Shell from "@/components/Shell";
import {
  asInvite, asUsage, DEFAULT_CONTROL, FIREBASE_FREE_MB, GEMINI_DAILY, quotaDay, type Control, type Invite, type Usage,
} from "@/lib/access";
import { fmtDay } from "@/lib/leads";
import { logError } from "@/lib/log";
import { APP_VERSION } from "@/lib/version";
import { deviceLines, type DeviceInfo } from "@/lib/device";

type LogEntry = { at: number; where: string; message: string; extra?: string; online?: boolean; version?: string; deviceSummary?: string };
type Stats = { cards: number; photos: number; aiCards: number; corrected: number; fields: Record<string, number>; at: number };
type Friend = {
  email: string;
  invite: Invite;
  profile: (Profile & { stats?: Stats }) | null; // null = invited but hasn't signed in yet
  cards: number;
  photos: number;
  errors7: number;
  stats: Stats | null;
};
type Fb = { id: string; uid: string; email: string; name: string; type: string; message: string; screenshot?: string; at: number; status: string; reply: string; version?: string; recentErrors?: string[]; deviceInfo?: Partial<DeviceInfo> | null };

const when = (ts: number) => (ts ? new Date(ts).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "—");
const ago = (ts: number) => {
  if (!ts) return "never";
  const m = Math.round((Date.now() - ts) / 60000);
  return m < 2 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`;
};
const pct = (a: number, b: number) => (b > 0 ? Math.min(100, Math.round((a / b) * 100)) : 0);
const mb = (kb: number) => (kb >= 1024 ? `${(kb / 1024).toFixed(kb >= 10240 ? 0 : 1)} MB` : `${Math.round(kb)} KB`);
const day = (offset: number) => quotaDay(Date.now() - offset * 864e5);

function Bar({ value, max, warn = 80 }: { value: number; max: number; warn?: number }) {
  const p = pct(value, max);
  return <span className={"meter" + (p >= 100 ? " full" : p >= warn ? " warn" : "")}><i style={{ width: `${p}%` }} /></span>;
}

export default function AdminPage() {
  const app = useApp();
  const { control, usage } = app;
  const [friends, setFriends] = useState<Friend[] | null>(null);
  const [own, setOwn] = useState({ photos: 0, avgKb: 300 });
  const [history, setHistory] = useState<{ day: string; u: Usage }[]>([]);
  const [fb, setFb] = useState<Fb[]>([]);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState("");
  const [toast, setToast] = useState("");
  const [sel, setSel] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ title: string; body: string; word?: string; run: () => Promise<void> } | null>(null);

  const say = (t: string) => { setToast(t); setTimeout(() => setToast(""), 4000); };

  const load = useCallback(async () => {
    setErr("");
    try {
      const [inv, testers, feed, use, ownPhotos, sample] = await Promise.all([
        getDocs(collection(db, "invites")),
        getDocs(collection(db, "testers")),
        getDocs(collection(db, "feedback")),
        getDocs(query(collection(db, "usage"), where("__name__", ">=", doc(db, "usage", day(13))))),
        getCountFromServer(collection(db, "photos")),
        getDocs(query(collection(db, "photos"), limit(5))),
      ]);
      // average size of your stored card photos → storage estimate
      const sizes = sample.docs.map((d) => (String(d.data().front || "").length + String(d.data().back || "").length) * 0.75 / 1024);
      setOwn({ photos: ownPhotos.data().count, avgKb: sizes.length ? sizes.reduce((a, b) => a + b, 0) / sizes.length : 300 });
      setHistory(use.docs.map((d) => ({ day: d.id, u: asUsage(d.data()) })).sort((a, b) => a.day.localeCompare(b.day)));
      setFb(feed.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Fb, "id">) })).sort((a, b) => b.at - a.at));
      const profiles = new Map(testers.docs.map((d) => [String(d.data().email || "").toLowerCase(), { ...(d.data() as Profile & { stats?: Stats }), uid: d.id }]));
      const list = await Promise.all(inv.docs.map(async (d) => {
        const email = d.id;
        const profile = profiles.get(email) || null;
        // Friends' cards are private: we only get the totals their app reports.
        const stats = (profile?.stats as Stats | undefined) || null;
        let errors7 = 0;
        if (profile) {
          errors7 = await getCountFromServer(query(collection(db, "users", profile.uid, "logs"), where("at", ">", Date.now() - 7 * 864e5)))
            .then((e) => e.data().count).catch(() => 0);
        }
        return { email, invite: asInvite(email, d.data(), control), profile, cards: stats?.cards || 0, photos: stats?.photos || 0, errors7, stats };
      }));
      setFriends(list.sort((a, b) => (b.profile?.lastSeen || 0) - (a.profile?.lastSeen || 0) || a.email.localeCompare(b.email)));
    } catch (e) {
      logError("admin: loading", e);
      setErr("Couldn't load everything. Make sure the new Firestore rules are published, then press Refresh.");
      setFriends((f) => f || []);
    }
  }, [control]);
  useEffect(() => { void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const names = useMemo(() => {
    const m: Record<string, string> = { [app.uid]: "You" };
    for (const f of friends || []) if (f.profile) m[f.profile.uid] = f.profile.name || f.email;
    return m;
  }, [friends, app.uid]);

  if (!app.owner) return <Shell><main className="wrap narrow"><p>This page is only for the app owner.</p></main></Shell>;

  // ---- numbers for the top cards ----
  const friendCards = (friends || []).reduce((a, f) => a + f.cards, 0);
  const friendPhotos = (friends || []).reduce((a, f) => a + f.photos, 0);
  const avg = own.avgKb || 300;
  const storageKb = (own.photos + friendPhotos) * avg + (app.leads.length + friendCards) * 30;
  const storageMb = storageKb / 1024;
  const ownerReserve = GEMINI_DAILY - control.friendsDailyTotal;

  async function saveControl(ch: Partial<Control>, msg = "Saved.") {
    setBusy("control");
    try { await setDoc(doc(db, "control", "main"), { ...control, ...ch }, { merge: true }); say(msg); }
    catch (e) { logError("admin: control", e); say("Couldn't save — are the new Firestore rules published?"); }
    setBusy("");
  }
  async function saveInvite(email: string, ch: Partial<Invite>, msg = "Saved.") {
    try { await setDoc(doc(db, "invites", email), ch, { merge: true }); say(msg); void load(); }
    catch (e) { logError("admin: invite", e); say("Couldn't save the change."); }
  }

  const selected = friends?.find((f) => f.email === sel) || null;

  return (
    <Shell>
      <main className="wrap admin">
        <div className="listhead">
          <div>
            <h2 style={{ margin: 0 }}>Control panel</h2>
            <p className="m">Your own cards stay exactly where they were. Friends&apos; cards and photos are private — you see only totals, usage, errors and feedback.</p>
          </div>
          <div className="acts">
            <button className="btn" onClick={() => void load()}>Refresh</button>
            <Exports friends={friends || []} fb={fb} history={history} />
          </div>
        </div>
        {err && <p className="status err">{err}</p>}

        {/* ---------- Top numbers ---------- */}
        <section className="adm-kpis">
          <div className="akpi">
            <span className="lbl">Gemini reads today</span>
            <span className="num">{usage.total} <small>/ {GEMINI_DAILY}</small></span>
            <Bar value={usage.total} max={GEMINI_DAILY} />
            <span className="m">You {usage.owner} · friends {usage.friends} of {control.friendsDailyTotal} · resets about 1:30 pm</span>
          </div>
          <div className="akpi">
            <span className="lbl">Firebase storage (estimate)</span>
            <span className="num">{Math.round(storageMb)} <small>/ {FIREBASE_FREE_MB} MB</small></span>
            <Bar value={storageMb} max={FIREBASE_FREE_MB} warn={70} />
            <span className="m">Photos: yours {own.photos} · friends {friendPhotos} · ≈{Math.round(avg)} KB each</span>
          </div>
          <div className="akpi">
            <span className="lbl">Friends</span>
            <span className="num">{(friends || []).filter((f) => f.profile).length} <small>joined of {(friends || []).length} invited</small></span>
            <span className="m">{control.friendsPaused ? "⏸ Card reading paused for all friends" : "▶ Card reading on"}</span>
          </div>
          <div className="akpi">
            <span className="lbl">Cards saved</span>
            <span className="num">{app.leads.length + friendCards}</span>
            <span className="m">Yours {app.leads.length} · friends {friendCards}</span>
          </div>
        </section>

        {/* ---------- Controls + history ---------- */}
        <section className="adm-two">
          <ControlsPanel control={control} busy={busy === "control"} ownerReserve={ownerReserve} onSave={saveControl} />
          <div className="panel">
            <h3>Gemini use, last 14 days</h3>
            <UsageChart history={history} />
            <h3 style={{ marginTop: 14 }}>Today by person</h3>
            {!Object.keys(usage.byUser).length ? <p className="m">No reads yet today.</p> : (
              <ul className="plain">
                {Object.entries(usage.byUser).sort((a, b) => b[1] - a[1]).map(([uid, n]) => (
                  <li key={uid}><span>{names[uid] || "Unknown"}</span><b>{n}</b></li>
                ))}
              </ul>
            )}
          </div>
        </section>

        {/* ---------- Friends ---------- */}
        <section>
          <div className="listhead"><h2>Friends</h2></div>
          <InviteForm control={control} onDone={(m) => { say(m); void load(); }} />
          {!friends ? <p className="m">Loading…</p> : !friends.length ? <div className="empty">No friends invited yet.</div> : (
            <div className="tablewrap">
              <table className="adm-table">
                <thead>
                  <tr><th>Friend</th><th>Status</th><th>Cards used</th><th>Card limit</th><th>Reads today</th><th>Daily cap</th><th>Photos</th><th>Last active</th><th>AI right</th><th>Errors (7 days)</th><th /></tr>
                </thead>
                <tbody>
                  {friends.map((f) => (
                    <FriendRow key={f.email} f={f} today={f.profile ? usage.byUser[f.profile.uid] || 0 : 0} avgKb={avg}
                      selected={sel === f.email}
                      onOpen={() => setSel(sel === f.email ? null : f.email)}
                      onSave={(ch, m) => void saveInvite(f.email, ch, m)}
                      onRemove={() => setConfirm({
                        title: `Remove ${f.profile?.name || f.email}?`,
                        body: "They can no longer open the app. Their cards stay saved and private. To erase them, ask them to delete their cards in the app before you remove them.",
                        run: async () => { await deleteDoc(doc(db, "invites", f.email)); say("Access removed."); void load(); },
                      })}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {selected?.profile && <FriendDetail key={selected.email} f={selected} fb={fb.filter((x) => x.uid === selected.profile!.uid)} onClose={() => setSel(null)} />}

        {/* ---------- Feedback ---------- */}
        <FeedbackInbox fb={fb} setFb={setFb} />

        {toast && <div className="toast" role="status">{toast}</div>}
        {confirm && <ConfirmBox c={confirm} onClose={() => setConfirm(null)} onError={(e) => { logError("admin: action", e); say("That didn't work — check your internet and try again."); }} />}
      </main>
    </Shell>
  );
}

/* ---------------------------------------------------------------- */

function ControlsPanel({ control, busy, ownerReserve, onSave }: { control: Control; busy: boolean; ownerReserve: number; onSave: (c: Partial<Control>, msg?: string) => Promise<void> }) {
  const [f, setF] = useState(control);
  useEffect(() => setF(control), [control]);
  const dirty = JSON.stringify(f) !== JSON.stringify(control);
  const n = (v: string) => Math.max(0, Math.round(Number(v) || 0));
  return (
    <div className="panel">
      <h3>Controls for all friends</h3>
      <div className={"bigtoggle" + (control.friendsPaused ? " off" : "")}>
        <div>
          <b>{control.friendsPaused ? "Friends' card reading is PAUSED" : "Friends' card reading is ON"}</b>
          <div className="m">{control.friendsPaused ? "Their cards wait in their queue. They can still type cards in." : "Pause it any time, e.g. on your busy exhibition day."}</div>
        </div>
        <button className={"btn " + (control.friendsPaused ? "pri" : "danger")} disabled={busy}
          onClick={() => void onSave({ friendsPaused: !control.friendsPaused }, control.friendsPaused ? "Friends can read cards again." : "Paused for all friends.")}>
          {control.friendsPaused ? "Resume" : "Pause all friends"}
        </button>
      </div>
      <div className="cgrid">
        <label className="f">Friends together, reads per day
          <input type="number" min={0} max={GEMINI_DAILY} value={f.friendsDailyTotal} onChange={(e) => setF({ ...f, friendsDailyTotal: Math.min(GEMINI_DAILY, n(e.target.value)) })} />
          <span className="m">Keeps at least {GEMINI_DAILY - f.friendsDailyTotal} of {GEMINI_DAILY} for you{ownerReserve !== GEMINI_DAILY - f.friendsDailyTotal ? " (after saving)" : ""}</span>
        </label>
        <label className="f">Card limit for new friends
          <input type="number" min={0} value={f.defaultCardLimit} onChange={(e) => setF({ ...f, defaultCardLimit: n(e.target.value) })} />
        </label>
        <label className="f">Daily cap for new friends
          <input type="number" min={0} value={f.defaultDailyCap} onChange={(e) => setF({ ...f, defaultDailyCap: n(e.target.value) })} />
        </label>
        <label className="f checkline">
          <span><input type="checkbox" checked={f.friendPhotos} onChange={(e) => setF({ ...f, friendPhotos: e.target.checked })} /> Friends may keep full card photos</span>
          <span className="m">Off = only a small thumbnail is kept (saves storage). Already saved photos stay.</span>
        </label>
      </div>
      <label className="f">Message shown at the top of every friend&apos;s app (optional)
        <input value={f.notice} maxLength={300} placeholder="e.g. Reading is paused till 2 pm for maintenance" onChange={(e) => setF({ ...f, notice: e.target.value })} />
      </label>
      <div className="acts" style={{ marginTop: 10 }}>
        <button className="btn pri" disabled={!dirty || busy} onClick={() => void onSave(f)}>{busy ? "Saving…" : "Save controls"}</button>
        {dirty && <button className="btn" onClick={() => setF(control)}>Undo</button>}
        {!dirty && JSON.stringify(control) !== JSON.stringify(DEFAULT_CONTROL) && <span className="m">Saved.</span>}
      </div>
    </div>
  );
}

function UsageChart({ history }: { history: { day: string; u: Usage }[] }) {
  const days = Array.from({ length: 14 }, (_, i) => day(13 - i));
  const by = new Map(history.map((h) => [h.day, h.u]));
  return (
    <div className="uchart" role="img" aria-label="Gemini reads per day for the last 14 days">
      {days.map((d) => {
        const u = by.get(d);
        const o = u?.owner || 0, fr = u?.friends || 0;
        return (
          <div key={d} className="ucol" title={`${d}: you ${o}, friends ${fr}`}>
            <span className="ustack">
              <i className="uf" style={{ height: `${pct(fr, GEMINI_DAILY)}%` }} />
              <i className="uo" style={{ height: `${pct(o, GEMINI_DAILY)}%` }} />
            </span>
            <span className="ulbl">{Number(d.slice(8))}</span>
          </div>
        );
      })}
      <div className="ulegend"><span><i className="uo" /> You</span><span><i className="uf" /> Friends</span><span className="m">Full height = {GEMINI_DAILY}</span></div>
    </div>
  );
}

function InviteForm({ control, onDone }: { control: Control; onDone: (m: string) => void }) {
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [cards, setCards] = useState<number | "">("");
  const [cap, setCap] = useState<number | "">("");
  const [err, setErr] = useState("");
  async function go() {
    const e = email.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) { setErr("Enter their full Gmail address."); return; }
    try {
      await setDoc(doc(db, "invites", e), {
        email: e, name: name.trim(), invitedAt: Date.now(), status: "active",
        cardLimit: cards === "" ? control.defaultCardLimit : cards, dailyCap: cap === "" ? control.defaultDailyCap : cap,
      }, { merge: true });
      setEmail(""); setName(""); setCards(""); setCap(""); setErr("");
      onDone(`Invited ${e}. Send them the app link — they sign in with this Google account.`);
    } catch (x) {
      logError("admin: invite", x);
      setErr("Couldn't save the invite — are the new Firestore rules published?");
    }
  }
  return (
    <form className="invite" onSubmit={(e) => { e.preventDefault(); void go(); }}>
      <input type="email" placeholder="friend@gmail.com" value={email} onChange={(e) => setEmail(e.target.value)} aria-label="Friend's email" />
      <input placeholder="Name (optional)" value={name} onChange={(e) => setName(e.target.value)} aria-label="Friend's name" />
      <input type="number" min={0} placeholder={`Cards: ${control.defaultCardLimit}`} value={cards} onChange={(e) => setCards(e.target.value === "" ? "" : Math.max(0, +e.target.value))} aria-label="Card limit" />
      <input type="number" min={0} placeholder={`Per day: ${control.defaultDailyCap}`} value={cap} onChange={(e) => setCap(e.target.value === "" ? "" : Math.max(0, +e.target.value))} aria-label="Daily cap" />
      <button className="btn pri">Invite friend</button>
      {err && <p className="status err">{err}</p>}
    </form>
  );
}

function FriendRow({ f, today, avgKb, selected, onOpen, onSave, onRemove }: {
  f: Friend; today: number; avgKb: number; selected: boolean;
  onOpen: () => void; onSave: (ch: Partial<Invite>, msg?: string) => void; onRemove: () => void;
}) {
  const [limitV, setLimitV] = useState(f.invite.cardLimit);
  const [capV, setCapV] = useState(f.invite.dailyCap);
  useEffect(() => { setLimitV(f.invite.cardLimit); setCapV(f.invite.dailyCap); }, [f.invite.cardLimit, f.invite.dailyCap]);
  const dirty = limitV !== f.invite.cardLimit || capV !== f.invite.dailyCap;
  const paused = f.invite.status === "paused";
  return (
    <tr className={(selected ? "selrow " : "") + (paused ? "paused" : "")}>
      <td><b>{f.profile?.name || f.invite.name || "—"}</b><div className="m">{f.email}</div>{!f.profile && <div className="m">Invited {fmtDay(f.invite.invitedAt)} · not signed in yet</div>}</td>
      <td>
        <button className={"chip " + (paused ? "off" : "on")} onClick={() => onSave({ status: paused ? "active" : "paused" }, paused ? "Resumed." : "Paused.")}>
          {paused ? "⏸ Paused" : "▶ Active"}
        </button>
      </td>
      <td>{f.cards}<Bar value={f.cards} max={f.invite.cardLimit} /></td>
      <td><input className="mini" type="number" min={0} value={limitV} onChange={(e) => setLimitV(Math.max(0, +e.target.value || 0))} aria-label="Card limit" /></td>
      <td>{today}<Bar value={today} max={f.invite.dailyCap} /></td>
      <td><input className="mini" type="number" min={0} value={capV} onChange={(e) => setCapV(Math.max(0, +e.target.value || 0))} aria-label="Daily cap" />
        {dirty && <button className="btn sm pri" onClick={() => onSave({ cardLimit: limitV, dailyCap: capV }, "Limits saved.")}>Save</button>}
      </td>
      <td>{f.photos}<div className="m">≈{mb(f.photos * avgKb)}</div></td>
      <td>{f.profile ? ago(f.profile.lastSeen) : "—"}{f.profile?.version && <div className="m">v{f.profile.version}</div>}{f.profile?.device?.summary && <div className="m">{f.profile.device.summary}</div>}</td>
      <td>{f.stats?.aiCards ? `${100 - pct(f.stats.corrected, f.stats.aiCards)}%` : "—"}</td>
      <td className={f.errors7 ? "warnc" : ""}>{f.errors7}</td>
      <td>
        <div className="rowacts">
          {f.profile && <button className="btn sm" onClick={onOpen}>{selected ? "Close" : "Open"}</button>}
          <details className="more">
            <summary className="btn sm">More ▾</summary>
            <div className="menu">
              <button onClick={onRemove}>Remove access</button>
            </div>
          </details>
        </div>
      </td>
    </tr>
  );
}

function FriendDetail({ f, fb, onClose }: { f: Friend; fb: Fb[]; onClose: () => void }) {
  const uid = f.profile!.uid;
  const st = f.stats;
  const [logs, setLogs] = useState<LogEntry[]>([]);
  useEffect(() => {
    void getDocs(query(collection(db, "users", uid, "logs"), orderBy("at", "desc"), limit(60)))
      .then((g) => setLogs(g.docs.map((d) => d.data() as LogEntry)))
      .catch((e) => logError("admin: friend errors", e));
  }, [uid]);
  return (
    <section className="detail">
      <div className="listhead">
        <h2 style={{ margin: 0 }}>{f.profile!.name || f.email}<span className="m"> · {f.profile!.company || "no company"} · joined {fmtDay(f.profile!.joinedAt)}</span></h2>
        <button className="btn" onClick={onClose}>Close</button>
      </div>
      <p className="m">Their cards and photos are private, so only totals are shown{st?.at ? ` (updated ${ago(st.at)})` : ""}.</p>
      <div className="adm-kpis small">
        <div className="akpi"><span className="lbl">Cards</span><span className="num">{f.cards} <small>/ {f.invite.cardLimit}</small></span></div>
        <div className="akpi"><span className="lbl">Full photos stored</span><span className="num">{f.photos}</span></div>
        <div className="akpi"><span className="lbl">AI read correctly</span><span className="num">{st?.aiCards ? `${100 - pct(st.corrected, st.aiCards)}%` : "—"}</span><span className="m">{st ? `${st.corrected} of ${st.aiCards} needed a fix` : ""}</span></div>
        <div className="akpi"><span className="lbl">Most corrected fields</span><span className="m">{Object.entries(st?.fields || {}).sort((x, y) => y[1] - x[1]).slice(0, 5).map(([k, v]) => `${k} (${v})`).join(", ") || "—"}</span></div>
      </div>
      <div className="panel">
        <h3>Their phone</h3>
        {f.profile?.device ? deviceLines(f.profile.device).map((l, i) => <p key={i} className={i ? "m" : ""} style={{ margin: "4px 0" }}>{l}</p>) : <p className="m">Not known yet — shows after they next open the app.</p>}
      </div>
      <div className="panel">
        <h3>App errors on their phone</h3>
        {!logs.length ? <p className="m">No errors recorded.</p> : (
          <ul className="log scroll">{logs.map((e, i) => <li key={i}><span className="m">{when(e.at)} · {e.where}{e.online === false ? " · offline" : ""} · v{e.version || "?"}{e.deviceSummary ? ` · ${e.deviceSummary}` : ""}</span><div>{e.message}</div>{e.extra && <div className="m">{e.extra}</div>}</li>)}</ul>
        )}
      </div>
      {fb.length > 0 && <p className="m">{fb.length} feedback message{fb.length > 1 ? "s" : ""} from them — see the inbox below.</p>}
    </section>
  );
}

function FeedbackInbox({ fb, setFb }: { fb: Fb[]; setFb: (f: Fb[]) => void }) {
  const [replies, setReplies] = useState<Record<string, string>>({});
  const [show, setShow] = useState<"open" | "all">("open");
  async function save(f: Fb, status: string) {
    const reply = replies[f.id] ?? f.reply;
    try {
      await updateDoc(doc(db, "feedback", f.id), { status, reply });
      setFb(fb.map((x) => (x.id === f.id ? { ...x, status, reply } : x)));
    } catch (e) { logError("admin: feedback", e); }
  }
  const list = show === "open" ? fb.filter((f) => f.status !== "fixed") : fb;
  return (
    <section>
      <div className="listhead">
        <h2>Feedback inbox {fb.some((f) => f.status === "new") && <span className="pill">{fb.filter((f) => f.status === "new").length} new</span>}</h2>
        <div className="chips small"><button aria-pressed={show === "open"} onClick={() => setShow("open")}>Open</button><button aria-pressed={show === "all"} onClick={() => setShow("all")}>All</button></div>
      </div>
      {!list.length ? <div className="empty">{fb.length ? "Nothing open." : "No feedback yet."}</div> : (
        <ul className="log">
          {list.map((f) => (
            <li key={f.id} className={"fbitem " + f.status}>
              <span className="m">{when(f.at)} · <b>{f.name || f.email}</b> · {f.type} · v{f.version || "?"}</span>
              {f.deviceInfo?.summary && <span className="m" style={{ display: "block" }}>📱 {deviceLines(f.deviceInfo).join(" · ")}</span>}
              <div className="fbmsg">{f.message}</div>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {f.screenshot && <a href={f.screenshot} target="_blank" rel="noopener noreferrer"><img src={f.screenshot} alt="Screenshot" className="shot" /></a>}
              {!!f.recentErrors?.length && <details className="m"><summary>Recent errors on their phone ({f.recentErrors.length})</summary>{f.recentErrors.map((e, i) => <div key={i}>{e}</div>)}</details>}
              <div className="fbctl">
                <input placeholder="Reply (they see it on their Feedback page)" value={replies[f.id] ?? f.reply} onChange={(e) => setReplies({ ...replies, [f.id]: e.target.value })} />
                <select aria-label="Status" value={f.status} onChange={(e) => void save(f, e.target.value)}>
                  <option value="new">New</option><option value="working">Working on it</option><option value="fixed">Fixed</option>
                </select>
                <button className="btn sm" onClick={() => void save(f, f.status)}>Save reply</button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function ConfirmBox({ c, onClose, onError }: { c: { title: string; body: string; word?: string; run: () => Promise<void> }; onClose: () => void; onError: (e: unknown) => void }) {
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <div className="ov" role="dialog" aria-modal="true" aria-labelledby="cfH">
      <div className="sheet" style={{ maxWidth: 480 }}>
        <h2 id="cfH">{c.title}</h2>
        <p>{c.body}</p>
        {c.word && <label className="f">Type {c.word} to confirm<input value={typed} onChange={(e) => setTyped(e.target.value)} /></label>}
        <div className="row">
          <button className="btn danger" disabled={busy || (!!c.word && typed !== c.word)} onClick={async () => {
            setBusy(true);
            try { await c.run(); } catch (e) { onError(e); }
            onClose();
          }}>{busy ? "Working…" : "Yes, go ahead"}</button>
          <button className="btn" disabled={busy} onClick={onClose}>Cancel</button>
        </div>
      </div>
    </div>
  );
}

function Exports({ friends, fb, history }: { friends: Friend[]; fb: Fb[]; history: { day: string; u: Usage }[] }) {
  const [busy, setBusy] = useState(false);
  const file = (name: string, text: string, type: string) => {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const a = document.createElement("a"); a.href = url; a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const stamp = new Date().toISOString().slice(0, 10);
  // Friends' cards are private: exports contain totals, limits, errors and feedback only.
  async function json() {
    setBusy(true);
    try {
      const withErrors = await Promise.all(friends.map(async (f) => {
        const errors = f.profile
          ? await getDocs(query(collection(db, "users", f.profile.uid, "logs"), orderBy("at", "desc"), limit(200))).then((g) => g.docs.map((d) => d.data())).catch(() => [])
          : [];
        const { stats, ...profile } = f.profile || ({} as Record<string, unknown>);
        return { email: f.email, invite: f.invite, profile: f.profile ? profile : null, totals: stats || null, errors7days: f.errors7, errors };
      }));
      file(`card-scanner-friends-${stamp}.json`, JSON.stringify({
        exportedAt: new Date().toISOString(), appVersion: APP_VERSION,
        friends: withErrors,
        feedback: fb.map(({ screenshot, ...x }) => ({ ...x, hasScreenshot: !!screenshot })),
        geminiUsage: history,
      }, null, 2), "application/json");
    } catch (e) { logError("admin: export", e); }
    setBusy(false);
  }
  function csv() {
    const head = ["Friend", "Email", "Status", "Joined", "Last active", "Cards", "Card limit", "Daily cap", "Full photos", "AI-read cards", "Cards corrected", "AI right %", "Errors (7 days)", "Phone", "Screen"];
    const rows = friends.map((f) => [
      f.profile?.name || f.invite.name, f.email, f.invite.status, f.profile ? fmtDay(f.profile.joinedAt) : "not joined", f.profile ? fmtDay(f.profile.lastSeen) : "",
      String(f.cards), String(f.invite.cardLimit), String(f.invite.dailyCap), String(f.photos),
      String(f.stats?.aiCards || 0), String(f.stats?.corrected || 0), f.stats?.aiCards ? String(100 - pct(f.stats.corrected, f.stats.aiCards)) : "", String(f.errors7), f.profile?.device?.summary || "", f.profile?.device?.screen || "",
    ]);
    const q = (v: string) => `"${String(v).replace(/"/g, '""')}"`;
    file(`card-scanner-friends-summary-${stamp}.csv`, "\ufeff" + [head, ...rows].map((r) => r.map(q).join(",")).join("\r\n"), "text/csv;charset=utf-8");
  }
  return (
    <>
      <button className="btn" disabled={busy || !friends.length} onClick={() => void json()}>{busy ? "Preparing…" : "Download JSON"}</button>
      <button className="btn" disabled={!friends.length} onClick={csv}>Download CSV (summary)</button>
    </>
  );
}
