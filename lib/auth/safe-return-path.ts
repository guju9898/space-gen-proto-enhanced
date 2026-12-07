/**
 * Local return-path validation for post-login redirects.
 * Safe for client and server. Prevents open redirects.
 */

export const SAFE_LOCAL_RETURN_PATH_FALLBACK = "/admin/human-polish"

/**
 * Returns a validated same-origin path, or null if invalid.
 * Cookie/query values may be URI-encoded; decode before validating.
 */
export function trySafeLocalReturnPath(
  raw: string | null | undefined
): string | null {
  if (typeof raw !== "string") return null
  const trimmed = raw.trim()
  if (!trimmed) return null

  let decoded: string
  try {
    decoded = decodeURIComponent(trimmed)
  } catch {
    return null
  }

  const path = decoded.trim()
  if (!path) return null

  // Exactly one leading slash; reject protocol-relative (//host) and abs URLs.
  if (!path.startsWith("/")) return null
  if (path.startsWith("//")) return null
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(path)) return null
  if (path.includes("://")) return null
  if (/[\u0000-\u001F\u007F]/.test(path)) return null

  return path
}

const LOOPBACK_HOST = /^(127\.0\.0\.1|localhost|0\.0\.0\.0)(:\d+)?$/

/**
 * Build an absolute redirect on the host the browser actually used.
 * Next can report a loopback request as `localhost` while the browser
 * called `127.0.0.1`, and a redirect to the other name drops cookies.
 */
export function redirectToLocalPath(
  request: { url: string; headers: { get(name: string): string | null } },
  path: string
): URL {
  const current = new URL(request.url)
  const headerHost = request.headers.get("host")?.trim() ?? ""
  if (
    headerHost &&
    headerHost !== current.host &&
    LOOPBACK_HOST.test(headerHost) &&
    LOOPBACK_HOST.test(current.host)
  ) {
    current.host = headerHost
  }
  return new URL(path, current.origin)
}

/** Validated local path, or fallback when invalid/missing. */
export function safeLocalReturnPath(
  raw: string | null | undefined,
  fallback: string = SAFE_LOCAL_RETURN_PATH_FALLBACK
): string {
  return trySafeLocalReturnPath(raw) ?? fallback
}

/**
 * Login modal entry with encoded local `next` (no cookie write).
 * Example: /?login=1&next=%2Fadmin%2Fhuman-polish
 */
export function buildLoginRedirectHref(returnPath: string): string {
  const safe = safeLocalReturnPath(returnPath)
  return `/?login=1&next=${encodeURIComponent(safe)}`
}
