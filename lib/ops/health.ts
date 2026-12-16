import type { SupabaseClient } from "@supabase/supabase-js"
import { sendInternalTeamAlertEmail } from "@/lib/human-polish/email"

/** Supabase Free storage cap. Alerts use this, not a silent cleanup. */
export const STORAGE_QUOTA_BYTES = 1_000_000_000

const STORAGE_LEVELS = [
  { level: "critical", ratio: 0.95 },
  { level: "high", ratio: 0.85 },
  { level: "warning", ratio: 0.7 },
] as const

const BALANCE_LEVELS = [
  { level: "critical", remaining: 0.5 },
  { level: "high", remaining: 2 },
  { level: "warning", remaining: 5 },
] as const

export function storageLevel(bytes: number): string | null {
  for (const step of STORAGE_LEVELS) {
    if (bytes >= STORAGE_QUOTA_BYTES * step.ratio) return step.level
  }
  return null
}

export function balanceLevel(remainingUsd: number | null): string | null {
  if (remainingUsd == null || Number.isNaN(remainingUsd)) return null
  for (const step of BALANCE_LEVELS) {
    if (remainingUsd <= step.remaining) return step.level
  }
  return null
}

export function failureAlert(input: { failed: number; total: number; consecutiveFailed: number }): boolean {
  if (input.consecutiveFailed >= 3) return true
  if (input.total >= 5 && input.failed / input.total > 0.1) return true
  return false
}

async function shouldSend(db: SupabaseClient, key: string, level: string): Promise<boolean> {
  const { data } = await db.from("ops_alert_state").select("last_level, last_sent_at").eq("alert_key", key).maybeSingle()
  if (!data) return true
  if (data.last_level !== level) return true
  const age = Date.now() - new Date(data.last_sent_at).getTime()
  return age > 12 * 60 * 60 * 1000
}

async function remember(db: SupabaseClient, key: string, level: string): Promise<void> {
  await db.from("ops_alert_state").upsert({ alert_key: key, last_level: level, last_sent_at: new Date().toISOString() })
}

async function alert(db: SupabaseClient, key: string, level: string, subject: string, summary: string): Promise<boolean> {
  if (!(await shouldSend(db, key, level))) return false
  console.error("[ops-alert]", key, level, summary)
  await sendInternalTeamAlertEmail({ subject, requestId: key, summary })
  await remember(db, key, level)
  return true
}

export async function readStorageBytes(db: SupabaseClient): Promise<number | null> {
  const { data, error } = await db.rpc("ops_storage_bytes")
  const bytes = typeof data === "number" ? data : typeof data === "string" ? Number(data) : NaN
  if (error || !Number.isFinite(bytes)) {
    console.error("[ops] storage", error?.code || "unavailable")
    return null
  }
  return bytes
}

export async function readOpenRouterRemaining(apiKey: string): Promise<number | null> {
  const res = await fetch("https://openrouter.ai/api/v1/credits", {
    headers: { Authorization: `Bearer ${apiKey}` },
    signal: AbortSignal.timeout(10_000),
  })
  if (!res.ok) {
    console.error("[ops] openrouter", res.status)
    return null
  }
  const json = (await res.json()) as { data?: { total_credits?: number; total_usage?: number } }
  const total = json.data?.total_credits
  const used = json.data?.total_usage
  if (typeof total !== "number" || typeof used !== "number") return null
  return total - used
}

export async function runOpsHealth(db: SupabaseClient, openRouterKey: string | undefined): Promise<{ alerts: string[] }> {
  const alerts: string[] = []
  const bytes = await readStorageBytes(db)
  if (bytes != null) {
    const level = storageLevel(bytes)
    if (level) {
      const pct = Math.round((bytes / STORAGE_QUOTA_BYTES) * 100)
      const sent = await alert(
        db,
        "storage",
        level,
        `Renderspace storage ${pct}%`,
        `${bytes} bytes stored (${pct}% of ${STORAGE_QUOTA_BYTES}). Do not delete files from this alert.`
      )
      if (sent) alerts.push("storage")
    }
  }

  if (!openRouterKey) {
    const sent = await alert(db, "openrouter", "critical", "Renderspace image provider key missing", "OPENROUTER_API_KEY is not set.")
    if (sent) alerts.push("openrouter")
  } else {
    const remaining = await readOpenRouterRemaining(openRouterKey)
    const level = balanceLevel(remaining)
    if (level && remaining != null) {
      const sent = await alert(
        db,
        "openrouter",
        level,
        `Renderspace image provider balance $${remaining.toFixed(2)}`,
        `OpenRouter credits remaining about $${remaining.toFixed(2)}. Thresholds: $5, $2, $0.50.`
      )
      if (sent) alerts.push("openrouter")
    }
  }

  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
  const { data: recent } = await db
    .from("studio_render_attempts")
    .select("status")
    .gte("created_at", since)
  const rows = recent ?? []
  const failed = rows.filter((row) => row.status === "failed").length
  const { data: latest } = await db
    .from("studio_render_attempts")
    .select("status")
    .order("created_at", { ascending: false })
    .limit(3)
  const consecutive = (latest ?? []).every((row) => row.status === "failed") ? (latest ?? []).length : 0
  if (failureAlert({ failed, total: rows.length, consecutiveFailed: consecutive })) {
    const sent = await alert(
      db,
      "render-failures",
      "high",
      "Renderspace render failures",
      `${failed} of ${rows.length} studio attempts failed in the last 24 hours. Consecutive recent failures: ${consecutive}.`
    )
    if (sent) alerts.push("render-failures")
  }

  const staleBefore = new Date(Date.now() - 4 * 60 * 1000).toISOString()
  await db
    .from("studio_render_attempts")
    .update({ status: "failed", error_class: "timeout", finished_at: new Date().toISOString() })
    .eq("status", "running")
    .lt("created_at", staleBefore)

  return { alerts }
}
