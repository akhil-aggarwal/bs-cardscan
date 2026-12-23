"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { logError } from "@/lib/log";

/**
 * Built-in camera: the live view stays inside MelaMemo, so Android never closes the app
 * to free memory while the phone's camera app is open. Front, then (optional) back,
 * then the card is added and the camera is ready for the next card.
 */
type Step = "front" | "back";
type Shot = { file: File; url: string; blurry: boolean };
type Props = {
  onCard: (front: File, back: File | null) => Promise<boolean>;
  onClose: () => void;
  /** Called when the built-in camera can't start: the page shows the phone-camera buttons instead. */
  onFail: (why: string) => void;
  queued: number;
};

const IDLE_MS = 90_000; // switch the camera off after 1½ minutes without a photo (saves battery)

type Caps = MediaTrackCapabilities & { torch?: boolean; focusMode?: string[]; pointsOfInterest?: unknown };

export default function CameraSheet({ onCard, onClose, onFail, queued }: Props) {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const idle = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [ready, setReady] = useState(false);
  const [sleeping, setSleeping] = useState(false);
  const [step, setStep] = useState<Step>("front");
  const [front, setFront] = useState<Shot | null>(null);
  const [check, setCheck] = useState<Shot | null>(null); // photo waiting for "use / retake"
  const [busy, setBusy] = useState(false);
  const [torch, setTorch] = useState<boolean | null>(null); // null = not available
  const [focus, setFocus] = useState<{ x: number; y: number; k: number } | null>(null);
  const [toast, setToast] = useState("");

  const stop = useCallback(() => {
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    setReady(false);
  }, []);

  const poke = useCallback(() => {
    if (idle.current) clearTimeout(idle.current);
    idle.current = setTimeout(() => { stop(); setSleeping(true); }, IDLE_MS);
  }, [stop]);

  const start = useCallback(async () => {
    setSleeping(false);
    if (!navigator.mediaDevices?.getUserMedia) { onFail("This browser can't open the camera inside the app."); return; }
    try {
      const want = (extra: MediaTrackConstraints = {}): MediaStreamConstraints => ({
        audio: false,
        video: { facingMode: { ideal: "environment" }, width: { ideal: 2560 }, height: { ideal: 1440 }, ...extra },
      });
      let s = await navigator.mediaDevices.getUserMedia(want());
      // Phones with several back cameras sometimes open the wide-angle one, which blurs small print.
      // Prefer the main back camera ("camera2 0" on most Androids, or one without wide/tele in its name).
      try {
        const cams = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "videoinput");
        const back = cams.filter((d) => /back|rear|environment/i.test(d.label));
        const main = back.find((d) => /camera2 0\b|camera 0\b/i.test(d.label)) || back.find((d) => !/wide|ultra|tele|macro|depth/i.test(d.label));
        const current = s.getVideoTracks()[0]?.getSettings().deviceId;
        if (main && main.deviceId && main.deviceId !== current) {
          s.getTracks().forEach((t) => t.stop());
          s = await navigator.mediaDevices.getUserMedia(want({ deviceId: { exact: main.deviceId }, facingMode: undefined }));
        }
      } catch { /* keep the first camera */ }
      stream.current = s;
      const tr = s.getVideoTracks()[0];
      const caps = (tr?.getCapabilities?.() || {}) as Caps;
      setTorch(caps.torch ? false : null);
      if (caps.focusMode?.includes("continuous")) tr.applyConstraints({ advanced: [{ focusMode: "continuous" } as MediaTrackConstraintSet] }).catch(() => {});
      if (video.current) { video.current.srcObject = s; await video.current.play().catch(() => {}); }
      setReady(true);
      poke();
    } catch (e) {
      const name = (e as Error)?.name || "";
      logError("camera: start", e);
      onFail(name === "NotAllowedError"
        ? "Camera permission is blocked. Allow the camera for this site in your browser settings, or use the phone camera."
        : "The built-in camera couldn't start on this phone. Use the phone camera instead.");
    }
  }, [onFail, poke]);

  useEffect(() => {
    void start();
    const vis = () => { if (document.hidden) { stop(); setSleeping(true); } };
    document.addEventListener("visibilitychange", vis);
    return () => { document.removeEventListener("visibilitychange", vis); stop(); if (idle.current) clearTimeout(idle.current); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Tap to focus (where the phone allows it); a ring shows where you tapped either way.
  function onTap(e: React.PointerEvent<HTMLDivElement>) {
    if (!ready) return;
    poke();
    const r = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    setFocus({ x: x * 100, y: y * 100, k: Date.now() });
    const tr = stream.current?.getVideoTracks()[0];
    const caps = (tr?.getCapabilities?.() || {}) as Caps;
    const adv: Record<string, unknown> = {};
    if (caps.pointsOfInterest !== undefined) adv.pointsOfInterest = [{ x, y }];
    if (caps.focusMode?.includes("single-shot")) adv.focusMode = "single-shot";
    else if (caps.focusMode?.includes("continuous")) adv.focusMode = "continuous";
    if (tr && Object.keys(adv).length) tr.applyConstraints({ advanced: [adv as MediaTrackConstraintSet] }).catch(() => {});
  }

  async function toggleTorch() {
    const tr = stream.current?.getVideoTracks()[0];
    if (!tr || torch === null) return;
    try { await tr.applyConstraints({ advanced: [{ torch: !torch } as MediaTrackConstraintSet] }); setTorch(!torch); } catch { setTorch(null); }
  }

  async function shoot() {
    const v = video.current, tr = stream.current?.getVideoTracks()[0];
    if (!v || !tr || busy) return;
    poke();
    setBusy(true);
    try {
      let blob: Blob | null = null;
      // Full-resolution still where the browser offers it (Chrome on Android); otherwise the live frame.
      const IC = (window as unknown as { ImageCapture?: new (t: MediaStreamTrack) => { takePhoto: () => Promise<Blob> } }).ImageCapture;
      if (IC) { try { blob = await new IC(tr).takePhoto(); } catch { blob = null; } }
      if (!blob) {
        const c = document.createElement("canvas");
        c.width = v.videoWidth; c.height = v.videoHeight;
        c.getContext("2d")!.drawImage(v, 0, 0);
        blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, "image/jpeg", 0.92));
      }
      if (!blob) throw new Error("no photo");
      const file = new File([blob], `card-${step}-${Date.now()}.jpg`, { type: "image/jpeg" });
      const url = URL.createObjectURL(file);
      const blurry = await isBlurry(url).catch(() => false);
      const shot = { file, url, blurry };
      if (blurry) setCheck(shot);
      else await accept(shot);
    } catch (e) {
      logError("camera: take photo", e);
      setToast("Couldn't take the photo. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function accept(shot: Shot) {
    setCheck(null);
    if (step === "front") { setFront(shot); setStep("back"); return; }
    await finish(front, shot);
  }

  async function finish(f: Shot | null, b: Shot | null) {
    if (!f) return;
    setBusy(true);
    const ok = await onCard(f.file, b?.file || null);
    setBusy(false);
    [f, b].forEach((s) => s && URL.revokeObjectURL(s.url));
    setFront(null); setStep("front");
    setToast(ok ? `Card added (${queued + 1} in queue). Next card!` : "Couldn't add that card. Try again.");
    poke();
  }

  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(""), 2600); return () => clearTimeout(t); }, [toast]);

  return (
    <div className="cam" role="dialog" aria-label="Camera">
      <div className="cam-top">
        <button className="cam-btn" onClick={() => { stop(); onClose(); }}>Done</button>
        <b>{step === "front" ? "Front of card" : "Back of card (optional)"}</b>
        {torch !== null ? <button className="cam-btn" aria-pressed={torch} onClick={() => void toggleTorch()}>{torch ? "Flash on" : "Flash"}</button> : <span className="cam-btn ghost" />}
      </div>
      <div className="cam-view" onPointerDown={onTap}>
        <video ref={video} playsInline muted autoPlay />
        <div className="cam-frame" aria-hidden="true"><span /></div>
        {focus && <i key={focus.k} className="cam-focus" style={{ left: `${focus.x}%`, top: `${focus.y}%` }} />}
        {front && step === "back" && (
          // eslint-disable-next-line @next/next/no-img-element
          <img className="cam-thumb" src={front.url} alt="Front photo" />
        )}
        {!ready && !sleeping && <p className="cam-msg">Starting camera…</p>}
        {sleeping && (
          <div className="cam-msg"><p>Camera switched off to save battery.</p><button className="btn pri" onClick={() => void start()}>Turn camera on</button></div>
        )}
        {toast && <p className="cam-toast">{toast}</p>}
      </div>
      <p className="cam-hint">{step === "front" ? "Fit the card inside the frame. Tap the card to focus." : "Turn the card over, or skip if the back is blank."}</p>
      <div className="cam-bar">
        {step === "back"
          ? <button className="cam-btn" disabled={busy} onClick={() => void finish(front, null)}>Skip back<br /><small>add card</small></button>
          : <span className="cam-btn ghost" />}
        <button className="cam-shutter" aria-label="Take photo" disabled={!ready || busy} onClick={() => void shoot()}>{busy && <span className="spin" />}</button>
        <span className="cam-btn ghost" />
      </div>
      {check && (
        <div className="cam-check">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={check.url} alt="Photo just taken" />
          <p><b>Photo looks blurry.</b> Small print may be misread.</p>
          <div className="acts">
            <button className="btn pri" onClick={() => { URL.revokeObjectURL(check.url); setCheck(null); poke(); }}>Retake</button>
            <button className="btn" onClick={() => void accept(check)}>Use anyway</button>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Quick sharpness check: how much the brightness changes between neighbouring pixels (variance of
 * the Laplacian) in the middle of the photo. Text on a sharp card gives a high value; a blurred one a low value.
 */
export async function isBlurry(url: string): Promise<boolean> {
  return sharpness(url).then((v) => v < BLUR_LIMIT);
}
export const BLUR_LIMIT = 70; // sharp card photos score in the hundreds; badly blurred ones under ~50

export async function sharpness(url: string): Promise<number> {
  const img = await new Promise<HTMLImageElement>((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = bad; i.src = url; });
  const W = 480;
  const k = W / Math.max(img.width, img.height);
  const w = Math.round(img.width * k), h = Math.round(img.height * k);
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  const x = c.getContext("2d", { willReadFrequently: true })!;
  x.drawImage(img, 0, 0, w, h);
  // middle 70% (where the card is)
  const x0 = Math.round(w * 0.15), y0 = Math.round(h * 0.15), cw = Math.round(w * 0.7), ch = Math.round(h * 0.7);
  const d = x.getImageData(x0, y0, cw, ch).data;
  const g = new Float32Array(cw * ch);
  for (let i = 0; i < cw * ch; i++) g[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
  let sum = 0, sq = 0, n = 0;
  for (let yy = 1; yy < ch - 1; yy++) {
    for (let xx = 1; xx < cw - 1; xx++) {
      const i = yy * cw + xx;
      const l = g[i - 1] + g[i + 1] + g[i - cw] + g[i + cw] - 4 * g[i];
      sum += l; sq += l * l; n++;
    }
  }
  const mean = sum / n;
  return sq / n - mean * mean;
}
