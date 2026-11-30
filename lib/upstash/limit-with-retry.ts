/**
 * One retry around `limiter.limit()`.
 *
 * On failure, wait ~200ms and try once more. If the retry throws, fail closed.
 * Callers log only the sanitized error: name, message, and — for an Upstash
 * error — HTTP status. The Redis URL, token, API key, and client identifier
 * are removed before anything is logged.
 */

export const RATE_LIMIT_RETRY_DELAY_MS = 200

export type LimitCallResult = {
  success: boolean
  remaining: number
  reset: number
}

export type RateLimiter = {
  limit: (id: string) => Promise<LimitCallResult>
}

/** Test seam. Production callers omit this and use the shared Redis limiter. */
export type RateLimitDeps = {
  limiter: RateLimiter
  sleep?: (ms: number) => Promise<void>
}

export type SafeRateLimitError = {
  name: string
  message: string
  /** Present only when `error` is an Upstash error with a numeric HTTP status. */
  status?: number
  /** Node/undici errno such as ENOTFOUND. Never a hostname. */
  causeCode?: string
}

const UPSTASH_ERROR_NAMES = new Set(["UpstashError", "UpstashJSONParseError"])

/** Identifiers plus the live Redis URL and token, for redaction at log time. */
export function rateLimitSecrets(identifiers: readonly string[]): string[] {
  return [
    ...identifiers,
    process.env.UPSTASH_REDIS_REST_URL ?? "",
    process.env.UPSTASH_REDIS_REST_TOKEN ?? "",
  ]
}

/** Name, redacted message, and Upstash HTTP status. Never the raw thrown value. */
export function describeRateLimitError(
  error: unknown,
  secrets: readonly string[]
): SafeRateLimitError {
  const rawName = error instanceof Error && error.name ? error.name : "Error"
  const rawMessage =
    error instanceof Error && typeof error.message === "string" ? error.message : "unknown error"
  const name = redactSecrets(rawName, secrets).slice(0, 80) || "Error"
  const causeCode = readCauseCode(error)
  const message = redactSecrets(rawMessage, secrets).replace(/[\r\n]+/g, " ").slice(0, 160)
  const status = upstashStatus(error)
  const described: SafeRateLimitError = { name, message }
  if (status != null) described.status = status
  if (causeCode) described.causeCode = causeCode
  return described
}

export async function limitWithRetry(
  limiter: RateLimiter,
  id: string,
  options: {
    secrets: readonly string[]
    sleep?: (ms: number) => Promise<void>
    onError: (info: SafeRateLimitError, attempt: 1 | 2) => void
  }
): Promise<{ ok: true; result: LimitCallResult } | { ok: false; unavailable: true }> {
  const sleep = options.sleep ?? defaultSleep
  try {
    return { ok: true, result: await limiter.limit(id) }
  } catch (first) {
    options.onError(describeRateLimitError(first, options.secrets), 1)
    await sleep(RATE_LIMIT_RETRY_DELAY_MS)
    try {
      return { ok: true, result: await limiter.limit(id) }
    } catch (second) {
      options.onError(describeRateLimitError(second, options.secrets), 2)
      return { ok: false, unavailable: true }
    }
  }
}

export function formatRateLimitFailure(info: SafeRateLimitError, action: string): string {
  const status = info.status != null ? ` status=${info.status}` : ""
  const cause = info.causeCode ? ` cause=${info.causeCode}` : ""
  return `${action} (${info.name}${status}${cause}): ${info.message}`
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/** Errno-style cause codes only. Cause messages often contain the Redis hostname. */
function readCauseCode(error: unknown): string | undefined {
  if (!error || typeof error !== "object" || !("cause" in error)) return undefined
  const cause = (error as { cause?: unknown }).cause
  if (!cause || typeof cause !== "object" || !("code" in cause)) return undefined
  const code = (cause as { code?: unknown }).code
  if (typeof code !== "string" || !/^[A-Z][A-Z0-9_]{1,32}$/.test(code)) return undefined
  return code
}

function upstashStatus(error: unknown): number | undefined {
  if (!error || typeof error !== "object") return undefined
  const name =
    "name" in error && typeof (error as { name?: unknown }).name === "string"
      ? (error as { name: string }).name
      : ""
  if (!UPSTASH_ERROR_NAMES.has(name)) return undefined
  const status = (error as { status?: unknown }).status
  return typeof status === "number" && Number.isFinite(status) ? status : undefined
}

function redactSecrets(text: string, secrets: readonly string[]): string {
  let out = text
  for (const secret of expandSecrets(secrets)) {
    if (out.includes(secret)) out = out.split(secret).join("[redacted]")
  }
  return out.replace(/https?:\/\/[^\s"'<>]*upstash\.io[^\s"'<>]*/gi, "[redacted]")
}

function expandSecrets(secrets: readonly string[]): string[] {
  const needles: string[] = []
  for (const secret of secrets) {
    if (typeof secret !== "string") continue
    const trimmed = secret.trim()
    if (trimmed.length < 4) continue
    needles.push(trimmed)
    try {
      const encoded = encodeURIComponent(trimmed)
      if (encoded !== trimmed && encoded.length >= 4) needles.push(encoded)
    } catch {
      // ignore malformed secrets
    }
    if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
      try {
        const host = new URL(trimmed).host
        if (host.length >= 4) needles.push(host)
      } catch {
        // not a URL
      }
    }
  }
  return [...new Set(needles)].sort((a, b) => b.length - a.length)
}
