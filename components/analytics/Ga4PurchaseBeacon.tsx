"use client"

import { useEffect } from "react"
import type { Ga4PurchaseEvent } from "@/lib/analytics/ga4-events"
import { emitPurchaseOnce } from "@/lib/analytics/gtag-client"

/**
 * Fires the GA4 purchase event once for a server-verified payment.
 * A refresh finds the transaction id already claimed in localStorage.
 */
export function Ga4PurchaseBeacon({
  transactionId,
  value,
  currency,
  itemName,
}: {
  transactionId: string
  value: number
  currency: string
  itemName: string
}) {
  useEffect(() => {
    const event: Ga4PurchaseEvent = {
      transaction_id: transactionId,
      value,
      currency,
      items: [{ item_name: itemName }],
    }
    emitPurchaseOnce(event)
  }, [transactionId, value, currency, itemName])

  return null
}
