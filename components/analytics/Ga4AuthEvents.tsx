"use client"

import { useEffect } from "react"
import { GA4_AUTH_COOKIE, parseGa4AuthCookie } from "@/lib/analytics/ga4-events"
import { emitGa4AuthEvent } from "@/lib/analytics/gtag-client"

function readCookie(name: string): string | null {
  const prefix = `${name}=`
  for (const part of document.cookie.split("; ")) {
    if (part.startsWith(prefix)) {
      try {
        return decodeURIComponent(part.slice(prefix.length))
      } catch {
        return part.slice(prefix.length)
      }
    }
  }
  return null
}

function eraseCookie(name: string) {
  document.cookie = `${name}=; Path=/; Max-Age=0; SameSite=Lax`
}

const consumedAuthCookies = new Set<string>()

/**
 * Consumes the one-shot auth cookie set by the auth callback.
 * The cookie is deleted synchronously, so a refresh, a second effect, or a
 * later page load cannot fire sign_up or login again.
 */
export function Ga4AuthEvents() {
  useEffect(() => {
    const raw = readCookie(GA4_AUTH_COOKIE)
    if (!raw) return
    eraseCookie(GA4_AUTH_COOKIE)
    if (consumedAuthCookies.has(raw)) return
    consumedAuthCookies.add(raw)
    const parsed = parseGa4AuthCookie(raw)
    if (!parsed) return
    emitGa4AuthEvent(parsed)
  }, [])

  return null
}
