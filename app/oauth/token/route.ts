import { NextResponse } from "next/server"
import {
  OAuthError,
  clientAuthFromRequest,
  oauthErrorBody,
  readOAuthForm,
} from "@/lib/oauth/mcp"
import { assertClientSecret, exchangeAuthorizationCode, getClient, refreshAccessToken } from "@/lib/oauth/store"

export const dynamic = "force-dynamic"

function json(body: unknown, status: number, extra?: HeadersInit) {
  return NextResponse.json(body, {
    status,
    headers: {
      "Cache-Control": "no-store",
      Pragma: "no-cache",
      "Access-Control-Allow-Origin": "*",
      ...extra,
    },
  })
}

export function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
    },
  })
}

export async function POST(request: Request) {
  try {
    const body = await readOAuthForm(request)
    const { clientId, clientSecret } = clientAuthFromRequest(request, body)
    const client = await getClient(clientId)
    if (!client) throw new OAuthError("invalid_client", "Unknown client.", 401)
    assertClientSecret(client, clientSecret)
    const grant = body.get("grant_type")
    if (grant === "authorization_code") {
      const tokens = await exchangeAuthorizationCode({
        client,
        code: body.get("code")?.trim() || "",
        redirectUri: body.get("redirect_uri")?.trim() || "",
        codeVerifier: body.get("code_verifier")?.trim() || "",
      })
      return json(tokens, 200)
    }
    if (grant === "refresh_token") {
      const tokens = await refreshAccessToken({
        client,
        refreshToken: body.get("refresh_token")?.trim() || "",
      })
      return json(tokens, 200)
    }
    throw new OAuthError("unsupported_grant_type", "Supported grants: authorization_code, refresh_token.")
  } catch (error) {
    if (error instanceof OAuthError) {
      const headers = error.status === 401 ? { "WWW-Authenticate": 'Basic realm="Renderspace"' } : undefined
      return json(oauthErrorBody(error), error.status, headers)
    }
    return json({ error: "server_error", error_description: "Token request failed." }, 500)
  }
}
