import { NextResponse } from "next/server"
import { authorizationServerMetadata, issuerFromRequest } from "@/lib/oauth/mcp"

export const dynamic = "force-dynamic"

export function GET(request: Request) {
  return NextResponse.json(authorizationServerMetadata(issuerFromRequest(request)), {
    headers: { "Cache-Control": "public, max-age=300" },
  })
}
