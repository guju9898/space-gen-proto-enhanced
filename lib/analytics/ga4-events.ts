/**
 * GA4 recommended events for account creation, sign-in, and paid checkout.
 *
 * These payloads go straight to gtag. Do not run them through
 * sanitizeHumanPolishAnalyticsParams — that allow-list drops transaction ids.
 */

import { PLANS } from "@/lib/seo/facts"

export const GA4_AUTH_COOKIE = "rs_ga_auth"

/**
 * First verification writes email_confirmed_at and last_sign_in_at a few
 * milliseconds apart. A later sign-in moves only last_sign_in_at, so the
 * window stays inside a single auth request.
 */
export const NEW_ACCOUNT_WINDOW_MS = 2_000

/** Last sign-in must belong to this request, not a stale equal pair of timestamps. */
export const NEW_ACCOUNT_RECENCY_MS = 10 * 60_000

const METHOD_RE = /^[a-z0-9_]{1,32}$/
const COOKIE_RE = /^(sign_up|login):([a-z0-9_]{1,32})$/
const TRANSACTION_RE = /^[A-Za-z0-9_]{1,128}$/

export type Ga4AuthEventName = "sign_up" | "login"

export type Ga4AuthIdentity = {
  created_at?: string | null
  last_sign_in_at?: string | null
  email_confirmed_at?: string | null
  confirmed_at?: string | null
  app_metadata?: { provider?: string | null } | null
  identities?: { provider?: string | null }[] | null
}

export type Ga4AuthEvent = {
  event: Ga4AuthEventName
  method: string
}

export type Ga4PurchaseEvent = {
  transaction_id: string
  value: number
  currency: string
  items: [{ item_name: string }]
}

export function authMethodFromIdentity(user: Ga4AuthIdentity): string {
  const providers = [
    user.app_metadata?.provider,
    ...(user.identities ?? []).map((identity) => identity.provider),
  ]
  const normalized = providers
    .map((provider) => (provider ?? "").trim().toLowerCase())
    .filter((provider) => METHOD_RE.test(provider))

  if (normalized.includes("google")) return "google"
  if (normalized.includes("email")) return "email"
  return normalized[0] ?? "email"
}

/**
 * True only on the request that first confirms the account.
 * A later sign-in advances last_sign_in_at and leaves the confirmation timestamp.
 * Magic-link users are created when the email is sent, so created_at is the wrong clock.
 */
export function isNewAccountConfirmation(
  user: Ga4AuthIdentity,
  now = Date.now()
): boolean {
  const confirmedRaw = user.email_confirmed_at || user.confirmed_at
  const lastRaw = user.last_sign_in_at
  if (!confirmedRaw || !lastRaw) return false

  const confirmed = Date.parse(confirmedRaw)
  const last = Date.parse(lastRaw)
  if (!Number.isFinite(confirmed) || !Number.isFinite(last)) return false

  const delta = last - confirmed
  if (delta < -5_000 || delta > NEW_ACCOUNT_WINDOW_MS) return false
  if (Math.abs(now - last) > NEW_ACCOUNT_RECENCY_MS) return false
  return true
}

export function classifyAuthAnalytics(
  user: Ga4AuthIdentity,
  now = Date.now()
): Ga4AuthEvent {
  return {
    event: isNewAccountConfirmation(user, now) ? "sign_up" : "login",
    method: authMethodFromIdentity(user),
  }
}

export function encodeGa4AuthCookie(event: Ga4AuthEvent): string | null {
  if (event.event !== "sign_up" && event.event !== "login") return null
  if (!METHOD_RE.test(event.method)) return null
  return `${event.event}:${event.method}`
}

export function parseGa4AuthCookie(value: string): Ga4AuthEvent | null {
  const match = COOKIE_RE.exec(value.trim())
  if (!match) return null
  const event = match[1]
  if (event !== "sign_up" && event !== "login") return null
  return { event, method: match[2] }
}

/** Customer-facing plan name for the subscription checkout metadata planId. */
export function checkoutPlanItemName(planId: string | null | undefined): string | null {
  if (planId === "intro") return PLANS.starter.name
  if (planId === "professional") return PLANS.professional.name
  if (planId === "business") return PLANS.business.name
  return null
}

export function buildPurchaseEvent(input: {
  transactionId: string | null | undefined
  amountCents: number | null | undefined
  currency: string | null | undefined
  itemName: string | null | undefined
}): Ga4PurchaseEvent | null {
  const transactionId = (input.transactionId ?? "").trim()
  const itemName = (input.itemName ?? "").trim().slice(0, 100)
  const currency = (input.currency ?? "").trim().toUpperCase()
  if (!TRANSACTION_RE.test(transactionId)) return null
  if (!itemName) return null
  if (!/^[A-Z]{3}$/.test(currency)) return null
  if (typeof input.amountCents !== "number" || !Number.isFinite(input.amountCents)) return null
  if (input.amountCents < 0) return null

  return {
    transaction_id: transactionId,
    value: Number((input.amountCents / 100).toFixed(2)),
    currency,
    items: [{ item_name: itemName }],
  }
}

export type CheckoutSessionPurchaseSource = {
  id: string
  status: string | null
  payment_status: string | null
  amount_total: number | null
  currency: string | null
  metadata?: { userId?: string | null; planId?: string | null } | null
  client_reference_id?: string | null
  subscription?: string | null
  payment_intent?: string | null
}

/**
 * Owner-checked purchase payload for a Checkout Session.
 * "forbidden" and "not_ready" are not purchase events.
 */
export function purchaseEventFromCheckoutSession(
  session: CheckoutSessionPurchaseSource,
  userId: string
): Ga4PurchaseEvent | "forbidden" | "not_ready" | null {
  const owner = session.metadata?.userId || session.client_reference_id
  if (!owner || owner !== userId) return "forbidden"
  if (session.status !== "complete") return "not_ready"
  if (session.payment_status !== "paid" && session.payment_status !== "no_payment_required") {
    return "not_ready"
  }
  const itemName = checkoutPlanItemName(session.metadata?.planId) || session.metadata?.planId || null
  return buildPurchaseEvent({
    transactionId: session.subscription || session.payment_intent || session.id,
    amountCents: session.amount_total,
    currency: session.currency,
    itemName,
  })
}

export function purchaseDedupeKey(transactionId: string): string {
  return `rs_ga_purchase:${transactionId}`
}

/** Synchronous once-only claim. The second call with the same key returns false. */
export function claimOnce(
  storage: { getItem: (key: string) => string | null; setItem: (key: string, value: string) => void },
  key: string
): boolean {
  if (storage.getItem(key) === "1") return false
  storage.setItem(key, "1")
  return true
}
