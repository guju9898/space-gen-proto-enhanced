import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { balanceLevel, failureAlert, storageLevel, STORAGE_QUOTA_BYTES } from "./health"

describe("ops health thresholds", () => {
  it("warns at 70, 85 and 95 percent of storage", () => {
    assert.equal(storageLevel(STORAGE_QUOTA_BYTES * 0.69), null)
    assert.equal(storageLevel(STORAGE_QUOTA_BYTES * 0.7), "warning")
    assert.equal(storageLevel(STORAGE_QUOTA_BYTES * 0.85), "high")
    assert.equal(storageLevel(STORAGE_QUOTA_BYTES * 0.95), "critical")
  })

  it("flags a low provider balance", () => {
    assert.equal(balanceLevel(6), null)
    assert.equal(balanceLevel(5), "warning")
    assert.equal(balanceLevel(2), "high")
    assert.equal(balanceLevel(0.5), "critical")
  })

  it("flags an hourly failure rate or three consecutive failures", () => {
    assert.equal(failureAlert({ failed: 1, total: 20, consecutiveFailed: 1 }), false)
    assert.equal(failureAlert({ failed: 3, total: 20, consecutiveFailed: 1 }), true)
    assert.equal(failureAlert({ failed: 0, total: 0, consecutiveFailed: 3 }), true)
  })
})
