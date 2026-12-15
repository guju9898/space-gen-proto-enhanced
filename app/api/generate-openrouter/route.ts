import { NextResponse, after } from "next/server"
import { recordGuestRender } from "@/lib/demo/guestRenders"
import { createSupabaseServerClient } from "@/lib/supabase/server"
import { generateImageFromOpenRouter } from "@/lib/api/generateImageFromOpenRouter"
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
import { claimAttempt, finishAttempt, isAttemptId } from "@/lib/studio/attempts"
import { publicGenerateMessage } from "@/lib/studio/photoUpload"

export const runtime = "nodejs"
export const maxDuration = 120

function withDemoCookie(response: NextResponse, actor: { cookieId: string; setCookie: boolean }) {
  if (actor.setCookie) {
    response.cookies.set(COOKIE_NAME, actor.cookieId, { path: "/", maxAge: 2_592_000, sameSite: "lax" })
  }
  return response
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as unknown
    if (!isObject(body)) {
      return NextResponse.json(
        { error: "Invalid request body" },
        { status: 400 }
      )
    }

    const bodyTyped = body as {
      prompt?: unknown
      image?: unknown
      renderType?: unknown
      renderId?: unknown
      demo?: unknown
      demoEmail?: unknown
    }

    // Demo mode: no account. Limit is enforced by email when one is sent, otherwise by cookie.
    if (bodyTyped.demo === true) {
      const actor = resolveDemoActor(request, bodyTyped.demoEmail)
      if (!actor.ok) {
        return NextResponse.json({ error: actor.error }, { status: 400 })
      }
      const { email, cookieId } = actor
      const supabaseDemo = getDemoSupabase()
      if (!supabaseDemo) {
        return withDemoCookie(NextResponse.json(
          { error: "Demo mode is not configured" },
          { status: 503 }
        ), actor)
      }
      const ip = getClientIp(request)
      const { allowed } = await checkDemoLimit(supabaseDemo, email, ip, cookieId)
      if (!allowed) {
        return NextResponse.json(
          { error: "Demo limit reached" },
          { status: 429 }
        )
      }
      if (!isString(bodyTyped.prompt) || !isString(bodyTyped.renderType)) {
        return NextResponse.json(
          { error: "Missing required fields: prompt and renderType" },
          { status: 400 }
        )
      }
      if (bodyTyped.renderType !== "exterior" && bodyTyped.renderType !== "landscape") {
        return NextResponse.json(
          { error: "Invalid renderType. Must be 'exterior' or 'landscape'" },
          { status: 400 }
        )
      }
      const attemptId = isString(bodyTyped.renderId) && isAttemptId(bodyTyped.renderId)
        ? bodyTyped.renderId
        : crypto.randomUUID()
      const claim = await claimAttempt(attemptId, `demo-${bodyTyped.renderType}`)
      if (claim.action === "busy") {
        return withDemoCookie(NextResponse.json(
          { error: "This render is already running.", attemptId },
          { status: 409 }
        ), actor)
      }
      if (claim.action === "return") {
        return withDemoCookie(NextResponse.json({
          imageUrl: claim.imageUrl,
          timestamp: new Date().toISOString(),
          attemptId,
        }), actor)
      }
      const imageUrl = await generateImageFromOpenRouter({
        prompt: bodyTyped.prompt,
        image: isString(bodyTyped.image) ? bodyTyped.image : null,
        renderType: bodyTyped.renderType,
        attemptId,
      })
      if (!imageUrl?.trim()) {
        await finishAttempt(attemptId, { status: "failed", errorClass: "generate" })
        return withDemoCookie(NextResponse.json(
          { error: publicGenerateMessage("generate", attemptId), attemptId },
          { status: 500 }
        ), actor)
      }
      await finishAttempt(attemptId, { status: "completed", imageUrl })
      const newRendersUsed = await incrementDemoUsage(supabaseDemo, email, ip, cookieId)
      const rendersRemaining = Math.max(0, DEMO_LIMIT - newRendersUsed)
      // Keep the render so it can move into the account at signup (R12).
      const demoStudioType = bodyTyped.renderType
      const demoSource = isString(bodyTyped.image) ? bodyTyped.image : null
      after(() =>
        recordGuestRender(supabaseDemo, { cookieId, studioType: demoStudioType, imageUrl, sourceImageUrl: demoSource }).then(() => undefined)
      )
      return withDemoCookie(NextResponse.json({
        imageUrl,
        timestamp: new Date().toISOString(),
        rendersRemaining,
        rendersUsed: newRendersUsed,
        attemptId,
      }), actor)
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

    const { prompt, image, renderType, renderId } = bodyTyped

    // Validate renderId for idempotency
    if (!isString(renderId)) {
      return NextResponse.json(
        { error: "renderId is required" },
        { status: 400 }
      )
    }

    const hasReferenceImage = isString(image) && image.trim() !== ""
    const creditCost = renderCreditCost({ hasReferenceImage, renderType: isString(renderType) ? renderType : undefined })

    if (!isString(prompt) || !isString(renderType)) {
      return NextResponse.json(
        { error: "Missing required fields: prompt and renderType" },
        { status: 400 }
      )
    }

    if (renderType !== "exterior" && renderType !== "landscape") {
      return NextResponse.json(
        { error: "Invalid renderType. Must be 'exterior' or 'landscape'" },
        { status: 400 }
      )
    }

    const claim = await claimAttempt(renderId, renderType)
    if (claim.action === "busy") {
      return NextResponse.json({ error: "This render is already running.", attemptId: renderId }, { status: 409 })
    }
    if (claim.action === "return") {
      return NextResponse.json({
        imageUrl: claim.imageUrl,
        timestamp: new Date().toISOString(),
        usage: { nearLimit: creditCheck.nearLimit, creditsRemaining: creditCheck.creditsRemaining },
      })
    }

    const imageUrl = await generateImageFromOpenRouter({
      prompt,
      image: isString(image) ? image : null,
      renderType,
      attemptId: renderId,
    })

    if (!imageUrl) {
      await finishAttempt(renderId, { status: "failed", errorClass: "generate" })
      return NextResponse.json(
        { error: publicGenerateMessage("generate", renderId), attemptId: renderId },
        { status: 500 }
      )
    }
    await finishAttempt(renderId, { status: "completed", imageUrl })

    // Validate imageUrl is non-empty before consuming credits
    if (!imageUrl || imageUrl.trim() === "") {
      console.error("❌ Generated image URL is empty, not consuming credits")
      return NextResponse.json(
        { error: "Generated image URL is invalid" },
        { status: 500 }
      )
    }

    const settled = await settleRenderCharge({
      imageUrl,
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
      timestamp: new Date().toISOString(),
      usage: settled.usage,
    })
  } catch (error) {
    console.error("OpenRouter generation error:", error)
    return NextResponse.json(
      { error: "Failed to process image generation request" },
      { status: 500 }
    )
  }
}

