import type { MyDetails } from "./leads";

/** The user's own digital visiting card. Kept in their settings (text + a small logo). */
export type MyCard = {
  name: string; designation: string; company: string; tagline: string;
  phone: string; phone2: string; email: string; website: string; address: string;
  logo: string; // small data: URL, or ""
  color: string; // accent colour
};

export const CARD_COLORS = [
  { c: "#0F6E50", n: "Green" }, { c: "#1F4E8C", n: "Blue" }, { c: "#8E1B2C", n: "Maroon" },
  { c: "#B5651D", n: "Saffron" }, { c: "#5B2A86", n: "Purple" }, { c: "#222222", n: "Black" },
];

export const EMPTY_CARD: MyCard = { name: "", designation: "", company: "", tagline: "", phone: "", phone2: "", email: "", website: "", address: "", logo: "", color: "#0F6E50" };

const s = (v: unknown, max = 200) => (typeof v === "string" ? v.slice(0, max) : "");
export function asCard(v: unknown): MyCard | null {
  if (!v || typeof v !== "object") return null;
  const d = v as Record<string, unknown>;
  const logo = s(d.logo, 200_000);
  return {
    name: s(d.name), designation: s(d.designation), company: s(d.company), tagline: s(d.tagline),
    phone: s(d.phone, 40), phone2: s(d.phone2, 40), email: s(d.email), website: s(d.website), address: s(d.address, 300),
    logo: logo.startsWith("data:image/") ? logo : "",
    color: /^#[0-9a-fA-F]{6}$/.test(s(d.color)) ? s(d.color) : "#0F6E50",
  };
}

/** A first draft of the card from the "Your details" form and the sign-in email. */
export function cardFromMe(me: MyDetails, email: string): MyCard {
  return { ...EMPTY_CARD, name: me.name, designation: me.designation, company: me.company, tagline: me.offer, phone: me.phone, email };
}

export const cardIsEmpty = (c: MyCard | null) => !c || !(c.name || c.company || c.phone);

/** Contact file the other person's phone camera can save straight into Contacts (via the QR code). */
export function vCard(c: MyCard): string {
  const esc = (t: string) => t.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/[,;]/g, (m) => "\\" + m);
  const parts = c.name.trim().split(/\s+/);
  const last = parts.length > 1 ? parts.pop() || "" : "";
  const first = parts.join(" ");
  return [
    "BEGIN:VCARD", "VERSION:3.0",
    `N:${esc(last)};${esc(first)};;;`, `FN:${esc(c.name || c.company)}`,
    c.company && `ORG:${esc(c.company)}`, c.designation && `TITLE:${esc(c.designation)}`,
    c.phone && `TEL;TYPE=CELL:${c.phone.replace(/[^\d+]/g, "")}`, c.phone2 && `TEL;TYPE=WORK:${c.phone2.replace(/[^\d+]/g, "")}`,
    c.email && `EMAIL:${esc(c.email)}`, c.website && `URL:${esc(c.website)}`,
    c.address && `ADR;TYPE=WORK:;;${esc(c.address)};;;;`,
    c.tagline && `NOTE:${esc(c.tagline)}`,
    "END:VCARD",
  ].filter(Boolean).join("\r\n");
}

const loadImg = (src: string) => new Promise<HTMLImageElement>((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = bad; i.src = src; });

/** Shrinks a chosen logo to a small image that fits in the settings (keeps transparency when it can). */
export async function shrinkLogo(file: Blob): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImg(url);
    const k = Math.min(1, 360 / Math.max(img.width, img.height));
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
    const x = c.getContext("2d")!;
    x.drawImage(img, 0, 0, c.width, c.height);
    const png = c.toDataURL("image/png");
    if (png.length < 140_000) return png;
    const w = document.createElement("canvas"); w.width = c.width; w.height = c.height;
    const y = w.getContext("2d")!; y.fillStyle = "#fff"; y.fillRect(0, 0, w.width, w.height); y.drawImage(c, 0, 0);
    return w.toDataURL("image/jpeg", 0.85);
  } finally { URL.revokeObjectURL(url); }
}

export const CARD_W = 1050, CARD_H = 600;

/** Draws the visiting card (1050×600, standard 3.5×2 in shape) onto a canvas. Used for the screen and for sharing. */
export async function drawCard(canvas: HTMLCanvasElement, c: MyCard, scale = 1) {
  canvas.width = CARD_W * scale; canvas.height = CARD_H * scale;
  const x = canvas.getContext("2d")!;
  x.setTransform(scale, 0, 0, scale, 0, 0);
  try { await Promise.all([document.fonts.load("700 40px 'Inter Variable'"), document.fonts.load("600 40px 'Space Grotesk'")]); } catch { /* fallback fonts */ }
  const F = (w: number, px: number, fam = "'Inter Variable', Inter, Arial, sans-serif") => `${w} ${px}px ${fam}`;
  const H = "'Space Grotesk', 'Inter Variable', Arial, sans-serif";
  const col = c.color || "#0F6E50";
  // background
  x.fillStyle = "#ffffff"; x.fillRect(0, 0, CARD_W, CARD_H);
  x.fillStyle = col; x.fillRect(0, 0, 22, CARD_H);
  x.globalAlpha = 0.07; x.beginPath(); x.arc(CARD_W + 40, -60, 330, 0, Math.PI * 2); x.fill(); x.globalAlpha = 1;
  // fit text into a width by shrinking the font
  const fit = (t: string, w: number, weight: number, px: number, fam?: string) => {
    let p = px; x.font = F(weight, p, fam);
    while (p > 14 && x.measureText(t).width > w) { p -= 1; x.font = F(weight, p, fam); }
    return p;
  };
  // logo or initial
  let tx = 70;
  if (c.logo) {
    try {
      const img = await loadImg(c.logo);
      const k = Math.min(150 / img.width, 110 / img.height);
      x.drawImage(img, 70, 58, img.width * k, img.height * k);
      tx = 70 + img.width * k + 28;
    } catch { /* ignore broken logo */ }
  } else if (c.company || c.name) {
    x.fillStyle = col; x.beginPath(); x.arc(118, 112, 48, 0, Math.PI * 2); x.fill();
    x.fillStyle = "#fff"; x.font = F(700, 44, H); x.textAlign = "center"; x.textBaseline = "middle";
    x.fillText((c.company || c.name).trim()[0]?.toUpperCase() || "", 118, 114);
    x.textAlign = "left"; tx = 194;
  }
  x.textBaseline = "alphabetic";
  if (c.company) { x.fillStyle = col; fit(c.company, CARD_W - tx - 60, 600, 42, H); x.fillText(c.company, tx, 108); }
  if (c.tagline) { x.fillStyle = "#666"; fit(c.tagline, CARD_W - tx - 60, 400, 24); x.fillText(c.tagline, tx, 146); }
  // person
  x.fillStyle = "#151515"; fit(c.name || " ", CARD_W - 140, 700, 54); x.fillText(c.name, 70, 278);
  if (c.designation) { x.fillStyle = "#555"; fit(c.designation, CARD_W - 140, 400, 28); x.fillText(c.designation, 70, 320); }
  x.fillStyle = col; x.fillRect(70, 346, 70, 5);
  // contact lines with small coloured tags
  const lines: [string, string][] = [];
  const ph = [c.phone, c.phone2].filter(Boolean).join("   ");
  if (ph) lines.push(["Ph", ph]);
  if (c.email) lines.push(["@", c.email]);
  if (c.website) lines.push(["www", c.website.replace(/^https?:\/\//, "").replace(/\/$/, "")]);
  if (c.address) lines.push(["Add", c.address]);
  let y = 404;
  for (const [tag, val] of lines.slice(0, 4)) {
    x.font = F(700, 17); const tw = Math.max(44, x.measureText(tag).width + 18);
    x.fillStyle = col; x.beginPath(); x.roundRect(70, y - 25, tw, 32, 8); x.fill();
    x.fillStyle = "#fff"; x.textAlign = "center"; x.fillText(tag, 70 + tw / 2, y - 3); x.textAlign = "left";
    x.fillStyle = "#222"; fit(val, CARD_W - 140 - tw - 16, 500, 27); x.fillText(val, 70 + tw + 16, y);
    y += 48;
  }
}
