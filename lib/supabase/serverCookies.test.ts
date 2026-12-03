import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { cookies } from "next/headers"
import { applyServerCookieWrites } from "./serverCookies"

/** Typecheck only. Proves Next's `cookies()` store is accepted without a cast. */
async function _nextCookieStoreIsWritable(): Promise<void> {
  await applyServerCookieWrites(await cookies(), [])
}

void _nextCookieStoreIsWritable

describe("applyServerCookieWrites", () => {
  it("setAll in a Server Component context does not throw", async () => {
    const cookieStore = {
      set() {
        throw new Error("Cookies can only be modified in a Server Action or Route Handler.")
      },
    }
    await assert.doesNotReject(() =>
      applyServerCookieWrites(cookieStore, [
        { name: "sb-access-token", value: "refreshed", options: { path: "/" } },
      ])
    )
  })

  it("writes cookies when set is allowed (Server Action / Route Handler)", async () => {
    const written: { name: string; value: string }[] = []
    const cookieStore = {
      set(name: string, value: string) {
        written.push({ name, value })
      },
    }
    await applyServerCookieWrites(cookieStore, [
      { name: "sb-access-token", value: "new-access", options: { path: "/" } },
      { name: "sb-refresh-token", value: "new-refresh", options: { path: "/" } },
    ])
    assert.deepEqual(written, [
      { name: "sb-access-token", value: "new-access" },
      { name: "sb-refresh-token", value: "new-refresh" },
    ])
  })

  it("accepts a set() that returns the cookie store", async () => {
    const store = {
      set(name: string, value: string) {
        return { name, value }
      },
    }
    await applyServerCookieWrites(store, [
      { name: "sb-access-token", value: "fresh-access", options: { path: "/" } },
    ])
  })
})
