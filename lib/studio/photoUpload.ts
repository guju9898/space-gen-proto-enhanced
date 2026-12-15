/** Plain-language upload outcomes. Raw storage errors stay in server logs. */

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024
export const UPLOADS_PER_HOUR = 30

const ALLOWED = new Set(["image/jpeg", "image/png", "image/webp"])

export function allowedPhotoType(type: string): type is "image/jpeg" | "image/png" | "image/webp" {
  return ALLOWED.has(type)
}

export function extensionForType(type: string): "jpg" | "png" | "webp" {
  if (type === "image/png") return "png"
  if (type === "image/webp") return "webp"
  return "jpg"
}

export type UploadErrorClass = "quota" | "rate" | "validation" | "upload"

export function classifyStorageFailure(raw: string): UploadErrorClass {
  const message = raw.toLowerCase()
  if (message.includes("quota") || message.includes("exceed_storage") || message.includes("payload too large")) {
    return "quota"
  }
  return "upload"
}

export function publicUploadMessage(errorClass: UploadErrorClass): string {
  if (errorClass === "quota") return "Photo storage is full right now. Try again shortly."
  if (errorClass === "rate") return "Too many uploads from this connection. Wait a few minutes and try again."
  if (errorClass === "validation") return "Use a JPG, PNG, or WEBP photo under 10MB."
  return "The photo didn't upload. Try again."
}

export function publicGenerateMessage(errorClass: string, attemptId: string): string {
  const lead =
    errorClass === "timeout"
      ? "That took too long. Your photo and settings are still here. Try again."
      : errorClass === "quota"
        ? "Image generation is paused while we restore capacity. Try again shortly."
        : errorClass === "provider"
          ? "The image service is busy. Your photo and settings are still here. Try again."
          : "The concept didn't finish. Your photo and settings are still here. Try again."
  return `${lead} Attempt ${attemptId}.`
}
