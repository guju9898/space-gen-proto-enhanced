import { NextResponse } from "next/server"
import { generateImageFromOpenRouter } from "@/lib/api/generateImageFromOpenRouter"
import { isString, isObject } from "@/lib/types/typeGuards"
import { isInternalCall } from "@/lib/api/internalCall"

export const runtime = "nodejs"
export const maxDuration = 120

export async function POST(request: Request) {
  // Server-to-server only (called by /api/demo-render, which enforces the demo limit).
  // Open to the internet this route ran paid renders with no account or limit.
  if (!isInternalCall(request)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 })
  }
  try {
    if (!process.env.OPENROUTER_API_KEY) {
      return NextResponse.json(
        { error: "Image generation is not configured (missing OPENROUTER_API_KEY)" },
        { status: 503 }
      )
    }
    const body = await request.json() as unknown

    if (!isObject(body)) {
      return NextResponse.json(
        { error: "Invalid request body" },
        { status: 400 }
      )
    }

    const { prompt, image, realism } = body as {
      prompt?: unknown
      image?: unknown
      realism?: unknown
    }

    if (!isString(prompt)) {
      return NextResponse.json(
        { error: "Missing required field: prompt" },
        { status: 400 }
      )
    }

    const imageInput = isString(image) && (image.startsWith("data:image/") || image.startsWith("http://") || image.startsWith("https://"))
      ? image
      : null

    console.log("📤 Calling OpenRouter interior generation with:", {
      promptLength: prompt.trim().length,
      hasImage: !!imageInput,
      realism: realism || "default"
    })

    const imageUrl = await generateImageFromOpenRouter({
      prompt: prompt.trim(),
      image: imageInput,
      renderType: "interior",
    })

    if (!imageUrl) {
      console.error("❌ No image URL returned from OpenRouter")
      return NextResponse.json(
        { error: "Failed to generate image" },
        { status: 500 }
      )
    }

    console.log("✅ Image generated successfully:", imageUrl)

    return NextResponse.json({
      imageUrl,
      timestamp: new Date().toISOString(),
    })
  } catch (error) {
    console.error("❌ Interior generation error:", error)
    return NextResponse.json(
      { error: "Failed to process image generation request" },
      { status: 500 }
    )
  }
}
