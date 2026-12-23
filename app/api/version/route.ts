import { NextResponse } from "next/server";
import { APP_VERSION } from "@/lib/version";

export const dynamic = "force-dynamic";

/** Which build is live, so phones that have the app open can offer "New version available". */
export function GET() {
  return NextResponse.json(
    { build: process.env.NEXT_PUBLIC_BUILD_ID || "", version: APP_VERSION },
    { headers: { "Cache-Control": "no-store" } },
  );
}
