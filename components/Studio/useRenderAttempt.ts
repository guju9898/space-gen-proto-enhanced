"use client"

import { useEffect, useState } from "react"

/** Reattach to a render that was still running when the page reloaded. */
export function useRenderAttempt(storageKey: string, onImage: (url: string) => void) {
  const [note, setNote] = useState<string | null>(null)

  useEffect(() => {
    const id = sessionStorage.getItem(storageKey)
    if (!id) return
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | undefined

    const poll = async (left: number) => {
      if (cancelled) return
      try {
        const response = await fetch(`/api/studio/attempts/${id}`)
        const data = (await response.json().catch(() => null)) as { status?: string; imageUrl?: string | null } | null
        if (data?.status === "completed" && typeof data.imageUrl === "string") {
          onImage(data.imageUrl)
          setNote(null)
          return
        }
        if (data?.status === "failed") {
          setNote("The last attempt didn't finish. Your photo and settings are still here. Try again.")
          return
        }
        if (data?.status === "running" && left > 0) {
          setNote("A render is still finishing. Stay on this page.")
          timer = setTimeout(() => poll(left - 1), 3000)
          return
        }
      } catch {
        setNote(null)
      }
    }

    poll(20)
    return () => {
      cancelled = true
      if (timer) clearTimeout(timer)
    }
    // onImage is intentionally not a dependency; the latest render setter is stable enough for reattach.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageKey])

  return note
}
