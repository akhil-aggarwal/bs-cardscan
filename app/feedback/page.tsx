"use client";
import { useEffect, useState } from "react";
import { addDoc, collection, getDocs, limit, orderBy, query, where } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { col } from "@/lib/paths";
import { useApp } from "@/components/AppProvider";
import Shell from "@/components/Shell";
import VoiceNote from "@/components/VoiceNote";
import { compress } from "@/lib/queue";
import { logError } from "@/lib/log";
import { APP_VERSION } from "@/lib/version";
import { getDeviceInfo } from "@/lib/device";

type Mine = { id: string; at: number; type: string; message: string; status: string; reply: string };
const TYPES = ["Problem", "Idea", "Other"];

export default function FeedbackPage() {
  const { uid, user, profile } = useApp();
  const [type, setType] = useState("Problem");
  const [msg, setMsg] = useState("");
  const [shot, setShot] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ t: string; err?: boolean }>({ t: "" });
  const [mine, setMine] = useState<Mine[] | null>(null);

  const load = () =>
    getDocs(query(collection(db, "feedback"), where("uid", "==", uid), limit(50)))
      .then((s) => setMine(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Mine, "id">) })).sort((a, b) => b.at - a.at)))
      .catch(() => setMine([]));
  useEffect(() => { void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function send() {
    if (!msg.trim()) { setNote({ t: "Please write (or speak) a few words first.", err: true }); return; }
    setBusy(true);
    try {
      // a few recent errors help find the cause without asking the tester technical questions
      const errs = await getDocs(query(col("logs"), orderBy("at", "desc"), limit(5)))
        .then((s) => s.docs.map((d) => { const x = d.data(); return `${new Date(x.at).toLocaleString("en-IN")} · ${x.where}: ${x.message}`; }))
        .catch(() => [] as string[]);
      const deviceInfo = await getDeviceInfo().catch(() => null);
      await addDoc(collection(db, "feedback"), {
        uid, email: user.email || "", name: profile?.name || user.displayName || "",
        type, message: msg.trim(), screenshot: shot,
        at: Date.now(), status: "new", reply: "",
        device: navigator.userAgent.slice(0, 200), online: navigator.onLine, version: APP_VERSION, recentErrors: errs, deviceInfo,
      });
      setMsg(""); setShot("");
      setNote({ t: "Thank you — your feedback was sent." });
      void load();
    } catch (e) {
      logError("sending feedback", e);
      setNote({ t: "Couldn't send — check your internet and try again.", err: true });
    }
    setBusy(false);
  }

  return (
    <Shell>
      <main className="wrap narrow">
        <section>
          <h2>Feedback</h2>
          <p className="muted">Tell us what isn&apos;t working or what would make the app better. Only send it when you want to — there&apos;s no need to fill this in regularly.</p>
          <div className="chips" role="radiogroup" aria-label="Type of feedback">
            {TYPES.map((t) => <button key={t} type="button" aria-pressed={type === t} onClick={() => setType(t)}>{t}</button>)}
          </div>
          <label className="f" style={{ marginTop: 12 }} htmlFor="fb">Your message</label>
          <textarea id="fb" value={msg} onChange={(e) => setMsg(e.target.value)} placeholder={type === "Problem" ? "What happened, and what were you trying to do?" : "Your idea…"} />
          <VoiceNote onResult={(r) => setMsg((m) => (m.trim() ? `${m.trim()} ${r.text}` : r.text))} />
          <div className="row">
            {shot
              ? <>{/* eslint-disable-next-line @next/next/no-img-element */}<img src={shot} alt="Screenshot" className="shot" /><button type="button" className="btn" onClick={() => setShot("")}>Remove screenshot</button></>
              : <label className="btn">Add a screenshot (optional)<input type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void compress(f, 1100, 150_000).then(setShot).catch(() => {}); }} /></label>}
          </div>
          <div className="row"><button className="btn pri" disabled={busy} onClick={() => void send()}>{busy ? "Sending…" : "Send feedback"}</button></div>
          {note.t && <p className={"status" + (note.err ? " err" : "")} role="status">{note.t}</p>}
          <p className="m">Your name, phone model, system and browser versions and the app version are attached automatically, along with any recent app errors.</p>
        </section>

        {mine && mine.length > 0 && (
          <section>
            <h2>Your earlier feedback</h2>
            <ul className="log">
              {mine.map((f) => (
                <li key={f.id}>
                  <span className="m">{new Date(f.at).toLocaleDateString("en-IN", { day: "numeric", month: "short" })} · {f.type} · <b>{f.status === "fixed" ? "Fixed ✅" : f.status === "working" ? "Being worked on" : "Received"}</b></span>
                  <div>{f.message}</div>
                  {f.reply && <div className="reply">Reply: {f.reply}</div>}
                </li>
              ))}
            </ul>
          </section>
        )}
      </main>
    </Shell>
  );
}
