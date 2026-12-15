import { createHash, randomUUID } from "crypto"
import { NextResponse } from "next/server"
import { getClientIp, getDemoSupabase } from "@/lib/demo/usage"
import {
  MAX_UPLOAD_BYTES,
  UPLOADS_PER_HOUR,
  allowedPhotoType,
  classifyStorageFailure,
  extensionForType,
  publicUploadMessage,
} from "@/lib/studio/photoUpload"

export const runtime = "nodejs"

function hashIp(ip: string | null): string {
  return createHash("sha256").update(ip || "unknown").digest("hex")
}

async function withinUploadLimit(ip: string | null): Promise<boolean> {
  const db = getDemoSupabase()
  if (!db) return true
  const ipHash = hashIp(ip)
  const since = new Date(Date.now() - 60 * 60 * 1000).toISOString()
  const { count, error } = await db
    .from("studio_upload_events")
    .select("id", { count: "exact", head: true })
    .eq("ip_hash", ipHash)
    .gte("created_at", since)
  if (error) {
    console.error("[studio-upload] rate-check", error.code || "db")
    return true
  }
  if ((count ?? 0) >= UPLOADS_PER_HOUR) return false
  const { error: insertError } = await db.from("studio_upload_events").insert({ ip_hash: ipHash })
  if (insertError) console.error("[studio-upload] rate-write", insertError.code || "db")
  return true
}

export async function POST(request: Request) {
  const attemptId = randomUUID()
  try {
    if (!(await withinUploadLimit(getClientIp(request)))) {
      return NextResponse.json(
        { error: publicUploadMessage("rate"), errorClass: "rate", attemptId },
        { status: 429 }
      )
    }

    const form = await request.formData()
    const file = form.get("file")
    if (!(file instanceof File)) {
      return NextResponse.json(
        { error: publicUploadMessage("validation"), errorClass: "validation", attemptId },
        { status: 400 }
      )
    }
    if (!allowedPhotoType(file.type) || file.size <= 0 || file.size > MAX_UPLOAD_BYTES) {
      return NextResponse.json(
        { error: publicUploadMessage("validation"), errorClass: "validation", attemptId },
        { status: 400 }
      )
    }

    const db = getDemoSupabase()
    if (!db) {
      console.error("[studio-upload]", attemptId, "config")
      return NextResponse.json(
        { error: publicUploadMessage("upload"), errorClass: "upload", attemptId },
        { status: 503 }
      )
    }

    const path = `guests/${randomUUID()}.${extensionForType(file.type)}`
    const bytes = new Uint8Array(await file.arrayBuffer())
    const { error: uploadError } = await db.storage.from("reference-images").upload(path, bytes, {
      contentType: file.type,
      cacheControl: "3600",
      upsert: false,
    })
    if (uploadError) {
      const errorClass = classifyStorageFailure(uploadError.message || "")
      console.error("[studio-upload]", attemptId, errorClass, uploadError.message)
      return NextResponse.json(
        { error: publicUploadMessage(errorClass), errorClass, attemptId },
        { status: errorClass === "quota" ? 503 : 500 }
      )
    }

    const { data } = db.storage.from("reference-images").getPublicUrl(path)
    if (!data?.publicUrl?.startsWith("http")) {
      console.error("[studio-upload]", attemptId, "missing-public-url")
      return NextResponse.json(
        { error: publicUploadMessage("upload"), errorClass: "upload", attemptId },
        { status: 500 }
      )
    }

    return NextResponse.json({
      url: data.publicUrl,
      name: file.name.slice(0, 180),
      attemptId,
    })
  } catch (error) {
    console.error("[studio-upload]", attemptId, error instanceof Error ? error.name : "error")
    return NextResponse.json(
      { error: publicUploadMessage("upload"), errorClass: "upload", attemptId },
      { status: 500 }
    )
  }
}
