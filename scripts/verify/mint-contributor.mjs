/**
 * Mints a contributor session cookie for local verification only.
 *
 * Mirrors lib/contributors/auth.ts (payload + HMAC-SHA256, base64url) so a
 * browser check can act as a signed-in writer. Reads CONTRIBUTOR_SESSION_SECRET
 * from the environment, sourced from .env.local by the caller, and never prints
 * it.
 *
 *   node scripts/verify/mint-contributor.mjs <contributorId> <sessionVersion>
 */
import { createHmac } from "node:crypto"

const id = Number(process.argv[2] ?? 1)
const version = Number(process.argv[3] ?? 1)
const secret = (process.env.CONTRIBUTOR_SESSION_SECRET ?? "").trim().toLowerCase()
if (!secret) {
  console.error("CONTRIBUTOR_SESSION_SECRET is not set")
  process.exit(1)
}

const ttlDays = 14
const exp = Date.now() + ttlDays * 24 * 60 * 60 * 1000
const body = JSON.stringify({ typ: "contributor", v: 1, cid: id, sv: version, exp })
const payload = Buffer.from(body, "utf8").toString("base64url")
// The app imports the hex STRING as the raw HMAC key, not the decoded bytes.
const signature = createHmac("sha256", secret).update(payload).digest("base64url")
process.stdout.write(`${payload}.${signature}`)
