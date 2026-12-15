import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { classifyStorageFailure, publicGenerateMessage, publicUploadMessage } from "./photoUpload"

describe("studio upload errors", () => {
  it("maps storage quota to a plain message and hides the vendor text", () => {
    const errorClass = classifyStorageFailure("exceed_storage_size_quota")
    const message = publicUploadMessage(errorClass)
    assert.equal(errorClass, "quota")
    assert.equal(message.includes("exceed_storage"), false)
    assert.match(message, /storage is full/i)
  })

  it("maps a row-level security failure away from the raw policy text", () => {
    const message = publicUploadMessage(classifyStorageFailure("new row violates row-level security policy"))
    assert.equal(message.includes("row-level"), false)
    assert.match(message, /didn't upload/i)
  })

  it("includes an attempt id the guest can quote", () => {
    const message = publicGenerateMessage("provider", "11111111-1111-1111-1111-111111111111")
    assert.match(message, /Attempt 11111111-1111-1111-1111-111111111111/)
    assert.equal(message.toLowerCase().includes("openrouter"), false)
  })
})
