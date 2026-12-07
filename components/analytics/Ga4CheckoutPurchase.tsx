"use client"

import { useEffect } from "react"
import { useSearchParams } from "next/navigation"
import { buildPurchaseEvent } from "@/lib/analytics/ga4-events"
import { emitPurchaseOnce } from "@/lib/analytics/gtag-client"

const CHECKOUT_SESSION_RE = /^cs_[A-Za-z0-9_]+$/

/**
 * Subscription checkout returns to /studio?billing=success&session_id=cs_...
 * The session is verified server-side before any purchase hit is sent.
 */
export function Ga4CheckoutPurchase() {
  const searchParams = useSearchParams()
  const billing = searchParams?.get("billing")
  const sessionId = searchParams?.get("session_id")

  useEffect(() => {
    if (billing !== "success" || !sessionId || !CHECKOUT_SESSION_RE.test(sessionId)) return
    if (sessionId.length > 255) return

    let cancelled = false

    ;(async () => {
      try {
        const response = await fetch(
          `/api/stripe/purchase?session_id=${encodeURIComponent(sessionId)}`,
          { credentials: "same-origin" }
        )
        if (!response.ok || cancelled) return
        const body = (await response.json()) as {
          transaction_id?: string
          value?: number
          currency?: string
          items?: { item_name?: string }[]
        }
        if (cancelled) return
        const event = buildPurchaseEvent({
          transactionId: body.transaction_id,
          amountCents: typeof body.value === "number" ? Math.round(body.value * 100) : null,
          currency: body.currency,
          itemName: body.items?.[0]?.item_name,
        })
        if (!event || cancelled) return
        emitPurchaseOnce(event)
      } catch {
        // A failed confirmation must not invent a purchase hit. The next load can retry.
      }
    })()

    return () => {
      cancelled = true
    }
  }, [billing, sessionId])

  return null
}
