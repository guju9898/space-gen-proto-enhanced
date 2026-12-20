import { generateImageFromOpenRouter } from "@/lib/api/generateImageFromOpenRouter"
import { uploadBase64ToSupabase } from "@/lib/api/uploadBase64ToSupabase"
import type { SpaceType } from "@/lib/api/v1/prompt"

async function persistResult(image: string, spaceType: SpaceType, renderId: string): Promise<{
  imageUrl: string
  storagePath: string
}> {
  const storagePath = `api/${spaceType}/${renderId}.png`
  if (image.startsWith("data:image/")) {
    const uploaded = await uploadBase64ToSupabase({
      base64DataUrl: image,
      filePath: storagePath,
    })
    if (!uploaded) throw new Error("Failed to store generated image")
    return { imageUrl: uploaded, storagePath }
  }

  if (image.startsWith("http://") || image.startsWith("https://")) {
    const res = await fetch(image)
    if (!res.ok) throw new Error("Failed to fetch generated image")
    const buffer = Buffer.from(await res.arrayBuffer())
    const dataUrl = `data:image/png;base64,${buffer.toString("base64")}`
    const uploaded = await uploadBase64ToSupabase({
      base64DataUrl: dataUrl,
      filePath: storagePath,
    })
    if (!uploaded) throw new Error("Failed to store generated image")
    return { imageUrl: uploaded, storagePath }
  }

  throw new Error("Unsupported generated image format")
}

export async function runPublicApiGeneration(input: {
  spaceType: SpaceType
  prompt: string
  imageUrl: string
  renderId: string
  realism?: number
}): Promise<{ imageUrl: string; storagePath: string }> {
  const imageUrl = await generateImageFromOpenRouter({
    prompt: input.prompt,
    image: input.imageUrl,
    renderType: input.spaceType,
    filePath: `api/${input.spaceType}/${input.renderId}.png`,
    attemptId: input.renderId,
  })
  if (!imageUrl?.trim()) throw new Error("Generation returned no image")

  // OpenRouter helper may already upload; still normalize to api/ path when base64
  if (imageUrl.startsWith("data:image/")) {
    return persistResult(imageUrl, input.spaceType, input.renderId)
  }
  return {
    imageUrl,
    storagePath: `api/${input.spaceType}/${input.renderId}.png`,
  }
}
