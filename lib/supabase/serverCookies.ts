import type { CookieOptions } from "@supabase/ssr"

export type CookieToSet = { name: string; value: string; options: CookieOptions }

type CookieWriter = {
  set: (name: string, value: string, options?: CookieOptions) => void | Promise<void>
}

/**
 * Write auth cookies from @supabase/ssr.
 *
 * Server Components cannot mutate cookies — Next throws
 * "Cookies can only be modified in a Server Action or Route Handler".
 * Ignore that error; proxy.ts refreshes the session on /studio/* instead.
 * Server Actions and Route Handlers can set cookies, so those writes succeed.
 */
export async function applyServerCookieWrites(
  cookieStore: CookieWriter,
  cookiesToSet: CookieToSet[]
): Promise<void> {
  try {
    for (const { name, value, options } of cookiesToSet) {
      await cookieStore.set(name, value, options)
    }
  } catch {
    // Server Components can't set cookies; middleware/proxy refreshes the session.
  }
}
