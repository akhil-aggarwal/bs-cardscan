"use client";
// After a WhatsApp message goes out, remember who it was for, so the app can offer
// "Now send the catalogue PDF" when the user comes back from WhatsApp.
export type PdfNext = { id: string; name: string; company: string; at: number };
const KEY = "mm-pdf-next";
const EVT = "mm-pdf-next";
const TTL = 30 * 60_000; // offer it for 30 minutes

export function setPdfNext(p: Omit<PdfNext, "at">) {
  try { localStorage.setItem(KEY, JSON.stringify({ ...p, at: Date.now() })); } catch { /* ignore */ }
  window.dispatchEvent(new Event(EVT));
}
export function getPdfNext(): PdfNext | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || "null") as PdfNext | null;
    if (!v || Date.now() - v.at > TTL) return null;
    return v;
  } catch { return null; }
}
export function clearPdfNext() {
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
  window.dispatchEvent(new Event(EVT));
}
export const PDF_NEXT_EVENT = EVT;
