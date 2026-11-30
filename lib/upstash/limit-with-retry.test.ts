// Run: pnpm exec tsx --test lib/upstash/limit-with-retry.test.ts
import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { checkPublicApiRateLimit } from "@/lib/api/v1/rateLimit"
import { checkRateLimit, hashRateLimitIdentifier } from "@/lib/human-polish/rate-limit"
import type { RateLimitDeps } from "@/lib/upstash/limit-with-retry"

const TOKEN = "upstash-token-TESTVALUE-do-not-log"
const URL = "https://test-host.upstash.io"
const IDENTIFIER = "client-identifier-do-not-log"
const HOST = "test-host.upstash.io"

type Check = (id: string, deps: RateLimitDeps) => Promise<{ ok: boolean; unavailable?: boolean }>

const checks: Array<{ name: string; check: Check }> = [
  {
    name: "checkPublicApiRateLimit",
    check: (id, deps) => checkPublicApiRateLimit(id, deps),
  },
  {
    name: "checkRateLimit",
    check: (id, deps) => checkRateLimit("checkout", id, 20, 60_000, deps),
  },
]

function upstashFailure(hashed: string) {
  const error = new Error(
    `upstream reset ${URL} ${TOKEN} ${IDENTIFIER} ${hashed}, command was: ["EVAL","${hashed}"]`
  )
  error.name = "UpstashError"
  ;(error as Error & { status: number }).status = 401
  const cause = new Error(`getaddrinfo ENOTFOUND ${HOST}`)
  ;(cause as Error & { code: string }).code = "ENOTFOUND"
  error.cause = cause
  return error
}

function captureConsole() {
  const lines: string[] = []
  const original = { error: console.error, warn: console.warn }
  const record = (...args: unknown[]) => {
    lines.push(args.map((part) => (typeof part === "string" ? part : JSON.stringify(part))).join(" "))
  }
  console.error = record as typeof console.error
  console.warn = record as typeof console.warn
  return {
    lines,
    restore() {
      console.error = original.error
      console.warn = original.warn
    },
  }
}

function assertNoSecrets(lines: string[], hashed: string) {
  const text = lines.join("\n")
  assert.equal(text.includes(TOKEN), false)
  assert.equal(text.includes(URL), false)
  assert.equal(text.includes(HOST), false)
  assert.equal(text.includes(IDENTIFIER), false)
  assert.equal(text.includes(hashed), false)
  return text
}

describe("upstash rate limit retry", { concurrency: 1 }, () => {
  for (const { name, check } of checks) {
    it(`${name}: one failure then success returns ok:true`, async () => {
      const hashed = hashRateLimitIdentifier(IDENTIFIER)
      const slept: number[] = []
      const seen: string[] = []
      let calls = 0
      const logs = captureConsole()
      const previousUrl = process.env.UPSTASH_REDIS_REST_URL
      const previousToken = process.env.UPSTASH_REDIS_REST_TOKEN
      process.env.UPSTASH_REDIS_REST_URL = URL
      process.env.UPSTASH_REDIS_REST_TOKEN = TOKEN
      try {
        const result = await check(IDENTIFIER, {
          sleep: async (ms) => {
            slept.push(ms)
          },
          limiter: {
            async limit(id) {
              seen.push(id)
              calls += 1
              if (calls === 1) throw upstashFailure(hashed)
              return { success: true, remaining: 4, reset: Date.now() + 60_000 }
            },
          },
        })
        assert.equal(result.ok, true)
        assert.equal(result.unavailable, undefined)
        assert.deepEqual(slept, [200])
        assert.deepEqual(seen, [hashed, hashed])
        const text = assertNoSecrets(logs.lines, hashed)
        assert.match(text, /UpstashError/)
        assert.match(text, /status=401/)
        assert.match(text, /cause=ENOTFOUND/)
        assert.match(text, /upstream reset/)
      } finally {
        logs.restore()
        if (previousUrl === undefined) delete process.env.UPSTASH_REDIS_REST_URL
        else process.env.UPSTASH_REDIS_REST_URL = previousUrl
        if (previousToken === undefined) delete process.env.UPSTASH_REDIS_REST_TOKEN
        else process.env.UPSTASH_REDIS_REST_TOKEN = previousToken
      }
    })

    it(`${name}: two failures return unavailable and log the error name`, async () => {
      const hashed = hashRateLimitIdentifier(IDENTIFIER)
      const slept: number[] = []
      let calls = 0
      const logs = captureConsole()
      const previousUrl = process.env.UPSTASH_REDIS_REST_URL
      const previousToken = process.env.UPSTASH_REDIS_REST_TOKEN
      process.env.UPSTASH_REDIS_REST_URL = URL
      process.env.UPSTASH_REDIS_REST_TOKEN = TOKEN
      try {
        const result = await check(IDENTIFIER, {
          sleep: async (ms) => {
            slept.push(ms)
          },
          limiter: {
            async limit() {
              calls += 1
              throw upstashFailure(hashed)
            },
          },
        })
        assert.equal(result.ok, false)
        assert.equal(result.unavailable, true)
        assert.equal(calls, 2)
        assert.deepEqual(slept, [200])
        const text = assertNoSecrets(logs.lines, hashed)
        assert.match(text, /UpstashError/)
        assert.match(text, /status=401/)
        assert.match(text, /cause=ENOTFOUND/)
        assert.match(text, /upstream reset/)
      } finally {
        logs.restore()
        if (previousUrl === undefined) delete process.env.UPSTASH_REDIS_REST_URL
        else process.env.UPSTASH_REDIS_REST_URL = previousUrl
        if (previousToken === undefined) delete process.env.UPSTASH_REDIS_REST_TOKEN
        else process.env.UPSTASH_REDIS_REST_TOKEN = previousToken
      }
    })
  }
})
