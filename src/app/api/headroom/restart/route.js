import { NextResponse } from "next/server";
import { getSettings } from "@/lib/localDb";
import { restartHeadroomProxy } from "@/lib/headroom/process";
import { DEFAULT_HEADROOM_URL, isLoopbackHeadroomUrl } from "@/lib/headroom/detect";
import { headroomOptionsFromSettings } from "@/lib/headroom/lifecycle";

export const dynamic = "force-dynamic";

export async function POST() {
  try {
    if (!isLoopbackHeadroomUrl(DEFAULT_HEADROOM_URL)) {
      return NextResponse.json({ error: "External Headroom proxies must be started outside 9Router", code: "EXTERNAL_PROXY" }, { status: 400 });
    }
    const settings = await getSettings();
    const result = await restartHeadroomProxy(headroomOptionsFromSettings(settings));
    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    const status = error.code === "NOT_INSTALLED" ? 400 : 500;
    return NextResponse.json({ error: error.message, code: error.code || null }, { status });
  }
}
