import { createServerClient } from "@supabase/ssr"
import type { SupabaseClient } from "@supabase/supabase-js"
import { cookies } from "next/headers"
import { applyServerCookieWrites, type CookieToSet } from "@/lib/supabase/serverCookies"

/** Test-only stand-in. Production callers never set this. */
let serverClientForTests: SupabaseClient | null = null

export function setSupabaseServerClientForTests(client: SupabaseClient | null) {
  serverClientForTests = client
}

/**
 * SERVER-SIDE SUPABASE CLIENT (FOR API ROUTES, SERVER ACTIONS & SERVER COMPONENTS)
 *
 * Persists auth cookies for Next.js 16 App Router using getAll/setAll only.
 * Cookie writes are best-effort in Server Components (see applyServerCookieWrites);
 * proxy.ts refreshes expired sessions for /studio/*.
 */
export async function createSupabaseServerClient() {
  if (serverClientForTests) return serverClientForTests

  const cookieStore = await cookies()

  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll()
        },
        async setAll(cookiesToSet: CookieToSet[]) {
          // Server Components can't set cookies; middleware/proxy refreshes the session.
          await applyServerCookieWrites(cookieStore, cookiesToSet)
        },
      },
    }
  )
}
