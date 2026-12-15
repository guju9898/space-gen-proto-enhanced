"use client"

/**
 * GA4 standard events for Renderspace.
 *
 * Property: G-95W8Z5DE2P
 *
 * This module fires standard GA4 events:
 * - sign_up: fired once per new account creation
 * - login: fired on successful sign-in (optional)
 * - purchase: fired once per successful payment
 *
 * Guards against double-firing using localStorage (sign_up, login) and
 * sessionStorage (purchase). The existing event helpers remain untouched.
 */

declare global {
  interface Window {
    gtag?: (...args: unknown[]) => void
  }
}

function isGtagReady(): boolean {
  return typeof window !== "undefined" && typeof window.gtag === "function"
}

/**
 * Detect the auth method from Supabase user identities.
 * Returns 'google', 'email', or the raw provider string.
 */
export function detectAuthMethod(
  user: { identities?: Array<{ provider?: string }> } | null
): string {
  const provider = user?.identities?.[0]?.provider
  if (!provider) return "email"
  if (provider === "google") return "google"
  if (provider === "email") return "email"
  return provider
}

/**
 * Check if sign_up has already been sent for this user.
 * Uses localStorage to persist across sessions.
 */
function hasSignUpBeenSent(userId: string): boolean {
  if (typeof localStorage === "undefined") return false
  return localStorage.getItem(`ga4_signup_sent_${userId}`) === "1"
}

/**
 * Mark sign_up as sent for this user.
 */
function markSignUpSent(userId: string): void {
  if (typeof localStorage === "undefined") return
  localStorage.setItem(`ga4_signup_sent_${userId}`, "1")
}

/**
 * Check if login has already been sent for this session.
 * Uses sessionStorage to allow one login event per browser session.
 */
function hasLoginBeenSent(): boolean {
  if (typeof sessionStorage === "undefined") return false
  return sessionStorage.getItem("ga4_login_sent") === "1"
}

/**
 * Mark login as sent for this session.
 */
function markLoginSent(): void {
  if (typeof sessionStorage === "undefined") return
  sessionStorage.setItem("ga4_login_sent", "1")
}

/**
 * Fire GA4 sign_up event. Only fires once per user (ever).
 *
 * @param userId - Supabase user ID for deduplication
 * @param method - Auth method (email, google, etc.)
 * @returns true if event was fired, false if skipped (already sent or gtag not ready)
 */
export function trackSignUp(userId: string, method: string): boolean {
  if (!isGtagReady()) return false
  if (hasSignUpBeenSent(userId)) return false

  window.gtag!("event", "sign_up", { method })
  markSignUpSent(userId)
  return true
}

/**
 * Fire GA4 login event. Fires once per browser session.
 *
 * @param method - Auth method (email, google, etc.)
 * @returns true if event was fired, false if skipped
 */
export function trackLogin(method: string): boolean {
  if (!isGtagReady()) return false
  if (hasLoginBeenSent()) return false

  window.gtag!("event", "login", { method })
  markLoginSent()
  return true
}

export type PurchaseParams = {
  transaction_id: string
  value: number
  currency: "USD"
  items: Array<{ item_name: string }>
}

/**
 * Check if purchase event has already been sent for this checkout session.
 * Key is based on the billing=success URL param and transaction_id.
 */
function hasPurchaseBeenSent(transactionId: string): boolean {
  if (typeof sessionStorage === "undefined") return false
  return sessionStorage.getItem(`ga4_purchase_sent_${transactionId}`) === "1"
}

/**
 * Mark purchase as sent for this transaction.
 */
function markPurchaseSent(transactionId: string): void {
  if (typeof sessionStorage === "undefined") return
  sessionStorage.setItem(`ga4_purchase_sent_${transactionId}`, "1")
}

/**
 * Fire GA4 purchase event. Only fires once per transaction.
 *
 * @param params - Standard GA4 purchase parameters
 * @returns true if event was fired, false if skipped
 */
export function trackPurchase(params: PurchaseParams): boolean {
  if (!isGtagReady()) return false
  if (hasPurchaseBeenSent(params.transaction_id)) return false

  window.gtag!("event", "purchase", {
    transaction_id: params.transaction_id,
    value: params.value,
    currency: params.currency,
    items: params.items,
  })
  markPurchaseSent(params.transaction_id)
  return true
}

/**
 * Check if a user was just created (within the last 60 seconds).
 * Used to distinguish new signups from logins.
 */
export function isNewUser(createdAt: string | undefined): boolean {
  if (!createdAt) return false
  const created = new Date(createdAt).getTime()
  const now = Date.now()
  const sixtySeconds = 60 * 1000
  return now - created < sixtySeconds
}
