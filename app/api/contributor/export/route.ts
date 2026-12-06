import { getContributor } from "@/lib/contributors/session"
import { exportContributorData } from "@/lib/contributors/repo"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * JSON export of everything we hold about the signed-in contributor.
 * Scoped to the session: there is no id parameter, so it cannot be pointed at
 * another account.
 */
export async function GET() {
  const contributor = await getContributor()
  if (!contributor) {
    return new Response(JSON.stringify({ error: "Sign in to export your data." }), {
      status: 401,
      headers: { "content-type": "application/json" },
    })
  }

  const data = await exportContributorData(contributor.id)
  if (!data) {
    return new Response(JSON.stringify({ error: "Account not found." }), {
      status: 404,
      headers: { "content-type": "application/json" },
    })
  }

  return new Response(JSON.stringify(data, null, 2), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "content-disposition": `attachment; filename="otakunaija-contributor-${contributor.id}.json"`,
      "cache-control": "no-store",
    },
  })
}
