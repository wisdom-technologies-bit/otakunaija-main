import { drizzle } from 'drizzle-orm/neon-serverless'
import { drizzle as drizzleNode } from 'drizzle-orm/node-postgres'
import { Pool } from '@neondatabase/serverless'
import { createLocalPool } from '@/lib/db/local'
import { isLocalDatabaseUrl } from '@/lib/db'
import * as schema from './schema'

if (!process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL is not set')
}

const connectionString = process.env.DATABASE_URL

// Local Postgres (scripts/dev-db) cannot speak the Neon WebSocket proxy, so the
// node-postgres driver is used when DATABASE_URL is a loopback host. Production
// keeps the Neon serverless pool untouched.
export const db = isLocalDatabaseUrl(connectionString)
  ? drizzleNode(createLocalPool(connectionString), { schema })
  : drizzle(new Pool({ connectionString }), { schema })
