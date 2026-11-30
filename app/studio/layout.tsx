import { redirect } from "next/navigation"
import { cookies } from "next/headers"
import { createSupabaseServerClient } from "@/lib/supabase/server"
import { GALLERY_PRESET_COOKIE, resolveGalleryPreset, studioPresetHref } from "@/lib/gallery/presets"

const DEMO_MODE_COOKIE = "renderspace_demo_mode"

/** Where a signed-out Studio visitor is sent. Preset deep-links keep their next path. */
export function studioSignedOutRedirect(presetCookie: string | undefined): string {
  const preset = resolveGalleryPreset(presetCookie)
  if (preset) {
    return `/?login=1&next=${encodeURIComponent(studioPresetHref(preset))}`
  }
  return "/?login=1"
}

export default async function StudioLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const cookieStore = await cookies()
  const demoModeCookie = cookieStore.get(DEMO_MODE_COOKIE)?.value === "1"

  if (demoModeCookie) {
    return <>{children}</>
  }

  // Prefer getUser() (validates JWT / refreshes). Cookie writes from a refresh are
  // ignored here via applyServerCookieWrites; proxy.ts refreshes /studio/* first.
  const supabase = await createSupabaseServerClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    redirect(studioSignedOutRedirect(cookieStore.get(GALLERY_PRESET_COOKIE)?.value))
  }

  return <>{children}</>
}
