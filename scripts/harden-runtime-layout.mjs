#!/usr/bin/env node
/**
 * Make the build tree safe for Enzonic's runtime packaging.
 *
 * Enzonic ships node_modules as real directories and drops symlinks. That is
 * how `@swc/helpers` went missing first, and then `@next/env`:
 *
 *   Error: Cannot find module '@next/env'
 *   Require stack: /var/task/node_modules/next/dist/server/config.js
 *
 * `pnpm-workspace.yaml` now installs a hoisted, npm-style tree, so every
 * package is a real directory. One kind of link survives that install:
 *
 *   `.next/node_modules/<pkg>-<hash>` — Turbopack's aliases for the server
 *   externals it does not bundle (pg, prettier, @aws-sdk/client-s3). The
 *   runtime imports the alias by name, so a dropped link is a 500 on every
 *   page: "Failed to load external module pg-<hash>".
 *
 * Replace each alias with a real copy, then assert that every dependency `next`
 * declares resolves from inside next. A layout regression then fails the build
 * with the module named, instead of a crashed server after deploy.
 *
 * `node_modules/.bin` is deliberately left alone: those entries are symlinks to
 * entry files that import siblings with relative paths, so copying the target
 * in place breaks them (vitest's shim then looks for .bin/dist/cli.js). Nothing
 * at runtime uses .bin — the platform runs its own server.js.
 */
import { cp, lstat, readdir, readFile, realpath, rm, stat } from "node:fs/promises"
import { createRequire } from "node:module"
import path from "node:path"

const ROOT = process.cwd()
const MAX_DEPTH = 4

let copied = 0
let kept = 0

async function replaceLink(linkPath) {
  const relative = path.relative(ROOT, linkPath)
  const stats = await lstat(linkPath).catch(() => null)
  if (!stats) return
  if (!stats.isSymbolicLink()) return

  const real = await realpath(linkPath).catch(() => null)
  const target = real ? await stat(real).catch(() => null) : null

  if (!real || !target || linkPath.startsWith(real + path.sep)) {
    kept += 1
    console.warn(`[runtime-layout] kept ${relative} as a link: its target is not in the bundle`)
    return
  }

  try {
    await rm(linkPath, { force: true })
    await cp(real, linkPath, { recursive: target.isDirectory(), dereference: true })
    copied += 1
  } catch (error) {
    kept += 1
    console.warn(`[runtime-layout] could not copy ${relative}: ${error.message}`)
  }
}

/** Copy every link directly under `dir`, including inside scoped packages. */
async function hardenExternals(dir, depth = 0) {
  if (depth > 1) return
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
  for (const entry of entries) {
    const child = path.join(dir, entry.name)
    if (entry.isSymbolicLink()) {
      await replaceLink(child)
    } else if (entry.isDirectory()) {
      await hardenExternals(child, depth + 1)
    }
  }
}

/** Every dependency `next` declares must resolve from next's own directory. */
async function nextDependenciesThatDoNotResolve() {
  const nextDir = path.join(ROOT, "node_modules", "next")
  const manifest = await readFile(path.join(nextDir, "package.json"), "utf8").catch(() => null)
  if (!manifest) {
    console.warn("[runtime-layout] node_modules/next is absent, skipping the resolution check")
    return []
  }

  const { dependencies = {}, optionalDependencies = {} } = JSON.parse(manifest)
  const require = createRequire(path.join(nextDir, "dist", "server", "config.js"))

  const resolves = (name) => {
    try {
      require.resolve(name)
      return true
    } catch {
      return false
    }
  }

  for (const name of Object.keys(optionalDependencies)) {
    if (!resolves(name)) console.log(`[runtime-layout] optional dependency ${name} is absent`)
  }

  const missing = Object.keys(dependencies).filter((name) => !resolves(name))
  if (missing.length === 0) {
    console.log(`[runtime-layout] next resolves all ${Object.keys(dependencies).length} of its dependencies`)
  }
  return missing
}

// Check the install before touching it, so a broken link cannot mask a missing
// package (or the other way round).
const missing = await nextDependenciesThatDoNotResolve()

await hardenExternals(path.join(ROOT, ".next", "node_modules"))

console.log(`[runtime-layout] dereferenced ${copied} link(s), ${kept} left in place`)

if (missing.length > 0) {
  console.error(
    `[runtime-layout] next cannot resolve ${missing.join(", ")} from node_modules/next. ` +
      "The deployed bundle would crash on boot.",
  )
  process.exit(1)
}
