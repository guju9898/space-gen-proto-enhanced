/**
 * Rate limiting for public `/api/v1/*` routes (60 req/min per API key).
 *
 * Production is fail-closed:
 * - Missing Upstash URL/token → configurationError (auth maps to 503)
 * - Missing UPSTASH_RATELIMIT_PREFIX in production → configurationError
 * - Upstash request errors → retry once after 200ms, then 503 (no in-memory bypass).
 *   Logs include the error name, a redacted message, and the Upstash HTTP status.
 *
 * Preview/development may fall back to in-memory limits when Upstash is unset.
 * Identifiers are hashed before Redis/memory keys; never log raw API keys.
 */

import { Ratelimit } from "@upstash/ratelimit"
import { Redis } from "@upstash/redis"
import {
  hashRateLimitIdentifier,
  resolveDeployEnvironment,
  resolveRateLimitPrefix,
  type RateLimitResult,
} from "@/lib/human-polish/rate-limit"
import { logPublicApiEvent } from "@/lib/api/v1/observability"
import {
  formatRateLimitFailure,
  limitWithRetry,
  rateLimitSecrets,
  type RateLimitDeps,
  type RateLimiter,
  type SafeRateLimitError,
} from "@/lib/upstash/limit-with-retry"

export const PUBLIC_API_RATE_LIMIT = 60
export const PUBLIC_API_RATE_WINDOW_MS = 60_000

const REDIS_URL = process.env.UPSTASH_REDIS_REST_URL
const REDIS_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN
const upstashConfigured = Boolean(REDIS_URL && REDIS_TOKEN)

let redis: Redis | null = null
if (upstashConfigured) {
  redis = new Redis({ url: REDIS_URL as string, token: REDIS_TOKEN as string })
}

/** `unavailable`: Upstash is configured but the check failed (outage) — deny with 503, never bypass. */
export type PublicApiRateLimitResult = RateLimitResult & { unavailable?: boolean }

const limiters = new Map<string, Ratelimit>()

function limiterFor(prefix: string, feature: string, limit: number, windowMs: number): Ratelimit | null {
  if (!redis) return null
  const key = `${prefix}:${feature}:${limit}:${windowMs}`
  let existing = limiters.get(key)
  if (!existing) {
    existing = new Ratelimit({
      redis,
      limiter: Ratelimit.slidingWindow(limit, `${Math.ceil(windowMs / 1000)} s`),
      prefix: `${prefix}:public-api:${feature}`,
    })
    limiters.set(key, existing)
  }
  return existing
}

const memoryHits = new Map<string, number[]>()

function memoryLimit(id: string, limit: number, windowMs: number): RateLimitResult {
  const now = Date.now()
  const windowStart = now - windowMs
  const hits = (memoryHits.get(id) || []).filter((t) => t > windowStart)
  if (hits.length >= limit) {
    const retryAfterSeconds = Math.max(1, Math.ceil((hits[0] + windowMs - now) / 1000))
    return { ok: false, remaining: 0, retryAfterSeconds }
  }
  hits.push(now)
  memoryHits.set(id, hits)
  return { ok: true, remaining: Math.max(0, limit - hits.length), retryAfterSeconds: 0 }
}

function logPublicLimitError(info: SafeRateLimitError, attempt: 1 | 2) {
  logPublicApiEvent({
    level: attempt === 1 ? "warn" : "error",
    route: "/api/v1/*",
    status: 503,
    code: "rate_limit_unavailable",
    message: formatRateLimitFailure(
      info,
      attempt === 1
        ? "upstash rate limit check failed; retrying"
        : "upstash rate limit check failed; denying request"
    ),
  })
}

async function finishPublicLimit(
  limiter: RateLimiter,
  hashed: string,
  secrets: string[],
  sleep?: (ms: number) => Promise<void>
): Promise<PublicApiRateLimitResult> {
  const outcome = await limitWithRetry(limiter, hashed, {
    secrets,
    sleep,
    onError: logPublicLimitError,
  })
  if (!outcome.ok) {
    return { ok: false, remaining: 0, retryAfterSeconds: 30, unavailable: true }
  }
  const result = outcome.result
  const limited = !result.success
  const retryAfterSeconds = limited
    ? Math.max(1, Math.ceil((result.reset - Date.now()) / 1000))
    : 0
  if (limited) {
    logPublicApiEvent({
      level: "warn",
      route: "/api/v1/*",
      status: 429,
      code: "rate_limited",
      message: "public api rate limit exceeded",
    })
  }
  return {
    ok: result.success,
    remaining: result.remaining,
    retryAfterSeconds,
  }
}

/** 60 requests / minute per API key (generate counts too). Production: fail-closed without Upstash. */
export async function checkPublicApiRateLimit(
  apiKeyId: string,
  deps?: RateLimitDeps
): Promise<PublicApiRateLimitResult> {
  const hashed = hashRateLimitIdentifier(apiKeyId)
  if (deps?.limiter) {
    return finishPublicLimit(deps.limiter, hashed, rateLimitSecrets([apiKeyId, hashed]), deps.sleep)
  }

  const prefixResult = resolveRateLimitPrefix()
  const env = resolveDeployEnvironment()

  if (!prefixResult.ok) {
    // Production must set UPSTASH_RATELIMIT_PREFIX explicitly — no inferred fallback.
    if (env === "production") {
      return { ok: false, remaining: 0, retryAfterSeconds: 60, configurationError: true }
    }
  }

  const prefix = prefixResult.ok ? prefixResult.prefix : `api:${env}`
  const limit = PUBLIC_API_RATE_LIMIT
  const windowMs = PUBLIC_API_RATE_WINDOW_MS

  if (!upstashConfigured) {
    // Fail closed in production: never serve unlimited traffic without Redis.
    if (env === "production") {
      return { ok: false, remaining: 0, retryAfterSeconds: 60, configurationError: true }
    }
    return memoryLimit(`${prefix}:${hashed}`, limit, windowMs)
  }

  const limiter = limiterFor(prefix, "v1", limit, windowMs)
  if (!limiter) {
    return { ok: false, remaining: 0, retryAfterSeconds: 60, configurationError: true }
  }

  // Retry once, then fail closed. The log carries the Upstash error name, not the key.
  return finishPublicLimit(limiter, hashed, rateLimitSecrets([apiKeyId, hashed]))
}

export function rateLimitHeaders(result: RateLimitResult): HeadersInit {
  // When allowed, approximate window end; when limited, use Retry-After seconds.
  const secondsUntilReset = result.ok
    ? Math.ceil(PUBLIC_API_RATE_WINDOW_MS / 1000)
    : Math.max(1, result.retryAfterSeconds || 60)
  const resetUnix = Math.floor(Date.now() / 1000) + secondsUntilReset
  return {
    "X-RateLimit-Limit": String(PUBLIC_API_RATE_LIMIT),
    "X-RateLimit-Remaining": String(Math.max(0, result.remaining)),
    "X-RateLimit-Reset": String(resetUnix),
    ...(result.ok ? {} : { "Retry-After": String(result.retryAfterSeconds || 60) }),
  }
}
