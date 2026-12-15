import type { Metadata } from "next"
import { buildLoginRedirectHref } from "@/lib/auth/safe-return-path"
import { OAuthError, assertResource, issuerFromRequest, normalizeScope } from "@/lib/oauth/mcp"
import { assertRedirectUri, getClient } from "@/lib/oauth/store"
import { createSupabaseServerClient } from "@/lib/supabase/server"
import { headers } from "next/headers"
import { redirect } from "next/navigation"
import { approveAuthorization, denyAuthorization } from "./actions"

export const dynamic = "force-dynamic"

export const metadata: Metadata = {
  title: { absolute: "Connect Renderspace" },
  robots: { index: false, follow: false },
}

function one(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value || "").trim()
}

export default async function OAuthAuthorizePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const params = await searchParams
  const error = one(params.error)
  if (error === "invalid_client" || error === "invalid_redirect") {
    return (
      <main className="mx-auto flex min-h-screen max-w-lg items-center px-4">
        <p className="text-muted-foreground">This connection request is invalid. Close the window and try again.</p>
      </main>
    )
  }

  const clientId = one(params.client_id)
  const redirectUri = one(params.redirect_uri)
  const responseType = one(params.response_type) || "code"
  const state = one(params.state)
  const codeChallenge = one(params.code_challenge)
  const codeChallengeMethod = one(params.code_challenge_method) || "S256"
  const scope = one(params.scope)
  const resource = one(params.resource)

  const client = clientId ? await getClient(clientId) : null
  if (!client || responseType !== "code") {
    return (
      <main className="mx-auto flex min-h-screen max-w-lg items-center px-4">
        <p className="text-muted-foreground">Unknown application. Close the window and try again from the connector.</p>
      </main>
    )
  }

  try {
    assertRedirectUri(client, redirectUri)
    normalizeScope(scope)
    const headerList = await headers()
    const forwardedHost = headerList.get("x-forwarded-host")?.split(",")[0]?.trim() || headerList.get("host") || "www.renderspace.ai"
    const proto = headerList.get("x-forwarded-proto")?.split(",")[0]?.trim() || "https"
    assertResource(resource, issuerFromRequest(new Request(`${proto}://${forwardedHost}/oauth/authorize`)))
  } catch (err) {
    const message = err instanceof OAuthError ? err.description : "This connection request is invalid."
    return (
      <main className="mx-auto flex min-h-screen max-w-lg items-center px-4">
        <p className="text-muted-foreground">{message}</p>
      </main>
    )
  }

  if (!codeChallenge || codeChallengeMethod !== "S256") {
    return (
      <main className="mx-auto flex min-h-screen max-w-lg items-center px-4">
        <p className="text-muted-foreground">This client must use PKCE (S256).</p>
      </main>
    )
  }

  const supabase = await createSupabaseServerClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) {
    const next = `/oauth/authorize?${new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: responseType,
      code_challenge: codeChallenge,
      code_challenge_method: codeChallengeMethod,
      ...(state ? { state } : {}),
      ...(scope ? { scope } : {}),
      ...(resource ? { resource } : {}),
    }).toString()}`
    redirect(buildLoginRedirectHref(next))
  }

  const hidden = {
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: responseType,
    state,
    code_challenge: codeChallenge,
    code_challenge_method: codeChallengeMethod,
    scope,
    resource,
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-lg items-center px-4 py-16">
      <section className="w-full rounded-xl border border-[#343434] bg-[#101010] p-8">
        <h1 className="text-2xl font-bold text-white">Connect {client.client_name}</h1>
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
          {client.client_name} is asking to use your Renderspace account. It can create renders, which spend credits,
          and read your renders and remaining credits. It cannot see your password.
        </p>
        <p className="mt-3 text-sm text-muted-foreground">Signed in as {user.email || "your account"}.</p>
        <form className="mt-8 flex gap-3">
          {Object.entries(hidden).map(([name, value]) => (
            <input key={name} type="hidden" name={name} value={value} />
          ))}
          <button
            type="submit"
            formAction={approveAuthorization}
            className="rounded-md bg-white px-4 py-2 text-sm font-medium text-black"
          >
            Allow
          </button>
          <button
            type="submit"
            formAction={denyAuthorization}
            className="rounded-md border border-[#343434] px-4 py-2 text-sm text-white"
          >
            Deny
          </button>
        </form>
      </section>
    </main>
  )
}
