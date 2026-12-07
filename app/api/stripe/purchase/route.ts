import { NextResponse } from "next/server"
import Stripe from "stripe"
import { createSupabaseServerClient } from "@/lib/supabase/server"
import { purchaseEventFromCheckoutSession } from "@/lib/analytics/ga4-events"

export const runtime = "nodejs"

const CHECKOUT_SESSION_RE = /^cs_[A-Za-z0-9_]+$/

function getStripe(): Stripe | null {
  const key = process.env.STRIPE_SECRET_KEY
  if (!key) return null
  return new Stripe(key, { apiVersion: "2025-10-29.clover" })
}

function stripeId(value: string | { id: string } | null | undefined): string | null {
  if (!value) return null
  if (typeof value === "string") return value
  return value.id || null
}

/**
 * Verified purchase payload for the GA4 purchase event.
 * Only the signed-in owner of a completed Checkout Session can read it.
 */
export async function GET(request: Request) {
  const sessionId = new URL(request.url).searchParams.get("session_id")?.trim() ?? ""
  if (!sessionId || sessionId.length > 255 || !CHECKOUT_SESSION_RE.test(sessionId)) {
    return NextResponse.json({ error: "invalid_session" }, { status: 400 })
  }

  const supabase = await createSupabaseServerClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 })
  }

  const stripe = getStripe()
  if (!stripe) {
    return NextResponse.json({ error: "unavailable" }, { status: 503 })
  }

  let session: Stripe.Checkout.Session
  try {
    session = await stripe.checkout.sessions.retrieve(sessionId)
  } catch {
    return NextResponse.json({ error: "not_found" }, { status: 404 })
  }

  const owner = session.metadata?.userId || session.client_reference_id
  if (!owner || owner !== user.id) {
    return NextResponse.json({ error: "not_found" }, { status: 404 })
  }

  if (session.status !== "complete") {
    return NextResponse.json({ error: "not_complete" }, { status: 409 })
  }
  if (session.payment_status !== "paid" && session.payment_status !== "no_payment_required") {
    return NextResponse.json({ error: "unpaid" }, { status: 409 })
  }

  const event = purchaseEventFromCheckoutSession(
    {
      id: session.id,
      status: session.status,
      payment_status: session.payment_status,
      amount_total: session.amount_total,
      currency: session.currency,
      metadata: session.metadata,
      client_reference_id: session.client_reference_id,
      subscription: stripeId(session.subscription),
      payment_intent: stripeId(session.payment_intent),
    },
    user.id
  )
  if (event === "forbidden") {
    return NextResponse.json({ error: "not_found" }, { status: 404 })
  }
  if (event === "not_ready") {
    return NextResponse.json({ error: "not_complete" }, { status: 409 })
  }
  if (!event) {
    return NextResponse.json({ error: "unavailable" }, { status: 422 })
  }

  return NextResponse.json(event)
}
