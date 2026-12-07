import {
  claimOnce,
  purchaseDedupeKey,
  type Ga4AuthEvent,
  type Ga4PurchaseEvent,
} from "@/lib/analytics/ga4-events"

const purchaseClaims = new Set<string>()

type GtagWindow = Window & {
  gtag?: (...args: unknown[]) => void
  dataLayer?: unknown[]
}

function browserWindow(): GtagWindow | null {
  if (typeof window === "undefined") return null
  return window as GtagWindow
}

function sendGtag(eventName: string, params: Record<string, unknown>) {
  const win = browserWindow()
  if (!win) return
  win.dataLayer = win.dataLayer || []
  if (typeof win.gtag !== "function") {
    win.gtag = function gtag() {
      // Matches the snippet in app/layout.tsx so queued hits flush when gtag.js loads.
      win.dataLayer!.push(arguments)
    }
  }
  win.gtag("event", eventName, params)
}

export function emitGa4AuthEvent(event: Ga4AuthEvent): void {
  sendGtag(event.event, { method: event.method })
}

/**
 * Fire purchase at most once per transaction id for this browser.
 * localStorage survives a refresh of the success page; the in-memory set
 * blocks a second effect on the same load.
 */
export function emitPurchaseOnce(event: Ga4PurchaseEvent): boolean {
  const win = browserWindow()
  if (!win) return false
  if (purchaseClaims.has(event.transaction_id)) return false

  try {
    const claimed = claimOnce(win.localStorage, purchaseDedupeKey(event.transaction_id))
    if (!claimed) {
      purchaseClaims.add(event.transaction_id)
      return false
    }
  } catch {
    // Storage can throw in private mode. The in-memory set still blocks this load.
  }

  purchaseClaims.add(event.transaction_id)
  sendGtag("purchase", {
    transaction_id: event.transaction_id,
    value: event.value,
    currency: event.currency,
    items: event.items,
  })
  return true
}

export function resetGa4PurchaseClaimsForTests(): void {
  purchaseClaims.clear()
}
