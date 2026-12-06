import { readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

/**
 * The desktop "Discover" strip was removed from the sticky header on purpose.
 *
 * It was a second header row (desktop only) carrying a Sparkles "Discover"
 * label and the CATEGORIES pills. It made the sticky header ~52 px taller, so
 * the homepage hero started lower on the page, and on short laptop viewports it
 * read as if the pills were covering the featured headline.
 *
 * Category browsing is still reachable on desktop through the site footer and
 * through the mobile menu's "Explore by mood" block, so the strip is not needed
 * for reachability. This test keeps it from quietly coming back.
 *
 * A DOM test is not possible here: vitest runs in the `node` environment with no
 * jsdom and no testing-library, so - like player-watchdog-wiring.test.ts - this
 * test reads the component source instead.
 */

const HEADER = path.join(process.cwd(), 'components', 'site-header.tsx')
const FOOTER = path.join(process.cwd(), 'components', 'site-footer.tsx')

const header = readFileSync(HEADER, 'utf8')
const footer = readFileSync(FOOTER, 'utf8')

describe('site header: desktop Discover strip', () => {
  it('does not render the desktop Discover row', () => {
    expect(header).not.toContain('Discover')
  })

  it('does not render the pill row that carried the Hot badge', () => {
    expect(header).not.toContain('>Hot<')
    expect(header).not.toContain('bg-card/30 md:block')
  })

  it('keeps the mobile "Explore by mood" block', () => {
    expect(header).toContain('Explore by mood')
  })

  it('keeps the mobile menu linking to every category', () => {
    const mobileBlock = header.slice(header.indexOf('Explore by mood'))
    expect(mobileBlock).toContain('CATEGORIES.map')
    expect(mobileBlock).toContain('/blog?category=')
  })
})

describe('site header: category reachability on desktop', () => {
  it('still exposes a category link for each CATEGORIES entry in the footer', () => {
    const categories = ['Shonen', 'Romance', 'Action', 'Guides']
    expect(footer).toContain('CATEGORIES.map')
    expect(footer).toContain('/blog?category=')
    for (const category of categories) {
      expect(footer).not.toContain(`/blog?category=${category}`)
    }
  })
})
