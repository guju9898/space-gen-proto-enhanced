import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { deliverWithRetry, type DeliveryResult } from "@/lib/api/v1/webhooks"

describe("webhook delivery retries", () => {
  it("retries a failed delivery and stops when one succeeds", async () => {
    const waits: number[] = []
    let calls = 0
    const result = await deliverWithRetry(
      async () => {
        calls += 1
        if (calls < 3) return { ok: false, status: 500, reason: "non_2xx" }
        return { ok: true, status: 200 }
      },
      async (ms) => {
        waits.push(ms)
      }
    )
    assert.equal(result.ok, true)
    assert.equal(calls, 3)
    assert.deepEqual(waits, [2000, 8000])
  })

  it("does not retry an address that is not public", async () => {
    let calls = 0
    const blocked: DeliveryResult = { ok: false, status: null, reason: "host_not_public" }
    const result = await deliverWithRetry(async () => {
      calls += 1
      return blocked
    }, async () => undefined)
    assert.equal(calls, 1)
    assert.equal(result.reason, "host_not_public")
  })
})