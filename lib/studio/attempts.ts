import { getDemoSupabase } from "@/lib/demo/usage"

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const BUSY_MS = 90_000

export function isAttemptId(value: string): boolean {
  return UUID.test(value)
}

export type AttemptClaim =
  | { action: "run" }
  | { action: "return"; imageUrl: string }
  | { action: "busy" }

/** One user intent = one attempt row. A repeat of a finished id returns the same image. */
export async function claimAttempt(id: string, surface: string): Promise<AttemptClaim> {
  if (!isAttemptId(id)) return { action: "run" }
  const db = getDemoSupabase()
  if (!db) return { action: "run" }
  const { data, error } = await db
    .from("studio_render_attempts")
    .select("status, image_url, created_at")
    .eq("id", id)
    .maybeSingle()
  if (error) {
    console.error("[attempt] read", error.code || "db")
    return { action: "run" }
  }
  if (data?.status === "completed" && typeof data.image_url === "string" && data.image_url.startsWith("http")) {
    return { action: "return", imageUrl: data.image_url }
  }
  if (data?.status === "running" && data.created_at) {
    const age = Date.now() - new Date(data.created_at).getTime()
    if (age >= 0 && age < BUSY_MS) return { action: "busy" }
  }
  const { error: writeError } = await db.from("studio_render_attempts").upsert({
    id,
    status: "running",
    surface,
    error_class: null,
    image_url: null,
    created_at: new Date().toISOString(),
    finished_at: null,
  })
  if (writeError) console.error("[attempt] claim", writeError.code || "db")
  return { action: "run" }
}

export async function finishAttempt(
  id: string,
  result: { status: "completed" | "failed"; imageUrl?: string | null; errorClass?: string | null }
): Promise<void> {
  if (!isAttemptId(id)) return
  const db = getDemoSupabase()
  if (!db) return
  const { error } = await db
    .from("studio_render_attempts")
    .update({
      status: result.status,
      image_url: result.imageUrl ?? null,
      error_class: result.errorClass ?? null,
      finished_at: new Date().toISOString(),
    })
    .eq("id", id)
  if (error) console.error("[attempt] finish", error.code || "db")
}
