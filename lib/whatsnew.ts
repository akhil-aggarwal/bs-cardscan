/** What changed in each version, shown once after an update (and any time from Settings → What's new). */
export type NewItem = { icon: string; title: string; text: string; href?: string; action?: "short-messages" };

export const WHATS_NEW: Record<string, NewItem[]> = {
  "5.0.0": [
    { icon: "🪪", title: "My visiting card", text: "Forgot your cards? Tap your picture at the top to show your digital visiting card. Others can photograph it or scan its QR code to save your number.", href: "/card" },
    { icon: "📷", title: "Built-in camera", text: "Camera now opens inside MelaMemo: faster, front and back in one go, and it warns you if a photo is blurry.", href: "/" },
    { icon: "💬", title: "Friendlier WhatsApp follow-up", text: "Messages are now short and personal, without links. After sending, tap Send catalogue PDF to share your catalogue as a real file.", action: "short-messages" },
    { icon: "✈️", title: "Works offline", text: "Your leads open even without internet, e.g. on a flight. Changes upload by themselves when you're back online." },
  ],
};

/** Newest first: every version's notes, for the Settings page. */
export const allNotes = () => Object.entries(WHATS_NEW).sort((a, b) => (a[0] < b[0] ? 1 : -1));
