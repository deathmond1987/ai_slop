import { NextResponse } from "next/server";
import { getDb } from "@/lib/sqlite";

export const dynamic = "force-dynamic";

export async function GET(): Promise<NextResponse> {
  const db = await getDb();
  return NextResponse.json({ ok: Boolean(db) }, { status: db ? 200 : 503 });
}