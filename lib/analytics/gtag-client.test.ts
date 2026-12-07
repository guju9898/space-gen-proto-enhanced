// Run: pnpm exec tsx --test lib/analytics/gtag-client.test.ts
import assert from "node:assert/strict"
import { afterEach, describe, it } from "node:test"
import { emitGa4AuthEvent, emitPurchaseOnce, resetGa4PurchaseClaimsForTests } from "./gtag-client"

type Hit = { name: string; params: Record<string, unknown> }

function installBrowser() {
  const hits: Hit[] = []
  const saved = new Map<string, string>()
  const win = {
    dataLayer: [] as unknown[],
    gtag: (kind: string, name: string, params: Record<string, unknown>) => {
      if (kind === "event") hits.push({ name, params })
    },
    localStorage: {
      getItem: (key: string) => saved.get(key) ?? null,
      setItem: (key: string, value: string) => {
        saved.set(key, value)
      },
    },
  }
  ;(globalThis as { window?: unknown }).window = win
  return { hits, saved }
}

afterEach(() => {
  resetGa4PurchaseClaimsForTests()
  delete (globalThis as { window?: unknown }).window
})

describe("gtag client", () => {
  it("sends sign_up and login with a method and no other params", () => {
    const { hits } = installBrowser()
    emitGa4AuthEvent({ event: "sign_up", method: "email" })
    emitGa4AuthEvent({ event: "login", method: "google" })
    assert.deepEqual(hits, [
      { name: "sign_up", params: { method: "email" } },
      { name: "login", params: { method: "google" } },
    ])
  })

  it("sends purchase once per transaction id, including a second call on refresh", () => {
    const { hits, saved } = installBrowser()
    const purchase = {
      transaction_id: "sub_test_1",
      value: 99,
      currency: "USD",
      items: [{ item_name: "Professional" }] as [{ item_name: string }],
    }
    assert.equal(emitPurchaseOnce(purchase), true)
    assert.equal(emitPurchaseOnce(purchase), false)
    assert.equal(hits.length, 1)
    assert.equal(hits[0].name, "purchase")
    assert.equal(hits[0].params.transaction_id, "sub_test_1")
    assert.equal(hits[0].params.value, 99)
    assert.equal(hits[0].params.currency, "USD")

    resetGa4PurchaseClaimsForTests()
    assert.equal(saved.get("rs_ga_purchase:sub_test_1"), "1")
    assert.equal(emitPurchaseOnce(purchase), false)
    assert.equal(hits.length, 1)
  })
})
