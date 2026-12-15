import { NextResponse } from "next/server"

export const dynamic = "force-dynamic"

/**
 * ChatGPT domain challenge. The token is supplied as OPENAI_APPS_CHALLENGE
 * (Vercel env). The body is the token only — no JSON.
 */
export function GET() {
  const token = process.env.OPENAI_APPS_CHALLENGE?.trim()
  if (!token) return new NextResponse("Not found", { status: 404 })
  return new NextResponse(token, {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
    },
  })
}
