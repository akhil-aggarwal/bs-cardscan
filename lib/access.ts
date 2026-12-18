// Who runs the app (owner = you) and the limits you control for invited friends.
// Shared by the browser and the server.

export const OWNER_EMAILS = (process.env.NEXT_PUBLIC_ADMIN_EMAILS || "anumeearts@gmail.com")
  .split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
export const isOwner = (email?: string | null) => !!email && OWNER_EMAILS.includes(email.toLowerCase());

/** Gemini's free daily limit for Flash-Lite (shared by everyone using the app's key). */
export const GEMINI_DAILY = 500;
/** Rough size of one card's photos in Firebase, used for the storage estimate. */
export const PHOTO_KB = 300;
export const FIREBASE_FREE_MB = 1024;

export type Control = {
  friendsPaused: boolean; // stop every friend from reading new cards
  friendsDailyTotal: number; // all friends together, per day (the rest is kept for you)
  defaultCardLimit: number;
  defaultDailyCap: number;
  friendPhotos: boolean; // may friends keep full card photos in Firebase?
  notice: string; // message shown at the top of every friend's app
};
export const DEFAULT_CONTROL: Control = {
  friendsPaused: false, friendsDailyTotal: 200, defaultCardLimit: 300, defaultDailyCap: 80, friendPhotos: true, notice: "",
};
const num = (v: unknown, d: number) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.round(v) : d);
export function asControl(d: Record<string, unknown> | undefined): Control {
  const c = d || {};
  return {
    friendsPaused: c.friendsPaused === true,
    friendsDailyTotal: num(c.friendsDailyTotal, DEFAULT_CONTROL.friendsDailyTotal),
    defaultCardLimit: num(c.defaultCardLimit, DEFAULT_CONTROL.defaultCardLimit),
    defaultDailyCap: num(c.defaultDailyCap, DEFAULT_CONTROL.defaultDailyCap),
    friendPhotos: c.friendPhotos !== false,
    notice: typeof c.notice === "string" ? c.notice.slice(0, 300) : "",
  };
}

export type Invite = { email: string; name: string; invitedAt: number; cardLimit: number; dailyCap: number; status: "active" | "paused" };
export function asInvite(email: string, d: Record<string, unknown> | undefined, c: Control = DEFAULT_CONTROL): Invite {
  const x = d || {};
  return {
    email,
    name: typeof x.name === "string" ? x.name : "",
    invitedAt: num(x.invitedAt, 0),
    cardLimit: num(x.cardLimit, c.defaultCardLimit),
    dailyCap: num(x.dailyCap, c.defaultDailyCap),
    status: x.status === "paused" ? "paused" : "active",
  };
}

export type Usage = { total: number; owner: number; friends: number; byUser: Record<string, number> };
export function asUsage(d: Record<string, unknown> | undefined): Usage {
  const x = d || {};
  const by: Record<string, number> = {};
  if (x.byUser && typeof x.byUser === "object") for (const [k, v] of Object.entries(x.byUser as Record<string, unknown>)) by[k] = num(v, 0);
  return { total: num(x.total, 0), owner: num(x.owner, 0), friends: num(x.friends, 0), byUser: by };
}

/** Gemini's quota day (it resets at midnight Pacific time, about 1:30 pm in India). */
export function quotaDay(ts = Date.now()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ts));
}

export const CONSENT_TEXT =
  "This is a free test version run by Akhil Aggarwal. Your cards and photos are private: the app's admin page doesn't show them to him. He only sees how many cards you've saved, how much you use the app, any app errors (no card details), your phone model and system versions (to fix compatibility problems) and feedback you choose to send. Your data is stored on Google Firebase, in the app's database, and card photos are read by Google's Gemini AI. You can delete your cards and photos at any time in the app.";

/** Messages for the limit codes the server sends back. */
export const LIMIT_CODES = ["paused", "card_limit", "user_daily", "friends_daily", "not_invited"] as const;
