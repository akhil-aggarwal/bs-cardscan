import { allowedEmails, verifyFirebaseToken } from "./verifyToken";
import { countRest, getDocRest, incrementRest } from "./firestoreRest";
import { asControl, asInvite, asUsage, isOwner, quotaDay } from "./access";

export type Pass = { ok: true; uid: string; email: string; owner: boolean; token: string; day: string };
export type Block = { ok: false; status: number; code: string; error: string };

/**
 * Checks the person may use the shared Gemini key right now.
 * You (owner) are never limited. Invited friends are held to the limits set in Admin:
 * pause, card limit, their daily cap and the friends' shared daily total.
 */
export async function gate(req: Request, kind: "card" | "voice"): Promise<Pass | Block> {
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return { ok: false, status: 401, code: "login", error: "Please sign in again." };
  let u: { uid: string; email: string };
  try { u = await verifyFirebaseToken(token); }
  catch { return { ok: false, status: 401, code: "login", error: "Your login has expired. Please sign in again." }; }
  const day = quotaDay();
  if (isOwner(u.email) || allowedEmails().includes(u.email)) return { ok: true, ...u, owner: true, token, day };

  try {
    const inv = await getDocRest(`invites/${encodeURIComponent(u.email)}`, token).catch(() => null);
    if (!inv) return { ok: false, status: 403, code: "not_invited", error: "This account isn't invited to the test." };
    const [c, us] = await Promise.all([
      getDocRest("control/main", token).catch(() => null),
      getDocRest(`usage/${day}`, token).catch(() => null),
    ]);
    const control = asControl(c || undefined);
    const invite = asInvite(u.email, inv, control);
    const usage = asUsage(us || undefined);
    if (control.friendsPaused || invite.status === "paused")
      return { ok: false, status: 403, code: "paused", error: "Card reading is paused by Akhil for now" };
    if ((usage.byUser[u.uid] || 0) >= invite.dailyCap)
      return { ok: false, status: 429, code: "user_daily", error: `Today's ${invite.dailyCap} card reads are used` };
    if (usage.friends >= control.friendsDailyTotal)
      return { ok: false, status: 429, code: "friends_daily", error: "Today's shared reads for testers are used up" };
    if (kind === "card") {
      // the app checks this too; if counting fails here we don't block the card
      const n = await countRest(`users/${u.uid}`, "leads", token).catch((e) => { console.error("count", e); return 0; });
      if (n >= invite.cardLimit)
        return { ok: false, status: 403, code: "card_limit", error: `You've reached your limit of ${invite.cardLimit} cards for this test. Ask Akhil if you need more.` };
    }
  } catch (e) {
    console.error("gate", e);
    return { ok: false, status: 503, code: "upstream", error: "Couldn't check your test limits. Try again in a minute." };
  }
  return { ok: true, ...u, owner: false, token, day };
}

/** Counts one Gemini call for today's usage (shown in Admin). Never blocks the reply. */
export async function countUse(p: Pass) {
  try {
    await incrementRest(`usage/${p.day}`, ["total", p.owner ? "owner" : "friends", `byUser.\`${p.uid}\``], p.token);
  } catch (e) {
    console.error("usage count", e);
  }
}
