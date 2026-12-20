function envModel(name: string, fallback: string): string {
  const value = process.env[name]?.trim()
  return value || fallback
}

export function openRouterImageModel(): string {
  return envModel("OPENROUTER_IMAGE_MODEL", "google/gemini-nano-banana-3")
}

export function openRouterImageFallbackModel(): string {
  return envModel("OPENROUTER_IMAGE_FALLBACK_MODEL", "google/gemini-3.1-flash-image")
}

export function openRouterTextModel(): string {
  return envModel("OPENROUTER_TEXT_MODEL", "google/gemini-3.5-flash-lite")
}
