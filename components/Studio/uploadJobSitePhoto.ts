"use client"

import { MAX_UPLOAD_BYTES } from "@/lib/studio/photoUpload"

const HEIC = /\.heic$|\.heif$/i

function reject(message: string): never {
  throw new Error(message)
}

/** Shrink a large phone photo in the browser before it is uploaded. */
async function compressPhoto(file: File): Promise<File> {
  const bitmap = await createImageBitmap(file)
  const maxEdge = 1600
  const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height))
  const width = Math.max(1, Math.round(bitmap.width * scale))
  const height = Math.max(1, Math.round(bitmap.height * scale))
  const canvas = document.createElement("canvas")
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext("2d")
  if (!ctx) reject("The photo didn't upload. Try a smaller JPG.")
  ctx.drawImage(bitmap, 0, 0, width, height)
  bitmap.close()
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.82))
  if (!blob) reject("The photo didn't upload. Try a smaller JPG.")
  return new File([blob], "job-site.jpg", { type: "image/jpeg" })
}

export async function prepareJobSitePhoto(file: File): Promise<File> {
  const name = file.name || ""
  if (file.type === "image/heic" || file.type === "image/heif" || HEIC.test(name)) {
    reject("This photo is HEIC. On iPhone, set Camera → Formats to Most Compatible, or export a JPG, then upload that.")
  }
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
    reject("Use a JPG, PNG, or WEBP photo.")
  }
  if (file.size <= 3 * 1024 * 1024) return file
  const compressed = await compressPhoto(file)
  if (compressed.size > MAX_UPLOAD_BYTES) {
    reject("This photo is still over 10MB after compressing. Try a smaller JPG.")
  }
  return compressed
}

export async function uploadJobSitePhoto(file: File): Promise<{ url: string; name: string }> {
  const prepared = await prepareJobSitePhoto(file)
  const body = new FormData()
  body.set("file", prepared)
  const response = await fetch("/api/studio/upload", { method: "POST", body, credentials: "include" })
  const data = (await response.json().catch(() => null)) as { error?: unknown; url?: unknown; name?: unknown } | null
  if (!response.ok || typeof data?.url !== "string") {
    const message = typeof data?.error === "string" ? data.error : "The photo didn't upload. Try again."
    reject(message)
  }
  return { url: data.url, name: typeof data.name === "string" ? data.name : file.name }
}
