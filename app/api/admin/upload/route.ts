import { NextResponse } from "next/server"
import { ADMIN_EMAIL, getCurrentSession } from "@/lib/auth"
import { acceptImageUpload } from "@/lib/studio/upload-service"

export const runtime = "nodejs"

/**
 * Admin image upload. Same acceptance rules as the contributor route; only the
 * session check and the destination folder differ.
 *
 * The response keeps `url` (the poll builder reads it) and adds `asset` for the
 * studio, which needs width/height/format to render with zero layout shift.
 */
export async function POST(request: Request) {
  const session = await getCurrentSession()
  if (!session || session.email.toLowerCase() !== ADMIN_EMAIL) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 })
  }

  let formData: FormData
  try {
    formData = await request.formData()
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid upload." }, { status: 400 })
  }

  const result = await acceptImageUpload({
    actor: { role: "admin", email: session.email },
    formData,
    kind: String(formData.get("kind") ?? "inline"),
  })
  return NextResponse.json(result.body, { status: result.status })
}
