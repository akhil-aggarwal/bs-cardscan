"use client";
import { useEffect, useRef, useState } from "react";
import { upload } from "@vercel/blob/client";
import { auth } from "@/lib/firebase";
import { useApp } from "@/components/AppProvider";
import Link from "next/link";
import { SHOW_WHATS_NEW } from "@/components/AppUpdates";
import { APP_VERSION } from "@/lib/version";
import Shell from "@/components/Shell";
import MyDetailsFields from "@/components/MyDetailsFields";
import ErrorLog from "@/components/ErrorLog";
import PhotoSettings from "@/components/PhotoSettings";
import { logError } from "@/lib/log";
import {
  DEFAULT_TEMPLATE, DEFAULT_VENDOR_TEMPLATE, effectiveEx, fmtDate, fmtSize, newExId, today, waLink,
  type Attachment, type Exhibition,
  templatesFromMe,
} from "@/lib/leads";

const ACCEPT = "application/pdf,image/jpeg,image/png,image/webp";
const MAX = 25 * 1024 * 1024; // 25 MB
const MAX_FILES = 1; // one attachment per account

export default function SettingsPage() {
  const { settings, saveSettings, user, logout, leads, owner, uid, control, limits } = useApp();
  const [me, setMe] = useState(settings.me);
  const [meNote, setMeNote] = useState("");
  useEffect(() => setMe(settings.me), [settings.me]);
  const [tpl, setTpl] = useState(settings.tpl);
  const [vtpl, setVtpl] = useState(settings.vendorTpl);
  const [cc, setCc] = useState(settings.cc);
  const [exForm, setExForm] = useState<Exhibition | null>(null);
  const [exErr, setExErr] = useState("");
  const [saved, setSaved] = useState(false);
  const [up, setUp] = useState<{ name: string; pct: number } | null>(null);
  const [upErr, setUpErr] = useState("");
  const [confirmDel, setConfirmDel] = useState<Attachment | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  useEffect(() => { setTpl(settings.tpl); setVtpl(settings.vendorTpl); setCc(settings.cc); }, [settings.tpl, settings.vendorTpl, settings.cc]);

  /* ---------- exhibitions ---------- */
  const exCount = (id: string) => leads.filter((l) => l.visits.some((v) => v.ex === id)).length;
  const eff = effectiveEx(settings);
  const autoPicked = settings.autoSwitch && eff && eff !== settings.currentEx;
  function saveEx() {
    if (!exForm) return;
    const name = exForm.name.trim();
    if (!name) return setExErr("Give the exhibition a name, e.g. Agro Food Expo 2027.");
    if (exForm.start && exForm.end && exForm.end < exForm.start) return setExErr("The end date is before the start date.");
    const isNew = !exForm.id || !settings.exhibitions.some((x) => x.id === exForm.id);
    const ex = { ...exForm, id: exForm.id || newExId(name), name, city: exForm.city.trim() };
    const exhibitions = isNew ? [...settings.exhibitions, ex] : settings.exhibitions.map((x) => (x.id === ex.id ? ex : x));
    // A brand-new exhibition becomes the current one, so new cards go to it.
    void saveSettings({ ...settings, exhibitions, currentEx: isNew ? ex.id : settings.currentEx });
    setExForm(null);
    setExErr("");
  }
  function removeEx(x: Exhibition) {
    if (exCount(x.id)) return;
    void saveSettings({ ...settings, exhibitions: settings.exhibitions.filter((e) => e.id !== x.id), currentEx: settings.currentEx === x.id ? "" : settings.currentEx });
  }
  const hardcoded = /indusfood/i.test(tpl) && !tpl.includes("{exhibition}");

  const atts = settings.attachments;
  const saveAtts = (attachments: Attachment[]) => saveSettings({ ...settings, attachments });
  const sample = { name: "Ravi", company: "Ravi Foods", phones: "9876543210", whatsapp: "", visits: [{ ex: eff, at: Date.now() }] };
  const preview = waLink({ ...sample, kind: "Buyer" }, { ...settings, tpl, cc }, settings.catalogueMode === "file");
  const vpreview = waLink({ ...sample, kind: "Vendor" }, { ...settings, vendorTpl: vtpl, cc });

  async function onPick(f: File | undefined) {
    if (fileRef.current) fileRef.current.value = "";
    if (!f) return;
    setUpErr("");
    if (!ACCEPT.split(",").includes(f.type)) return setUpErr("Please choose a PDF or an image (JPG, PNG, WebP).");
    if (atts.length >= MAX_FILES) return setUpErr("Only one attachment is allowed. Delete the current one to add a new file.");
    if (f.size > MAX) return setUpErr("That file is over 25 MB. Compress the PDF (e.g. ilovepdf.com) and try again.");
    setUp({ name: f.name, pct: 0 });
    try {
      const token = await auth.currentUser?.getIdToken();
      const safe = f.name.replace(/[^\w.\-]+/g, "-").replace(/-+/g, "-");
      const blob = await upload(owner ? `attachments/${safe}` : `attachments/${uid}/${safe}`, f, {
        access: "public",
        handleUploadUrl: "/api/upload",
        clientPayload: token || "",
        multipart: f.size > 8 * 1024 * 1024,
        onUploadProgress: (e) => setUp({ name: f.name, pct: Math.round(e.percentage) }),
      });
      const base = f.name.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ").trim();
      await saveAtts([...atts, { url: blob.url, name: base || "Catalogue", fileName: f.name, size: f.size, type: f.type, inMessage: true }]);
    } catch (e) {
      logError("uploading attachment", e, { type: f.type, size: f.size });
      const m = (e as Error).message || "";
      setUpErr(m.includes("not connected") || m.includes("BLOB") ? (owner ? "File storage isn't connected yet — see step 1 in the setup notes (Vercel → Storage → Blob)." : "Uploading isn't available right now. Please try again later.") : "Upload failed: " + (m || "check your internet and try again."));
    } finally {
      setUp(null);
    }
  }

  async function remove(a: Attachment) {
    setConfirmDel(null);
    await saveAtts(atts.filter((x) => x.url !== a.url));
    const token = await auth.currentUser?.getIdToken();
    void fetch("/api/attachment-delete", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify({ url: a.url }) });
  }

  const update = (url: string, ch: Partial<Attachment>) => saveAtts(atts.map((a) => (a.url === url ? { ...a, ...ch } : a)));

  return (
    <Shell>
      <main className="wrap narrow">
        {!owner && (
          <section>
            <p className="feedlink">Something not working, or an idea? <Link href="/feedback">Send feedback</Link></p>
            {limits.cardLimit !== null && <p className="m" style={{ marginTop: 8 }}>Test limits: {leads.length} of {limits.cardLimit} cards used · up to {limits.dailyCap} card reads a day.</p>}
          </section>
        )}
        <section id="exhibitions">
          <h2>Exhibitions</h2>
          <p className="muted">Every card you scan is filed under the current exhibition. Add the next one before it starts.</p>
          <div className="exlist">
            {settings.exhibitions.map((x) => {
              const c = exCount(x.id);
              return (
                <div className={"exrow" + (x.id === eff ? " cur" : "")} key={x.id}>
                  <label className="check">
                    <input type="radio" name="curex" checked={settings.currentEx === x.id} onChange={() => void saveSettings({ ...settings, currentEx: x.id })} />
                    <span><b>{x.name}</b>{x.id === eff && <span className="tag t-Cold">Saving here now</span>}
                      <span className="m" style={{ display: "block" }}>{[x.city, x.start && x.end ? `${fmtDate(x.start)} – ${fmtDate(x.end)}` : x.start ? `from ${fmtDate(x.start)}` : ""].filter(Boolean).join(" · ") || "No dates set"} · {c} card{c === 1 ? "" : "s"}</span>
                    </span>
                  </label>
                  <div className="acts">
                    <button className="btn" onClick={() => { setExErr(""); setExForm({ ...x }); }}>Edit</button>
                    <button className="btn danger-txt" disabled={c > 0} title={c ? "Has cards — can't delete" : ""} onClick={() => removeEx(x)}>Delete</button>
                  </div>
                </div>
              );
            })}
            <div className={"exrow" + (!eff ? " cur" : "")}>
              <label className="check">
                <input type="radio" name="curex" checked={!settings.currentEx} onChange={() => void saveSettings({ ...settings, currentEx: "" })} />
                <span><b>No exhibition</b><span className="m" style={{ display: "block" }}>For office visits and meetings outside fairs</span></span>
              </label>
            </div>
          </div>
          <label className="check" style={{ marginTop: 8 }}>
            <input type="checkbox" checked={settings.autoSwitch} onChange={(e) => void saveSettings({ ...settings, autoSwitch: e.target.checked })} />
            Switch automatically on an exhibition&apos;s dates
          </label>
          {autoPicked && <p className="m">Today falls within its dates, so cards are going to <b>{settings.exhibitions.find((x) => x.id === eff)?.name}</b>. Untick to choose by hand.</p>}
          {exForm ? (
            <div className="panelform">
              <div className="grid">
                <label className="f full">Exhibition name<input value={exForm.name} placeholder="e.g. Agro Food Expo 2027" onChange={(e) => setExForm({ ...exForm, name: e.target.value })} /></label>
                <label className="f">City<input value={exForm.city} onChange={(e) => setExForm({ ...exForm, city: e.target.value })} /></label>
                <label className="f">Starts<input type="date" value={exForm.start} onChange={(e) => setExForm({ ...exForm, start: e.target.value })} /></label>
                <label className="f">Ends<input type="date" value={exForm.end} onChange={(e) => setExForm({ ...exForm, end: e.target.value })} /></label>
              </div>
              <div className="row">
                <button className="btn pri" onClick={saveEx}>{exForm.id ? "Save" : "Add and make current"}</button>
                <button className="btn" onClick={() => setExForm(null)}>Cancel</button>
              </div>
              {exErr && <p className="status err">{exErr}</p>}
            </div>
          ) : (
            <div className="row"><button className="btn pri" onClick={() => { setExErr(""); setExForm({ id: "", name: "", city: "", start: today(), end: "" }); }}>+ Add exhibition</button></div>
          )}
        </section>

        <section>
          <h2>Attachments</h2>
          <p className="muted">Upload your catalogue or price list. Buyers get it as a <b>real PDF file</b> on WhatsApp, which looks more trustworthy than a link.</p>
          {atts.length > 0 && (
            <div className="opts">
              <label className="exrow check"><input type="radio" name="catmode" checked={settings.catalogueMode === "file"} onChange={() => void saveSettings({ ...settings, catalogueMode: "file" })} />
                <span><b>Send the PDF file after the WhatsApp message</b> (recommended)<span className="m" style={{ display: "block" }}>After you send the message, MelaMemo shows a <b>Send catalogue PDF</b> button. Phones that can&apos;t share files get the link instead.</span></span></label>
              <label className="exrow check"><input type="radio" name="catmode" checked={settings.catalogueMode === "link"} onChange={() => void saveSettings({ ...settings, catalogueMode: "link" })} />
                <span><b>Put a link inside the message</b><span className="m" style={{ display: "block" }}>One step, but some people don&apos;t open links from new numbers.</span></span></label>
            </div>
          )}
          {atts.length === 0 && !up && <div className="empty">No attachments yet.</div>}
          {atts.map((a) => (
            <div className="att" key={a.url}>
              <div className="att-ic" aria-hidden>{a.type === "application/pdf" ? "PDF" : "IMG"}</div>
              <div className="att-body">
                <label className="f">Name shown to buyers
                  <input defaultValue={a.name} onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== a.name) void update(a.url, { name: v }); }} />
                </label>
                <div className="m">{a.fileName} · {fmtSize(a.size)}</div>
                {settings.catalogueMode === "link" && <>
                  <label className="check"><input type="checkbox" checked={a.inMessage} onChange={(e) => void update(a.url, { inMessage: e.target.checked })} /> Add link to WhatsApp message</label>
                  <label className="f">Your own link (optional)
                    <input type="url" placeholder="e.g. https://www.yourcompany.com/catalogue" defaultValue={a.shareUrl || ""}
                      onBlur={(e) => { const v = e.target.value.trim(); if (v === (a.shareUrl || "")) return; if (v && !/^https:\/\//.test(v)) { e.target.value = a.shareUrl || ""; return; } void update(a.url, { shareUrl: v }); }} />
                    <span className="m">A link on your own website looks safer to buyers than the storage link.</span>
                  </label>
                </>}
                <div className="acts">
                  <a className="btn" href={a.url} target="_blank" rel="noopener noreferrer">Open</a>
                  <button className="btn danger-txt" onClick={() => setConfirmDel(a)}>Remove</button>
                </div>
              </div>
            </div>
          ))}
          {up && <div className="att"><div className="att-ic" aria-hidden>…</div><div className="att-body"><b>{up.name}</b><div className="prog"><i style={{ width: `${up.pct}%` }} /></div><div className="m">Uploading {up.pct}%</div></div></div>}
          {atts.length < MAX_FILES && (
            <div className="row">
              <label className={"btn pri" + (up ? " disabled" : "")}>
                + Add attachment
                <input ref={fileRef} type="file" accept={ACCEPT} hidden disabled={!!up} onChange={(e) => onPick(e.target.files?.[0])} />
              </label>
            </div>
          )}
          <p className={"status" + (upErr ? " err" : "")} role="status">{upErr || (atts.length >= MAX_FILES
            ? "One attachment is allowed. To use a different file, delete this one first."
            : "One PDF or image, up to 25 MB. Smaller files (under 5 MB) open faster for buyers.")}</p>
        </section>

        <section>
          <h2>What&apos;s new</h2>
          <p className="muted">See the latest features added to MelaMemo (version {APP_VERSION}).</p>
          <div className="row"><button className="btn" onClick={() => window.dispatchEvent(new Event(SHOW_WHATS_NEW))}>Show what&apos;s new</button></div>
        </section>

        <section>
          <h2>My visiting card</h2>
          <p className="muted">Forgot your visiting cards at a stall? Show your digital card on the phone. Others can photograph it or scan its QR code. You can also open it by tapping your picture at the top.</p>
          <div className="row"><Link className="btn pri" href="/card">{settings.card ? "Show my card" : "Create my visiting card"}</Link></div>
        </section>

        <section>
          <h2>Your details</h2>
          <p className="muted">These write your buyer and vendor WhatsApp messages for you.</p>
          <MyDetailsFields me={me} onChange={(m) => { setMe(m); setMeNote(""); }} />
          <div className="row">
            <button className="btn pri" disabled={!me.name.trim()} onClick={() => {
              const t = templatesFromMe(me);
              setTpl(t.tpl); setVtpl(t.vendorTpl);
              void saveSettings({ ...settings, me, ...t });
              setMeNote("Saved. Both messages below were rewritten from your details; you can still edit them.");
            }}>Save and write my messages</button>
          </div>
          <p className="status" role="status">{meNote}</p>
        </section>

        <section>
          <h2>WhatsApp messages</h2>
          <p className="muted"><code>{"{name}"}</code>, <code>{"{company}"}</code> and <code>{"{exhibition}"}</code> (where you met) are filled in automatically. If someone&apos;s name wasn&apos;t read, they&apos;re greeted by company (e.g. &ldquo;Hi Gupta Traders team&rdquo;). Short, personal messages without links are less likely to look like spam.</p>
          <label className="f" htmlFor="tpl-b">Message to buyers</label>
          <textarea id="tpl-b" className="tpl" value={tpl} onChange={(e) => { setTpl(e.target.value); setSaved(false); }} />
          {hardcoded && <p className="status err">Your message mentions Indusfood by name. Replace it with <code>{"{exhibition}"}</code> so the right exhibition is filled in each time.</p>}
          <div className="row">
            {preview && <a className="btn" href={preview} target="_blank" rel="noopener noreferrer">Preview buyer message</a>}
            <button className="btn" onClick={() => { setTpl(settings.me.name ? templatesFromMe(settings.me).tpl : DEFAULT_TEMPLATE); setSaved(false); }}>Reset buyer message</button>
          </div>
          <label className="f" htmlFor="tpl-v" style={{ marginTop: 16 }}>Message to vendors (no catalogue attached)</label>
          <textarea id="tpl-v" className="tpl short" value={vtpl} onChange={(e) => { setVtpl(e.target.value); setSaved(false); }} />
          <div className="row">
            {vpreview && <a className="btn" href={vpreview} target="_blank" rel="noopener noreferrer">Preview vendor message</a>}
            <button className="btn" onClick={() => { setVtpl(settings.me.name ? templatesFromMe(settings.me).vendorTpl : DEFAULT_VENDOR_TEMPLATE); setSaved(false); }}>Reset vendor message</button>
          </div>
          <label className="f" style={{ marginTop: 12, maxWidth: 260 }}>Default country code (used when a number has none)
            <input inputMode="numeric" value={cc} onChange={(e) => { setCc(e.target.value.replace(/\D/g, "")); setSaved(false); }} />
          </label>
          <div className="row">
            <button className="btn pri" onClick={() => { void saveSettings({ ...settings, tpl: tpl.trim() || DEFAULT_TEMPLATE, vendorTpl: vtpl.trim() || DEFAULT_VENDOR_TEMPLATE, cc: cc || "91" }); setSaved(true); }}>Save messages</button>
          </div>
          <p className="status" role="status">{saved ? "Saved." : ""}</p>
        </section>

        {(owner || control.friendPhotos) ? <PhotoSettings /> : (
          <section><h2>Card photos</h2><p className="muted">During the test, full card photos aren&apos;t kept. A small thumbnail stays with each card.</p></section>
        )}

        {owner && <ErrorLog />}

        <section>
          <h2>Account</h2>
          <p className="muted">Signed in as {user.email || user.uid}.</p>
          {owner && <div className="row"><Link className="btn" href="/admin">Open Admin control panel</Link></div>}
          <p className="muted"><Link href="/privacy">Privacy policy</Link> · Questions: melamemo.support@gmail.com</p>
          <div className="row"><button className="btn" onClick={logout}>Sign out</button></div>
        </section>
      </main>

      {confirmDel && (
        <div className="ov" role="dialog" aria-modal="true">
          <div className="sheet">
            <h2>Remove {confirmDel.name}?</h2>
            <p>The file is deleted, and links already sent to buyers will stop working.</p>
            <div className="row">
              <button className="btn danger" onClick={() => void remove(confirmDel)}>Remove</button>
              <button className="btn" onClick={() => setConfirmDel(null)}>Cancel</button>
            </div>
          </div>
        </div>
      )}
    </Shell>
  );
}
