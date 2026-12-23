"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import { useApp } from "@/components/AppProvider";
import { CARD_COLORS, cardFromMe, cardIsEmpty, drawCard, shrinkLogo, vCard, type MyCard } from "@/lib/card";
import { logError } from "@/lib/log";

/** "My visiting card": show it full-screen for another exhibitor to photograph or scan, share it, or edit it. */
export default function CardPage() {
  const { settings, saveSettings, user } = useApp();
  const saved = settings.card;
  const [edit, setEdit] = useState(false);
  const [c, setC] = useState<MyCard>(() => saved || cardFromMe(settings.me, user?.email || ""));
  const [qr, setQr] = useState("");
  const [note, setNote] = useState("");
  const canvas = useRef<HTMLCanvasElement>(null);

  // First visit: open the editor with what we already know.
  useEffect(() => { if (cardIsEmpty(saved)) setEdit(true); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (saved && !edit) setC(saved); }, [saved, edit]);

  // Draw the card whenever it changes.
  // (edit and show mode have different canvases, so redraw when switching too)
  useEffect(() => { if (canvas.current) void drawCard(canvas.current, c, 1).catch((e) => logError("card: draw", e)); }, [c, edit]);

  // QR code that saves the contact straight into the other person's phone.
  useEffect(() => {
    if (cardIsEmpty(c)) { setQr(""); return; }
    QRCode.toDataURL(vCard(c), { margin: 1, width: 520, errorCorrectionLevel: "M", color: { dark: "#111111", light: "#ffffff" } })
      .then(setQr).catch((e) => { setQr(""); logError("card: QR code", e); });
  }, [c]);

  // Keep the screen on while the card is being shown.
  useEffect(() => {
    if (edit) return;
    let lock: { release: () => Promise<void> } | null = null;
    const nav = navigator as Navigator & { wakeLock?: { request: (t: "screen") => Promise<{ release: () => Promise<void> }> } };
    nav.wakeLock?.request("screen").then((l) => { lock = l; }).catch(() => {});
    return () => { void lock?.release().catch(() => {}); };
  }, [edit]);

  const set = (k: keyof MyCard, v: string) => setC((p) => ({ ...p, [k]: v }));

  async function share() {
    setNote("");
    try {
      const cv = document.createElement("canvas");
      await drawCard(cv, c, 2);
      const blob: Blob | null = await new Promise((ok) => cv.toBlob(ok, "image/png"));
      if (!blob) throw new Error("no image");
      const file = new File([blob], `${(c.name || c.company || "visiting-card").replace(/[^\w-]+/g, "-")}.png`, { type: "image/png" });
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], text: [c.name, c.company, c.phone].filter(Boolean).join(" · ") });
      } else {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob); a.download = file.name; a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 4000);
        setNote("Card image downloaded.");
      }
    } catch (e) {
      if ((e as Error)?.name !== "AbortError") { logError("card: share", e); setNote("Couldn't share the card. Try a screenshot instead."); }
    }
  }

  async function onLogo(f: File | undefined) {
    if (!f) return;
    if (!/^image\//.test(f.type)) return setNote("Please choose an image (JPG or PNG).");
    try { set("logo", await shrinkLogo(f)); setNote(""); } catch (e) { logError("card: logo", e); setNote("Couldn't use that image. Try another."); }
  }

  if (edit) {
    return (
      <main className="wrap cardpage">
        <div className="cardbar"><h2>My visiting card</h2>{!cardIsEmpty(saved) && <button className="btn" onClick={() => { setC(saved!); setEdit(false); }}>Cancel</button>}</div>
        <p className="muted">Forgot your cards? Show this one on your phone. Other people can photograph it or scan its QR code to save you in their contacts.</p>
        <canvas ref={canvas} className="vcard" aria-label="Card preview" />
        <div className="cardform">
          <div className="logo-row">
            {c.logo
              // eslint-disable-next-line @next/next/no-img-element
              ? <img src={c.logo} alt="Your logo" className="logo-prev" />
              : <div className="logo-prev empty">Logo</div>}
            <label className="btn">{c.logo ? "Change logo" : "Upload logo"}<input type="file" accept="image/*" hidden onChange={(e) => { void onLogo(e.target.files?.[0]); e.target.value = ""; }} /></label>
            {c.logo && <button className="btn danger-txt" onClick={() => set("logo", "")}>Remove</button>}
          </div>
          <label className="f">Your name<input value={c.name} onChange={(e) => set("name", e.target.value)} autoComplete="name" /></label>
          <label className="f">Designation<input value={c.designation} onChange={(e) => set("designation", e.target.value)} placeholder="e.g. Owner, Sales Manager" /></label>
          <label className="f">Company<input value={c.company} onChange={(e) => set("company", e.target.value)} autoComplete="organization" /></label>
          <label className="f">What you do (one line)<input value={c.tagline} onChange={(e) => set("tagline", e.target.value)} placeholder="e.g. Spices, dry fruits · wholesale and export" /></label>
          <label className="f">Mobile<input value={c.phone} onChange={(e) => set("phone", e.target.value)} inputMode="tel" autoComplete="tel" placeholder="+91 98xxx xxxxx" /></label>
          <label className="f">Second phone (optional)<input value={c.phone2} onChange={(e) => set("phone2", e.target.value)} inputMode="tel" /></label>
          <label className="f">Email<input value={c.email} onChange={(e) => set("email", e.target.value)} inputMode="email" autoComplete="email" /></label>
          <label className="f">Website<input value={c.website} onChange={(e) => set("website", e.target.value)} inputMode="url" placeholder="www.yourcompany.com" /></label>
          <label className="f">Address<textarea className="tpl short" value={c.address} onChange={(e) => set("address", e.target.value)} placeholder="Shop / plot, area, city" /></label>
          <div className="f">Card colour
            <div className="swatches">
              {CARD_COLORS.map((x) => (
                <button key={x.c} type="button" className={"sw" + (c.color === x.c ? " on" : "")} style={{ background: x.c }} aria-label={x.n} aria-pressed={c.color === x.c} onClick={() => set("color", x.c)} />
              ))}
            </div>
          </div>
        </div>
        <div className="row">
          <button className="btn pri" disabled={cardIsEmpty(c)} onClick={() => { void saveSettings({ ...settings, card: c }); setEdit(false); setNote("Saved."); }}>Save my card</button>
        </div>
        <p className="status" role="status">{note}</p>
      </main>
    );
  }

  return (
    <main className="wrap cardpage show">
      <div className="cardbar"><Link className="btn" href="/">← Back</Link><button className="btn" onClick={() => setEdit(true)}>Edit card</button></div>
      <canvas ref={canvas} className="vcard" aria-label={`Visiting card of ${c.name || c.company}`} />
      {qr && (
        <div className="cardqr">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={qr} alt="QR code with my contact details" />
          <p><b>Scan to save my contact</b><br /><span className="m">Open the phone camera and point it at this code.</span></p>
        </div>
      )}
      <div className="row">
        <button className="btn pri" onClick={() => void share()}>Share card on WhatsApp</button>
      </div>
      <p className="m center-t">Tip: turn up your screen brightness so the card photographs clearly.</p>
      <p className="status" role="status">{note}</p>
    </main>
  );
}
