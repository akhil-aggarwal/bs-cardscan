"use client";
import { useEffect, useState } from "react";
import { useApp } from "./AppProvider";
import { useFileShare } from "./useFileShare";
import { clearPdfNext, getPdfNext, PDF_NEXT_EVENT, type PdfNext } from "@/lib/nudge";

/** Bar shown after a WhatsApp message: one tap sends the catalogue as a real PDF file. */
export default function PdfNudge() {
  const { settings } = useApp();
  const { canShare, shareFiles } = useFileShare(settings);
  const [p, setP] = useState<PdfNext | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const read = () => setP(getPdfNext());
    read();
    window.addEventListener(PDF_NEXT_EVENT, read);
    window.addEventListener("focus", read);
    document.addEventListener("visibilitychange", read);
    return () => {
      window.removeEventListener(PDF_NEXT_EVENT, read);
      window.removeEventListener("focus", read);
      document.removeEventListener("visibilitychange", read);
    };
  }, []);

  if (!p || !canShare) return null;
  const who = p.name || (p.company ? `${p.company} team` : "them");
  return (
    <div className="pdfnudge" role="status">
      <div className="pdfnudge-t">
        <b>📄 Now send your catalogue</b>
        <span>to {who}. In WhatsApp, pick their chat (it&apos;s at the top).</span>
      </div>
      <div className="pdfnudge-a">
        <button className="btn wa" disabled={busy} onClick={async () => {
          setBusy(true);
          const ok = await shareFiles();
          setBusy(false);
          if (ok) clearPdfNext();
        }}>Send catalogue PDF</button>
        <button className="btn" onClick={() => clearPdfNext()}>Not now</button>
      </div>
    </div>
  );
}
