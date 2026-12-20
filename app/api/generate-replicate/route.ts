import { NextResponse, after } from "next/server"
import { recordGuestRender } from "@/lib/demo/guestRenders"
import { generateImageFromOpenRouter } from "@/lib/api/generateImageFromOpenRouter"
import { createSupabaseServerClient } from "@/lib/supabase/server"
import { renderCreditCost } from "@/lib/usage/creditCost"
import { enforceCredits, consumeCredit, consumeDemoCredit, consumeIntroCredit, recordRenderEvent } from "@/lib/usage/enforceCredits"
import { settleRenderCharge } from "@/lib/usage/settleRenderCharge"
import { isString, isObject } from "@/lib/types/typeGuards"
import {
  getDemoSupabase,
  getClientIp,
  checkDemoLimit,
  incrementDemoUsage,
  resolveDemoActor,
  COOKIE_NAME,
  DEMO_LIMIT,
} from "@/lib/demo/usage"

export const runtime = "nodejs"
export const maxDuration = 120

export async function POST(req: Request) {
  try {
    if (!process.env.OPENROUTER_API_KEY) {
      return NextResponse.json(
        { error: "Image generation is temporarily unavailable." },
        { status: 503 }
      )
    }

    const body = (await req.json()) as unknown
    if (!isObject(body)) {
      return NextResponse.json(
        { error: "Invalid request body" },
        { status: 400 }
      )
    }

    const bodyTyped = body as {
      prompt?: unknown
      imageUrl?: unknown
      realism?: unknown
      renderId?: unknown
      demo?: unknown
      demoEmail?: unknown
    }

    // Demo mode: no auth, enforce demo_usage limit by email/IP/cookie
    if (bodyTyped.demo === true) {
      const actor = resolveDemoActor(req, bodyTyped.demoEmail)
      if (!actor.ok) {
        return NextResponse.json({ error: actor.error }, { status: 400 })
      }
      const { email, cookieId } = actor
      const supabaseDemo = getDemoSupabase()
      if (!supabaseDemo) {
        return NextResponse.json(
          { error: "Demo mode is not configured" },
          { status: 503 }
        )
      }
      const ip = getClientIp(req)
      const { allowed } = await checkDemoLimit(supabaseDemo, email, ip, cookieId)
      if (!allowed) {
        return NextResponse.json(
          { error: "Demo limit reached" },
          { status: 429 }
        )
      }
      if (!isString(bodyTyped.prompt) || bodyTyped.prompt.trim().length === 0) {
        return NextResponse.json(
          { error: "prompt is required" },
          { status: 400 }
        )
      }
      if (!isString(bodyTyped.imageUrl) || !bodyTyped.imageUrl.startsWith("http")) {
        return NextResponse.json(
          { error: "imageUrl is required" },
          { status: 400 }
        )
      }
      const generatedImageUrl = await generateImageFromOpenRouter({
        prompt: bodyTyped.prompt.trim(),
        image: bodyTyped.imageUrl,
        renderType: "interior",
      })
      if (!generatedImageUrl?.trim()) {
        return NextResponse.json(
          { error: "Generated image URL is invalid" },
          { status: 500 }
        )
      }
      const newRendersUsed = await incrementDemoUsage(supabaseDemo, email, ip, cookieId)
      const rendersRemaining = Math.max(0, DEMO_LIMIT - newRendersUsed)
      // Keep the render so it can move into the account at signup (R12).
      const demoSource = bodyTyped.imageUrl
      after(() =>
        recordGuestRender(supabaseDemo, { cookieId, studioType: "interior", imageUrl: generatedImageUrl, sourceImageUrl: demoSource }).then(() => undefined)
      )
      const response = NextResponse.json({
        imageUrl: generatedImageUrl,
        rendersRemaining,
        rendersUsed: newRendersUsed,
      })
      if (actor.setCookie) {
        response.cookies.set(COOKIE_NAME, cookieId, { path: "/", maxAge: 2_592_000, sameSite: "lax" })
      }
      return response
    }

    // Authenticated flow
    const supabase = await createSupabaseServerClient()
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser()

    if (authError || !user) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401 }
      )
    }

    const creditCheck = await enforceCredits(user.id)
    if (!creditCheck.allow) {
      const errorMessage = creditCheck.reason || "capacity_reached"
      return NextResponse.json(
        { error: errorMessage },
        { status: 402 }
      )
    }

    const { prompt, imageUrl, realism, renderId } = bodyTyped as {
      prompt?: unknown
      imageUrl?: unknown
      realism?: unknown
      renderId?: unknown
    }

    // Validate prompt
    if (!isString(prompt) || prompt.trim().length === 0) {
      return NextResponse.json(
        { error: "prompt is required" },
        { status: 400 }
      )
    }

    // Validate imageUrl - must be a valid HTTP/HTTPS URL (Replicate fetches by URL)
    if (!isString(imageUrl) || !imageUrl.startsWith("http")) {
      console.log("Interior generation blocked: no valid imageUrl provided")
      return NextResponse.json(
        { error: "imageUrl is required" },
        { status: 400 }
      )
    }

    // Validate renderId for idempotency
    if (!isString(renderId)) {
      return NextResponse.json(
        { error: "renderId is required" },
        { status: 400 }
      )
    }

    const creditCost = renderCreditCost({ hasReferenceImage: true, renderType: "interior" })

    const generatedImageUrl = await generateImageFromOpenRouter({
      prompt: prompt.trim(),
      image: imageUrl,
      renderType: "interior",
      attemptId: renderId,
    })

    console.log("✅ Image generated successfully")

    // Validate imageUrl is non-empty before consuming credits
    if (!generatedImageUrl || generatedImageUrl.trim() === "") {
      console.error("❌ Generated image URL is empty, not consuming credits")
      return NextResponse.json(
        { error: "Generated image URL is invalid" },
        { status: 500 }
      )
    }

    const settled = await settleRenderCharge({
      imageUrl: generatedImageUrl,
      userId: user.id,
      planId: creditCheck.planId,
      renderId,
      amount: creditCost,
      creditsRemaining: creditCheck.creditsRemaining,
      nearLimit: creditCheck.nearLimit,
      recordEvent: () => recordRenderEvent(user.id, creditCheck.periodStart, renderId, creditCost),
      consume: async () => {
        if (creditCheck.planId === "demo") await consumeDemoCredit(user.id, creditCost)
        else if (creditCheck.planId === "intro") await consumeIntroCredit(user.id, creditCost)
        else await consumeCredit(user.id, creditCheck.periodStart, creditCost)
      },
    })

    return NextResponse.json({
      imageUrl: settled.imageUrl,
      usage: settled.usage,
    })
  } catch (err: any) {
    console.error("❌ Interior generation error:", err)
    return NextResponse.json(
      { error: "Interior image generation failed", details: err?.message },
      { status: 500 }
    )
  }
}

