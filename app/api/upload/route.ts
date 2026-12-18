import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { getDocRest } from "@/lib/firestoreRest";
import { NextResponse } from "next/server";
import { requireAllowedUser } from "@/lib/verifyToken";

export const runtime = "nodejs";

// Issues a short-lived upload token so the phone can upload the catalogue straight to Vercel Blob.
export async function POST(request: Request) {
  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    return NextResponse.json({ error: "File storage is not connected yet. In Vercel open Storage → create a Blob store → connect it to this project, then redeploy." }, { status: 500 });
  }
  const body = (await request.json()) as HandleUploadBody;
  try {
    const json = await handleUpload({
      body,
      request,
      onBeforeGenerateToken: async (pathname, clientPayload) => {
        const u = await requireAllowedUser(clientPayload);
        // friends upload only into their own folder, and smaller files
        if (!u.owner && !pathname.startsWith(`attachments/${u.uid}/`)) throw new Error("Not allowed here.");
        // one attachment per account: refuse if the account's settings already list one
        const s = await getDocRest(u.owner ? "settings/main" : `users/${u.uid}/settings/main`, clientPayload || "").catch(() => null);
        if (Array.isArray(s?.attachments) && s.attachments.length >= 1) throw new Error("Only one attachment is allowed. Delete the current one to add a new file.");
        return {
          allowedContentTypes: ["application/pdf", "image/jpeg", "image/png", "image/webp"],
          maximumSizeInBytes: 25 * 1024 * 1024, // 25 MB
          addRandomSuffix: true,
        };
      },
    });
    return NextResponse.json(json);
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message || "Upload failed." }, { status: 400 });
  }
}
