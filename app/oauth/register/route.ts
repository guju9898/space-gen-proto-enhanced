import { NextResponse } from "next/server"
import { OAuthError, oauthErrorBody } from "@/lib/oauth/mcp"
import { registerClient, type OAuthClientRow } from "@/lib/oauth/store"

export const dynamic = "force-dynamic"

const METHODS = new Set(["none", "client_secret_basic", "client_secret_post"])

function json(body: unknown, status: number) {
  return NextResponse.json(body, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "Access-Control-Allow-Origin": "*",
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
    const body = (await request.json()) as Record<string, unknown>
    const redirectUris = Array.isArray(body.redirect_uris)
      ? body.redirect_uris.filter((uri): uri is string => typeof uri === "string")
      : []
    const methodRaw = typeof body.token_endpoint_auth_method === "string" ? body.token_endpoint_auth_method : "none"
    if (!METHODS.has(methodRaw)) {
      throw new OAuthError("invalid_client_metadata", "Unsupported token_endpoint_auth_method.")
    }
    const grantTypes = Array.isArray(body.grant_types)
      ? body.grant_types.filter((grant): grant is string => typeof grant === "string")
      : []
    const responseTypes = Array.isArray(body.response_types)
      ? body.response_types.filter((response): response is string => typeof response === "string")
      : []
    const { client, clientSecret } = await registerClient({
      clientName: typeof body.client_name === "string" ? body.client_name : "MCP client",
      redirectUris,
      tokenEndpointAuthMethod: methodRaw as OAuthClientRow["token_endpoint_auth_method"],
      grantTypes,
      responseTypes,
    })
    return json(
      {
        client_id: client.client_id,
        client_id_issued_at: Math.floor(Date.now() / 1000),
        client_secret: clientSecret ?? undefined,
        client_secret_expires_at: clientSecret ? 0 : undefined,
        client_name: client.client_name,
        redirect_uris: client.redirect_uris,
        grant_types: grantTypes.length ? grantTypes : ["authorization_code", "refresh_token"],
        response_types: responseTypes.length ? responseTypes : ["code"],
        token_endpoint_auth_method: client.token_endpoint_auth_method,
      },
      201
    )
  } catch (error) {
    if (error instanceof OAuthError) return json(oauthErrorBody(error), error.status)
    if (error instanceof SyntaxError) {
      return json({ error: "invalid_client_metadata", error_description: "Request body must be JSON." }, 400)
    }
    return json({ error: "server_error", error_description: "Registration failed." }, 500)
  }
}
