import { NextResponse } from "next/server"
import { issuerFromRequest, protectedResourceMetadata } from "@/lib/oauth/mcp"

export const dynamic = "force-dynamic"

function metadata(request: Request) {
  return NextResponse.json(protectedResourceMetadata(issuerFromRequest(request)), {
    headers: { "Cache-Control": "public, max-age=300" },
  })
}

export function GET(request: Request) {
  return metadata(request)
}

export function HEAD(request: Request) {
  return metadata(request)
}
