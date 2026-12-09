/**
 * Mints a signed session cookie for local verification only.
 *
 * Reads SESSION_SECRET from the environment (sourced from .env.local by the
 * caller) and prints the cookie value. Never prints the secret.
 *
 *   node scripts/verify/mint-session.mjs support@otakunaija.name.ng
 */
import { createHmac } from "node:crypto"

const email = (process.argv[2] ?? "").toLowerCase()
if (!email) {
  console.error("usage: node scripts/verify/mint-session.mjs <email>")
  process.exit(1)
}
const secret = process.env.SESSION_SECRET
if (!secret) {
  console.error("SESSION_SECRET is not set")
  process.exit(1)
}

const payload = Buffer.from(JSON.stringify({ email, exp: Date.now() + 7 * 864e5 })).toString("base64url")
const sig = createHmac("sha256", secret).update(payload).digest("base64url")
process.stdout.write(`${payload}.${sig}`)
