import { NextResponse } from "next/server"
import { getDemoSupabase } from "@/lib/demo/usage"
import { isAttemptId } from "@/lib/studio/attempts"

export const runtime = "nodejs"

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params
  if (!isAttemptId(id)) {
    return NextResponse.json({ error: "Unknown attempt." }, { status: 404 })
  }
  const db = getDemoSupabase()
  if (!db) return NextResponse.json({ error: "Unavailable." }, { status: 503 })
  const { data, error } = await db
    .from("studio_render_attempts")
    .select("status, image_url")
    .eq("id", id)
    .maybeSingle()
  if (error || !data) return NextResponse.json({ error: "Unknown attempt." }, { status: 404 })
  return NextResponse.json({
    status: data.status,
    imageUrl: data.status === "completed" ? data.image_url : null,
  })
}
