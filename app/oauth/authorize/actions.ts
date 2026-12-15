"use server"

import { headers } from "next/headers"
import { redirect } from "next/navigation"
import { buildLoginRedirectHref } from "@/lib/auth/safe-return-path"
import {
  OAuthError,
  assertResource,
  issuerFromRequest,
  normalizeScope,
  redirectWithQuery,
} from "@/lib/oauth/mcp"
import { assertRedirectUri, createAuthorizationCode, getClient } from "@/lib/oauth/store"
import { createSupabaseServerClient } from "@/lib/supabase/server"

function field(formData: FormData, name: string): string {
  const value = formData.get(name)
  return typeof value === "string" ? value.trim() : ""
}

async function currentUserId(): Promise<string | null> {
  const supabase = await createSupabaseServerClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  return user?.id ?? null
}

function loginReturn(formData: FormData): string {
  const params = new URLSearchParams()
  for (const key of [
    "client_id",
    "redirect_uri",
    "state",
    "code_challenge",
    "code_challenge_method",
    "scope",
    "resource",
    "response_type",
  ]) {
    const value = field(formData, key)
    if (value) params.set(key, value)
  }
  return `/oauth/authorize?${params.toString()}`
}

export async function approveAuthorization(formData: FormData) {
  const clientId = field(formData, "client_id")
  const redirectUri = field(formData, "redirect_uri")
  const client = clientId ? await getClient(clientId) : null
  if (!client) redirect("/oauth/authorize?error=invalid_client")
  try {
    assertRedirectUri(client, redirectUri)
  } catch {
    redirect("/oauth/authorize?error=invalid_redirect")
  }

  const userId = await currentUserId()
  if (!userId) redirect(buildLoginRedirectHref(loginReturn(formData)))

  const state = field(formData, "state")
  const headerList = await headers()
  const host = headerList.get("x-forwarded-host")?.split(",")[0]?.trim() || headerList.get("host") || "www.renderspace.ai"
  const proto = headerList.get("x-forwarded-proto")?.split(",")[0]?.trim() || "https"
  let destination: string
  try {
    const issuer = issuerFromRequest(new Request(`${proto}://${host}/oauth/authorize`))
    const code = await createAuthorizationCode({
      client,
      userId,
      redirectUri,
      codeChallenge: field(formData, "code_challenge"),
      codeChallengeMethod: field(formData, "code_challenge_method") || "S256",
      scope: normalizeScope(field(formData, "scope")),
      resource: assertResource(field(formData, "resource"), issuer),
    })
    destination = redirectWithQuery(redirectUri, { code, state: state || undefined })
  } catch (error) {
    const code = error instanceof OAuthError ? error.error : "server_error"
    const description = error instanceof OAuthError ? error.description : "Authorization failed."
    destination = redirectWithQuery(redirectUri, {
      error: code,
      error_description: description,
      state: state || undefined,
    })
  }
  redirect(destination)
}

export async function denyAuthorization(formData: FormData) {
  const clientId = field(formData, "client_id")
  const redirectUri = field(formData, "redirect_uri")
  const state = field(formData, "state")
  const client = clientId ? await getClient(clientId) : null
  if (!client) redirect("/oauth/authorize?error=invalid_client")
  try {
    assertRedirectUri(client, redirectUri)
  } catch {
    redirect("/oauth/authorize?error=invalid_redirect")
  }
  redirect(
    redirectWithQuery(redirectUri, {
      error: "access_denied",
      error_description: "The account holder denied the request.",
      state: state || undefined,
    })
  )
}
