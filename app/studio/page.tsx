import { redirect } from "next/navigation"

export default async function StudioPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const params = await searchParams
  const qs = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (typeof value === "string") qs.set(key, value)
    else if (Array.isArray(value)) {
      for (const entry of value) qs.append(key, entry)
    }
  }
  const query = qs.toString()
  redirect(query ? `/studio/interior?${query}` : "/studio/interior")
}
