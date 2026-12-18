// Tiny Firestore REST client for the server, acting as the signed-in person (their ID token),
// so the same security rules apply as in the app. No service account needed.

const project = () => process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || "";
const root = () => `projects/${project()}/databases/(default)/documents`;
const api = () => `https://firestore.googleapis.com/v1/${root()}`;

type V = { [k: string]: unknown };
function decode(v: V): unknown {
  if ("integerValue" in v) return Number(v.integerValue);
  if ("doubleValue" in v) return Number(v.doubleValue);
  if ("stringValue" in v) return v.stringValue;
  if ("booleanValue" in v) return v.booleanValue;
  if ("timestampValue" in v) return v.timestampValue;
  if ("nullValue" in v) return null;
  if ("mapValue" in v) return decodeFields(((v.mapValue as V)?.fields as Record<string, V>) || {});
  if ("arrayValue" in v) return (((v.arrayValue as V)?.values as V[]) || []).map(decode);
  return undefined;
}
const decodeFields = (f: Record<string, V>) => Object.fromEntries(Object.entries(f).map(([k, v]) => [k, decode(v)]));

export class RestError extends Error { constructor(public status: number, msg: string) { super(msg); } }

/** Reads one document; null if it doesn't exist. */
export async function getDocRest(path: string, token: string): Promise<Record<string, unknown> | null> {
  const r = await fetch(`${api()}/${path}`, { headers: { authorization: `Bearer ${token}` }, cache: "no-store" });
  if (r.status === 404) return null;
  if (!r.ok) throw new RestError(r.status, `Firestore ${r.status} reading ${path}`);
  const j = (await r.json()) as { fields?: Record<string, V> };
  return decodeFields(j.fields || {});
}

/** Counts the documents in a sub-collection, e.g. countRest("users/abc", "leads"). */
export async function countRest(parent: string, collectionId: string, token: string): Promise<number> {
  const r = await fetch(`${api()}/${parent}:runAggregationQuery`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ structuredAggregationQuery: { structuredQuery: { from: [{ collectionId }] }, aggregations: [{ alias: "n", count: {} }] } }),
    cache: "no-store",
  });
  if (!r.ok) throw new RestError(r.status, `Firestore ${r.status} counting ${parent}/${collectionId}`);
  const j = (await r.json()) as { result?: { aggregateFields?: { n?: V } } }[];
  return Number(j[0]?.result?.aggregateFields?.n?.integerValue || 0);
}

/** Adds 1 to several counters in one document (creates it if needed). */
export async function incrementRest(path: string, fields: string[], token: string): Promise<void> {
  const r = await fetch(`${api()}:commit`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({
      writes: [{
        update: { name: `${root()}/${path}`, fields: {} },
        updateMask: { fieldPaths: [] },
        updateTransforms: fields.map((fieldPath) => ({ fieldPath, increment: { integerValue: "1" } })),
      }],
    }),
    cache: "no-store",
  });
  if (!r.ok) throw new RestError(r.status, `Firestore ${r.status} updating ${path}: ${(await r.text()).slice(0, 300)}`);
}
