/**
 * Check Upstash Redis from this machine.
 *
 * Reads UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN (shell env, then
 * .env.local / .env). Runs PING and one ratelimit against a throwaway key.
 *
 * Prints `OK`, or the error name, HTTP status, and cause code (for example
 * ENOTFOUND). Never prints the URL, token, hostname, or key.
 *
 * Run: pnpm check:upstash
 */

import { randomUUID } from "node:crypto"
import { existsSync, readFileSync } from "node:fs"
import { resolve } from "node:path"
import { Ratelimit } from "@upstash/ratelimit"
import { Redis } from "@upstash/redis"
import { describeRateLimitError } from "../lib/upstash/limit-with-retry"

function loadEnvFile(filename: string) {
  const path = resolve(process.cwd(), filename)
  if (!existsSync(path)) return
  const text = readFileSync(path, "utf8")
  for (const line of text.split(/\r?\n/)) {
    let trimmed = line.trim()
    if (!trimmed || trimmed.startsWith("#")) continue
    if (trimmed.startsWith("export ")) trimmed = trimmed.slice(7).trim()
    const eq = trimmed.indexOf("=")
    if (eq <= 0) continue
    const key = trimmed.slice(0, eq).trim()
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue
    if (process.env[key]) continue
    let value = trimmed.slice(eq + 1).trim()
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1)
    }
    process.env[key] = value
  }
}

function report(error: unknown): never {
  const info = describeRateLimitError(error, [
    process.env.UPSTASH_REDIS_REST_URL ?? "",
    process.env.UPSTASH_REDIS_REST_TOKEN ?? "",
  ])
  const status = info.status != null ? ` status=${info.status}` : ""
  const cause = info.causeCode ? ` cause=${info.causeCode}` : ""
  console.error(`${info.name}${status}${cause}`)
  process.exit(1)
}

async function main() {
  loadEnvFile(".env.local")
  loadEnvFile(".env")

  const url = process.env.UPSTASH_REDIS_REST_URL
  const token = process.env.UPSTASH_REDIS_REST_TOKEN
  if (!url || !token) {
    console.error("MissingEnv")
    process.exit(1)
  }

  const redis = new Redis({ url, token })
  await redis.ping()

  const limiter = new Ratelimit({
    redis,
    limiter: Ratelimit.slidingWindow(10, "60 s"),
    prefix: "diag:check-upstash",
    analytics: false,
  })
  await limiter.limit(`throwaway:${randomUUID()}`)
  console.log("OK")
}

main().catch(report)
