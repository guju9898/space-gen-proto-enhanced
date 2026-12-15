import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { detectAuthMethod, isNewUser } from "./ga4"

describe("GA4 auth method detection", () => {
  it("detects google provider", () => {
    assert.equal(
      detectAuthMethod({ identities: [{ provider: "google" }] }),
      "google"
    )
  })

  it("detects email provider", () => {
    assert.equal(
      detectAuthMethod({ identities: [{ provider: "email" }] }),
      "email"
    )
  })

  it("returns email when no identities", () => {
    assert.equal(detectAuthMethod({ identities: [] }), "email")
    assert.equal(detectAuthMethod({ identities: undefined }), "email")
    assert.equal(detectAuthMethod(null), "email")
  })

  it("returns raw provider for unknown providers", () => {
    assert.equal(
      detectAuthMethod({ identities: [{ provider: "apple" }] }),
      "apple"
    )
  })
})

describe("GA4 new user detection", () => {
  it("returns true for user created within 60 seconds", () => {
    const now = new Date()
    assert.equal(isNewUser(now.toISOString()), true)
  })

  it("returns false for user created over 60 seconds ago", () => {
    const twoMinutesAgo = new Date(Date.now() - 2 * 60 * 1000)
    assert.equal(isNewUser(twoMinutesAgo.toISOString()), false)
  })

  it("returns false for undefined created_at", () => {
    assert.equal(isNewUser(undefined), false)
  })

  it("returns false for empty string", () => {
    assert.equal(isNewUser(""), false)
  })
})
