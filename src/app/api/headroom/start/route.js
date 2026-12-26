import { NextResponse } from "next/server";
import { getSettings } from "@/lib/localDb";
import { ensureHeadroomStarted } from "@/lib/headroom/lifecycle";

export const dynamic = "force-dynamic";

export async function POST() {
  try {
    const settings = await getSettings();
    const result = await ensureHeadroomStarted(settings);
    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    const status = error.code === "NOT_INSTALLED" || error.code === "EXTERNAL_PROXY" ? 400 : 500;
    return NextResponse.json({ error: error.message, code: error.code || null }, { status });
  }
}
