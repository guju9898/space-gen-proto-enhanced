/**
 * OAuth 2.1 (authorization code + PKCE S256) helpers for the hosted MCP server.
 * Pure functions only — database writes live in lib/oauth/store.ts.
 */

import { createHash, timingSafeEqual } from "crypto"

export const OAUTH_SCOPE = "renderspace:use"
export const ACCESS_TOKEN_TTL_SECONDS = 60 * 60
export const REFRESH_TOKEN_TTL_SECONDS = 30 * 24 * 60 * 60
export const AUTH_CODE_TTL_SECONDS = 10 * 60

const PRODUCTION_HOSTS = new Set(["www.renderspace.ai", "renderspace.ai"])

export class OAuthError extends Error {
  constructor(
    readonly error: string,
    readonly description: string,
    readonly status = 400
  ) {
    super(description)
  }
}

/** Issuer origin for discovery documents. Production apex canonicalizes to www. */
export function issuerFromRequest(request: Request): string {
  const url = new URL(request.url)
  const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim()
  const host = forwardedHost || url.host
  const hostname = host.split(":")[0]?.toLowerCase() || ""
  if (PRODUCTION_HOSTS.has(hostname)) return "https://www.renderspace.ai"
  const forwardedProto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim()
  const proto = forwardedProto || url.protocol.replace(":", "")
  return `${proto}://${host}`
}

export function mcpResourceUrl(issuer: string): string {
  return `${issuer}/api/mcp`
}

export function wwwAuthenticate(issuer: string): string {
  return `Bearer realm="Renderspace", resource_metadata="${issuer}/.well-known/oauth-protected-resource"`
}

export function protectedResourceMetadata(issuer: string) {
  return {
    resource: mcpResourceUrl(issuer),
    authorization_servers: [issuer],
    scopes_supported: [OAUTH_SCOPE],
    bearer_methods_supported: ["header"],
    resource_documentation: `${issuer}/developers`,
  }
}

export function authorizationServerMetadata(issuer: string) {
  return {
    issuer,
    authorization_endpoint: `${issuer}/oauth/authorize`,
    token_endpoint: `${issuer}/oauth/token`,
    registration_endpoint: `${issuer}/oauth/register`,
    scopes_supported: [OAUTH_SCOPE],
    response_types_supported: ["code"],
    response_modes_supported: ["query"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none", "client_secret_basic", "client_secret_post"],
  }
}

export function isAllowedRedirectUri(uri: string): boolean {
  let url: URL
  try {
    url = new URL(uri)
  } catch {
    return false
  }
  if (url.username || url.password || url.hash) return false
  if (url.protocol === "https:") return true
  if (url.protocol === "http:" && (url.hostname === "localhost" || url.hostname === "127.0.0.1")) {
    return true
  }
  return false
}

/** RFC 7636 S256. Rejects `plain` and malformed verifiers. */
export function verifyPkce(verifier: string, challenge: string): boolean {
  if (!/^[A-Za-z0-9\-._~]{43,128}$/.test(verifier)) return false
  if (!challenge || challenge.length > 128) return false
  const digest = createHash("sha256").update(verifier).digest("base64url")
  const a = Buffer.from(digest)
  const b = Buffer.from(challenge)
  if (a.length !== b.length) return false
  return timingSafeEqual(a, b)
}

export function normalizeScope(raw: string | null | undefined): string {
  const scope = (raw || "").trim()
  if (!scope) return OAUTH_SCOPE
  if (scope !== OAUTH_SCOPE) {
    throw new OAuthError("invalid_scope", `Unsupported scope. Use ${OAUTH_SCOPE}.`)
  }
  return scope
}

export function assertResource(raw: string | null | undefined, issuer: string): string | null {
  const resource = (raw || "").trim()
  if (!resource) return null
  if (resource !== mcpResourceUrl(issuer)) {
    throw new OAuthError("invalid_target", "resource does not match this MCP server.")
  }
  return resource
}

export function redirectWithQuery(redirectUri: string, params: Record<string, string | undefined>): string {
  const url = new URL(redirectUri)
  for (const [key, value] of Object.entries(params)) {
    if (value) url.searchParams.set(key, value)
  }
  return url.toString()
}

export async function readOAuthForm(request: Request): Promise<URLSearchParams> {
  const type = request.headers.get("content-type") || ""
  if (type.includes("application/json")) {
    const json = (await request.json()) as Record<string, unknown>
    const params = new URLSearchParams()
    for (const [key, value] of Object.entries(json)) {
      if (typeof value === "string") params.set(key, value)
      else if (typeof value === "number" || typeof value === "boolean") params.set(key, String(value))
    }
    return params
  }
  return new URLSearchParams(await request.text())
}

export function clientAuthFromRequest(
  request: Request,
  body: URLSearchParams
): { clientId: string; clientSecret: string | null } {
  const header = request.headers.get("authorization") || ""
  const basic = header.match(/^Basic\s+(.+)$/i)
  if (basic?.[1]) {
    let decoded: string
    try {
      decoded = Buffer.from(basic[1], "base64").toString("utf8")
    } catch {
      throw new OAuthError("invalid_client", "Invalid client authentication.", 401)
    }
    const split = decoded.indexOf(":")
    if (split < 0) throw new OAuthError("invalid_client", "Invalid client authentication.", 401)
    return {
      clientId: decodeURIComponent(decoded.slice(0, split)),
      clientSecret: decodeURIComponent(decoded.slice(split + 1)),
    }
  }
  const clientId = body.get("client_id")?.trim() || ""
  if (!clientId) throw new OAuthError("invalid_client", "client_id is required.", 401)
  const secret = body.get("client_secret")
  return { clientId, clientSecret: secret == null || secret === "" ? null : secret }
}

export function oauthErrorBody(error: OAuthError): { error: string; error_description: string } {
  return { error: error.error, error_description: error.description }
}
