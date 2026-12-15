/**
 * OAuth client, code, and grant persistence. Service role only.
 * An access token is a normal rs_live_ API key so credits and rate limits stay on /api/v1.
 */

import { randomBytes } from "crypto"
import type { SupabaseClient } from "@supabase/supabase-js"
import { createApiKeyForUser, hashApiKey, revokeApiKeyForUser, serviceDb } from "@/lib/api/v1/keys"
import {
  ACCESS_TOKEN_TTL_SECONDS,
  AUTH_CODE_TTL_SECONDS,
  OAuthError,
  REFRESH_TOKEN_TTL_SECONDS,
  isAllowedRedirectUri,
  normalizeScope,
  verifyPkce,
} from "@/lib/oauth/mcp"

export type OAuthClientRow = {
  client_id: string
  client_secret_hash: string | null
  client_name: string
  redirect_uris: string[]
  token_endpoint_auth_method: "none" | "client_secret_basic" | "client_secret_post"
}

function dbOrThrow(): SupabaseClient {
  const db = serviceDb()
  if (!db) throw new OAuthError("server_error", "OAuth storage is not configured.", 500)
  return db
}

function randomId(prefix: string): string {
  return `${prefix}${randomBytes(32).toString("base64url")}`
}

export async function registerClient(input: {
  clientName: string
  redirectUris: string[]
  tokenEndpointAuthMethod: OAuthClientRow["token_endpoint_auth_method"]
  grantTypes: string[]
  responseTypes: string[]
}): Promise<{ client: OAuthClientRow; clientSecret: string | null }> {
  const uris = input.redirectUris.map((uri) => uri.trim()).filter(Boolean)
  if (uris.length === 0 || uris.length > 8) {
    throw new OAuthError("invalid_client_metadata", "Provide 1 to 8 redirect_uris.")
  }
  if (uris.some((uri) => !isAllowedRedirectUri(uri))) {
    throw new OAuthError(
      "invalid_redirect_uri",
      "redirect_uris must be https, or http://localhost / http://127.0.0.1 for development."
    )
  }
  const grants = input.grantTypes.length ? input.grantTypes : ["authorization_code", "refresh_token"]
  if (grants.some((grant) => grant !== "authorization_code" && grant !== "refresh_token")) {
    throw new OAuthError("invalid_client_metadata", "Only authorization_code and refresh_token grants are supported.")
  }
  const responses = input.responseTypes.length ? input.responseTypes : ["code"]
  if (responses.some((response) => response !== "code")) {
    throw new OAuthError("invalid_client_metadata", "Only response_type=code is supported.")
  }
  const method = input.tokenEndpointAuthMethod
  const clientSecret = method === "none" ? null : randomId("mcp_secret_")
  const clientId = randomId("mcp_")
  const db = dbOrThrow()
  const { error } = await db.from("oauth_clients").insert({
    client_id: clientId,
    client_secret_hash: clientSecret ? hashApiKey(clientSecret) : null,
    client_name: input.clientName.trim().slice(0, 120) || "MCP client",
    redirect_uris: uris,
    grant_types: grants,
    response_types: responses,
    token_endpoint_auth_method: method,
  })
  if (error) throw new OAuthError("server_error", "Could not register the client.", 500)
  const client = await getClient(clientId)
  if (!client) throw new OAuthError("server_error", "Could not register the client.", 500)
  return { client, clientSecret }
}

export async function getClient(clientId: string): Promise<OAuthClientRow | null> {
  const db = dbOrThrow()
  const { data, error } = await db
    .from("oauth_clients")
    .select("client_id, client_secret_hash, client_name, redirect_uris, token_endpoint_auth_method")
    .eq("client_id", clientId)
    .maybeSingle()
  if (error || !data) return null
  return data as OAuthClientRow
}

export function assertClientSecret(client: OAuthClientRow, secret: string | null): void {
  if (client.token_endpoint_auth_method === "none") return
  if (!secret || !client.client_secret_hash || hashApiKey(secret) !== client.client_secret_hash) {
    throw new OAuthError("invalid_client", "Client authentication failed.", 401)
  }
}

export function assertRedirectUri(client: OAuthClientRow, redirectUri: string): void {
  if (!client.redirect_uris.includes(redirectUri)) {
    throw new OAuthError("invalid_redirect_uri", "redirect_uri is not registered for this client.")
  }
}

export async function createAuthorizationCode(input: {
  client: OAuthClientRow
  userId: string
  redirectUri: string
  codeChallenge: string
  codeChallengeMethod: string
  scope: string
  resource: string | null
}): Promise<string> {
  if (input.codeChallengeMethod !== "S256") {
    throw new OAuthError("invalid_request", "code_challenge_method must be S256.")
  }
  if (!input.codeChallenge || input.codeChallenge.length < 43 || input.codeChallenge.length > 128) {
    throw new OAuthError("invalid_request", "code_challenge is required (S256).")
  }
  assertRedirectUri(input.client, input.redirectUri)
  const code = randomId("rs_code_")
  const db = dbOrThrow()
  const { error } = await db.from("oauth_authorization_codes").insert({
    code_hash: hashApiKey(code),
    client_id: input.client.client_id,
    user_id: input.userId,
    redirect_uri: input.redirectUri,
    code_challenge: input.codeChallenge,
    code_challenge_method: "S256",
    scope: normalizeScope(input.scope),
    resource: input.resource,
    expires_at: new Date(Date.now() + AUTH_CODE_TTL_SECONDS * 1000).toISOString(),
  })
  if (error) throw new OAuthError("server_error", "Could not issue an authorization code.", 500)
  return code
}

export type IssuedTokens = {
  access_token: string
  token_type: "Bearer"
  expires_in: number
  refresh_token: string
  scope: string
}

async function issueGrant(input: {
  client: OAuthClientRow
  userId: string
  scope: string
  resource: string | null
}): Promise<IssuedTokens> {
  const db = dbOrThrow()
  const { row, plaintext } = await createApiKeyForUser(
    db,
    input.userId,
    `MCP ${input.client.client_name}`.slice(0, 80)
  )
  const refresh = randomId("rs_ort_")
  const scope = normalizeScope(input.scope)
  const { error } = await db.from("oauth_grants").insert({
    access_key_hash: hashApiKey(plaintext),
    refresh_token_hash: hashApiKey(refresh),
    api_key_id: row.id,
    client_id: input.client.client_id,
    user_id: input.userId,
    scope,
    resource: input.resource,
    expires_at: new Date(Date.now() + ACCESS_TOKEN_TTL_SECONDS * 1000).toISOString(),
    refresh_expires_at: new Date(Date.now() + REFRESH_TOKEN_TTL_SECONDS * 1000).toISOString(),
  })
  if (error) {
    await revokeApiKeyForUser(db, input.userId, row.id).catch(() => undefined)
    throw new OAuthError("server_error", "Could not issue an access token.", 500)
  }
  return {
    access_token: plaintext,
    token_type: "Bearer",
    expires_in: ACCESS_TOKEN_TTL_SECONDS,
    refresh_token: refresh,
    scope,
  }
}

export async function exchangeAuthorizationCode(input: {
  client: OAuthClientRow
  code: string
  redirectUri: string
  codeVerifier: string
}): Promise<IssuedTokens> {
  assertRedirectUri(input.client, input.redirectUri)
  const db = dbOrThrow()
  const codeHash = hashApiKey(input.code)
  const { data, error } = await db
    .from("oauth_authorization_codes")
    .select("client_id, user_id, redirect_uri, code_challenge, scope, resource, expires_at, used_at")
    .eq("code_hash", codeHash)
    .maybeSingle()
  if (error || !data || data.used_at) {
    throw new OAuthError("invalid_grant", "Authorization code is invalid.")
  }
  if (data.client_id !== input.client.client_id || data.redirect_uri !== input.redirectUri) {
    throw new OAuthError("invalid_grant", "Authorization code is invalid.")
  }
  if (new Date(data.expires_at).getTime() <= Date.now()) {
    throw new OAuthError("invalid_grant", "Authorization code has expired.")
  }
  if (!verifyPkce(input.codeVerifier, data.code_challenge)) {
    throw new OAuthError("invalid_grant", "PKCE verification failed.")
  }
  const { data: burned, error: burnError } = await db
    .from("oauth_authorization_codes")
    .update({ used_at: new Date().toISOString() })
    .eq("code_hash", codeHash)
    .is("used_at", null)
    .select("code_hash")
  if (burnError || !burned?.length) {
    throw new OAuthError("invalid_grant", "Authorization code is invalid.")
  }
  return issueGrant({
    client: input.client,
    userId: data.user_id,
    scope: data.scope,
    resource: data.resource,
  })
}

export async function refreshAccessToken(input: {
  client: OAuthClientRow
  refreshToken: string
}): Promise<IssuedTokens> {
  const db = dbOrThrow()
  const refreshHash = hashApiKey(input.refreshToken)
  const { data, error } = await db
    .from("oauth_grants")
    .select("id, api_key_id, client_id, user_id, scope, resource, refresh_expires_at, revoked_at")
    .eq("refresh_token_hash", refreshHash)
    .maybeSingle()
  if (error || !data || data.revoked_at || data.client_id !== input.client.client_id) {
    throw new OAuthError("invalid_grant", "Refresh token is invalid.")
  }
  if (new Date(data.refresh_expires_at).getTime() <= Date.now()) {
    throw new OAuthError("invalid_grant", "Refresh token has expired.")
  }
  const issued = await issueGrant({
    client: input.client,
    userId: data.user_id,
    scope: data.scope,
    resource: data.resource,
  })
  await db.from("oauth_grants").update({ revoked_at: new Date().toISOString() }).eq("id", data.id)
  await revokeApiKeyForUser(db, data.user_id, data.api_key_id)
  return issued
}

/** True only when this API key was issued as an OAuth access token and that grant is no longer valid. */
export async function oauthAccessExpired(db: SupabaseClient, keyHash: string): Promise<boolean> {
  const { data, error } = await db
    .from("oauth_grants")
    .select("expires_at, revoked_at")
    .eq("access_key_hash", keyHash)
    .maybeSingle()
  if (error || !data) return false
  if (data.revoked_at) return true
  return new Date(data.expires_at).getTime() <= Date.now()
}
