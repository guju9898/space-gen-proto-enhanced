// Run: pnpm exec tsx --test lib/analytics/ga4-events.test.ts lib/analytics/gtag-client.test.ts
import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { PLANS } from "../seo/facts"
import {
  authMethodFromIdentity,
  buildPurchaseEvent,
  checkoutPlanItemName,
  claimOnce,
  classifyAuthAnalytics,
  purchaseEventFromCheckoutSession,
  encodeGa4AuthCookie,
  isNewAccountConfirmation,
  parseGa4AuthCookie,
} from "./ga4-events"

const NOW = Date.parse("2026-12-07T12:00:00.000Z")

function identity(overrides: Partial<Parameters<typeof classifyAuthAnalytics>[0]> = {}) {
  return {
    email_confirmed_at: "2026-12-07T12:00:00.000Z",
    last_sign_in_at: "2026-12-07T12:00:00.000Z",
    app_metadata: { provider: "email" },
    identities: [{ provider: "email" }],
    ...overrides,
  }
}

describe("auth analytics classification", () => {
  it("treats a first email confirmation as sign_up with method email", () => {
    const event = classifyAuthAnalytics(identity(), NOW)
    assert.deepEqual(event, { event: "sign_up", method: "email" })
    assert.equal(encodeGa4AuthCookie(event), "sign_up:email")
  })

  it("treats google's first confirmation as sign_up with method google", () => {
    const event = classifyAuthAnalytics(
      identity({
        app_metadata: { provider: "google" },
        identities: [{ provider: "google" }],
      }),
      NOW
    )
    assert.deepEqual(event, { event: "sign_up", method: "google" })
  })

  it("does not treat a sign-in a few seconds later as sign_up", () => {
    const event = classifyAuthAnalytics(
      identity({
        email_confirmed_at: "2026-12-07T12:00:00.000Z",
        last_sign_in_at: "2026-12-07T12:00:10.000Z",
      }),
      Date.parse("2026-12-07T12:00:10.000Z")
    )
    assert.equal(event.event, "login")
  })

  it("does not treat a later sign-in as sign_up", () => {
    const event = classifyAuthAnalytics(
      identity({
        email_confirmed_at: "2026-12-01T12:00:00.000Z",
        last_sign_in_at: "2026-12-07T12:00:00.000Z",
      }),
      NOW
    )
    assert.equal(event.event, "login")
    assert.equal(event.method, "email")
    assert.equal(isNewAccountConfirmation(identity({
      email_confirmed_at: "2026-12-01T12:00:00.000Z",
      last_sign_in_at: "2026-12-07T12:00:00.000Z",
    }), NOW), false)
  })

  it("does not treat an unconfirmed or stale session as a new account", () => {
    assert.equal(
      isNewAccountConfirmation(identity({ email_confirmed_at: null, confirmed_at: null }), NOW),
      false
    )
    assert.equal(
      classifyAuthAnalytics(
        identity({
          email_confirmed_at: "2026-11-01T12:00:00.000Z",
          last_sign_in_at: "2026-11-01T12:00:00.000Z",
        }),
        NOW
      ).event,
      "login"
    )
  })

  it("prefers google when an email identity is also present", () => {
    assert.equal(
      authMethodFromIdentity({
        app_metadata: { provider: "email" },
        identities: [{ provider: "email" }, { provider: "google" }],
      }),
      "google"
    )
  })

  it("round-trips only sign_up and login cookies", () => {
    assert.deepEqual(parseGa4AuthCookie("sign_up:email"), { event: "sign_up", method: "email" })
    assert.deepEqual(parseGa4AuthCookie("login:google"), { event: "login", method: "google" })
    assert.equal(parseGa4AuthCookie("page_view:email"), null)
    assert.equal(parseGa4AuthCookie("sign_up:Email"), null)
    assert.equal(parseGa4AuthCookie("sign_up:"), null)
    assert.equal(encodeGa4AuthCookie({ event: "sign_up", method: "not a method" }), null)
  })
})

describe("purchase payload", () => {
  it("uses the customer-facing plan names", () => {
    assert.equal(checkoutPlanItemName("intro"), PLANS.starter.name)
    assert.equal(checkoutPlanItemName("professional"), "Professional")
    assert.equal(checkoutPlanItemName("business"), "Business")
    assert.equal(checkoutPlanItemName("enterprise"), null)
  })

  it("builds one USD purchase from Stripe cents", () => {
    assert.deepEqual(
      buildPurchaseEvent({
        transactionId: "sub_123ABC",
        amountCents: 1999,
        currency: "usd",
        itemName: "First Job Test",
      }),
      {
        transaction_id: "sub_123ABC",
        value: 19.99,
        currency: "USD",
        items: [{ item_name: "First Job Test" }],
      }
    )
  })

  it("returns the purchase once for the session owner and nothing for anyone else", () => {
    const session = {
      id: "cs_test_123",
      status: "complete",
      payment_status: "paid",
      amount_total: 9900,
      currency: "usd",
      metadata: { userId: "user_1", planId: "professional" },
      client_reference_id: "user_1",
      subscription: "sub_123",
      payment_intent: "pi_123",
    }
    assert.deepEqual(purchaseEventFromCheckoutSession(session, "user_1"), {
      transaction_id: "sub_123",
      value: 99,
      currency: "USD",
      items: [{ item_name: "Professional" }],
    })
    assert.equal(purchaseEventFromCheckoutSession(session, "user_2"), "forbidden")
    assert.equal(
      purchaseEventFromCheckoutSession({ ...session, status: "open", payment_status: "unpaid" }, "user_1"),
      "not_ready"
    )
  })

  it("rejects a missing transaction, a negative amount, and a bad currency", () => {
    assert.equal(
      buildPurchaseEvent({
        transactionId: "",
        amountCents: 9900,
        currency: "usd",
        itemName: "Professional",
      }),
      null
    )
    assert.equal(
      buildPurchaseEvent({
        transactionId: "pi_123",
        amountCents: -1,
        currency: "usd",
        itemName: "Professional",
      }),
      null
    )
    assert.equal(
      buildPurchaseEvent({
        transactionId: "pi_123",
        amountCents: 9900,
        currency: "us",
        itemName: "Professional",
      }),
      null
    )
  })
})

describe("purchase dedupe", () => {
  it("claims a transaction once", () => {
    const saved = new Map<string, string>()
    const storage = {
      getItem: (key: string) => saved.get(key) ?? null,
      setItem: (key: string, value: string) => {
        saved.set(key, value)
      },
    }
    assert.equal(claimOnce(storage, "rs_ga_purchase:sub_1"), true)
    assert.equal(claimOnce(storage, "rs_ga_purchase:sub_1"), false)
    assert.equal(claimOnce(storage, "rs_ga_purchase:sub_2"), true)
  })
})
