import { NextResponse } from "next/server"
import { getDemoSupabase } from "@/lib/demo/usage"
import { runOpsHealth } from "@/lib/ops/health"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 60

function authorizeCron(request: Request): boolean {
  const secret = process.env.CRON_SECRET
  if (!secret || !secret.trim()) return false
  return request.headers.get("authorization") === `Bearer ${secret}`
}

export async function GET(request: Request) {
  if (!authorizeCron(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  const db = getDemoSupabase()
  if (!db) return NextResponse.json({ error: "Service unavailable" }, { status: 503 })
  const summary = await runOpsHealth(db, process.env.OPENROUTER_API_KEY)
  return NextResponse.json(summary)
}
