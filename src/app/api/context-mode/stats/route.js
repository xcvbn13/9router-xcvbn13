import { NextResponse } from "next/server";
import { getContextModeStats } from "@/lib/contextMode/store";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const stats = await getContextModeStats();
    return NextResponse.json(stats, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
