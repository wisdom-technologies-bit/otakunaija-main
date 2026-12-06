-- =============================================================================
-- LOCAL DEVELOPMENT ONLY - seed data for scripts/dev-db
--
-- One markdown "old" post (the baseline for the reader-page DOM diff), one
-- contributor with a draft and a published article, and a handful of qualified
-- view rows so the dashboard KPIs and chart have something to draw.
--
-- Idempotent: re-running it does not duplicate rows.
-- =============================================================================

INSERT INTO posts (slug, title, excerpt, content, cover_image, category, author, tags, featured, trending, views, read_time, published_at)
VALUES (
  'solo-leveling-season-3-everything-we-know',
  'Solo Leveling Season 3: Everything We Know So Far',
  'A complete round-up of every confirmed detail about Solo Leveling season 3, from the studio and staff to the story arcs the anime is likely to adapt next.',
  $md$## What we know

Solo Leveling's second season ended on a cliffhanger that left anime-only viewers reeling. Here is everything confirmed so far about a possible third season.

### The studio and staff

- **Studio:** A-1 Pictures
- **Director:** Shunsuke Nakashige
- **Music:** Hiroyuki Sawano

> The production committee has not announced a third season, so treat every date below as unconfirmed.

### Release window

| Region | Expected window | Notes |
| --- | --- | --- |
| Japan | 2027 | Unconfirmed |
| Global streaming | Same day | Simulcast expected |

### What the story covers next

The next arc introduces the Monarchs and raises the stakes considerably. Readers of the webtoon will recognise the Jeju Island material.

1. The Monarchs awaken
2. Jinwoo's shadow army grows
3. The international guilds arrive

![Jinwoo standing in a shadowy gate](/placeholder.svg?height=600&width=900)

For now, the safest thing to say is that a third season is likely but unannounced.
$md$,
  '/placeholder.svg?height=600&width=900',
  'News',
  'OtakuNaija Team',
  ARRAY['Solo Leveling', 'News'],
  true,
  true,
  1200,
  6,
  now() - interval '40 days'
)
ON CONFLICT (slug) DO NOTHING;

INSERT INTO posts (slug, title, excerpt, content, cover_image, category, author, tags, featured, trending, views, read_time, published_at)
VALUES (
  'best-shonen-anime-for-beginners',
  'The Best Shonen Anime for Beginners in 2026',
  'Twelve shonen anime that are easy to start, easy to finish, and impossible to stop watching, picked for people who have never watched anime before.',
  $md$## Start here

If you have never watched anime, shonen is the friendliest doorway. These shows are long enough to live in and short enough to finish.

- **Fullmetal Alchemist: Brotherhood** - the safest recommendation in the medium
- **Jujutsu Kaisen** - modern, fast, gorgeous
- **Demon Slayer** - the animation is the argument

### A note on filler

Some long runners pad their episode counts. The list above avoids that problem almost entirely.
$md$,
  '/placeholder.svg?height=600&width=900',
  'Shonen',
  'OtakuNaija Team',
  ARRAY['Shonen', 'Guides'],
  false,
  false,
  340,
  5,
  now() - interval '10 days'
)
ON CONFLICT (slug) DO NOTHING;

INSERT INTO contributors (email, display_name, slug, bio, trust_level, status, terms_version, terms_accepted_at)
VALUES (
  'writer@example.com',
  'Ada Writer',
  'ada-writer',
  'Anime writer covering shonen and sports series.',
  1,
  'active',
  '2026-02-01-draft-1',
  now() - interval '20 days'
)
ON CONFLICT (email) DO NOTHING;

INSERT INTO contributor_submissions (contributor_id, title, excerpt, content_md, category, tags, status, word_count)
SELECT c.id,
       'Why Sports Anime Deserve More Respect',
       'Sports anime are treated as a lesser genre, and that reputation is unfair. Here is why the best of them belong in any serious conversation about the medium.',
       $md$## The reputation problem

Sports anime carry a reputation for being formulaic. That reputation is at least a decade out of date.

### What changed

Modern sports series treat the sport as a language for character drama rather than a plot device.

- Haikyuu!! made volleyball legible to people who had never watched a match
- Ping Pong the Animation made the sport a metaphor for talent itself
- Run with the Wind made running feel like grief

### The case for respect

The genre has produced some of the most disciplined storytelling in anime. That is worth saying out loud.
$md$,
       'Shonen',
       ARRAY['Sports', 'Opinion'],
       'draft',
       120
  FROM contributors c
 WHERE c.email = 'writer@example.com'
   AND NOT EXISTS (
     SELECT 1 FROM contributor_submissions s
      WHERE s.contributor_id = c.id AND s.title = 'Why Sports Anime Deserve More Respect'
   );

INSERT INTO contributor_submission_events (submission_id, actor_type, actor, action, detail)
SELECT s.id, 'contributor', 'writer@example.com', 'created', '{}'::jsonb
  FROM contributor_submissions s
 WHERE s.title = 'Why Sports Anime Deserve More Respect'
   AND NOT EXISTS (
     SELECT 1 FROM contributor_submission_events e
      WHERE e.submission_id = s.id AND e.action = 'created'
   );

-- The contributor owns the beginner guide, so the dashboard has a published
-- article with real view numbers.
UPDATE posts
   SET contributor_id = (SELECT id FROM contributors WHERE email = 'writer@example.com')
 WHERE slug = 'best-shonen-anime-for-beginners'
   AND contributor_id IS NULL;

-- Raw view events for the last 45 days. Every fourth visitor is disqualified so
-- the "why qualified differs" explainer has something to explain.
INSERT INTO post_view_events (post_id, day, visitor_hash, qualified, dwell_ms, reason)
SELECT p.id,
       d::date,
       md5(p.slug || d::text || v::text) || md5(v::text || d::text || p.slug),
       (v % 4) <> 0,
       12000,
       CASE WHEN (v % 4) = 0 THEN 'short_dwell' ELSE NULL END
  FROM posts p
  CROSS JOIN generate_series(current_date - 44, current_date, interval '1 day') AS d
  CROSS JOIN generate_series(1, 6) AS v
 WHERE p.slug = 'best-shonen-anime-for-beginners'
ON CONFLICT (post_id, day, visitor_hash) DO NOTHING;

INSERT INTO post_daily_qualified_views (post_id, day, qualified_uniques, raw_events)
SELECT p.id,
       d::date,
       22 + (extract(day from d)::int % 5) * 4,
       40 + (extract(day from d)::int % 7) * 6
  FROM posts p
  CROSS JOIN generate_series(current_date - 44, current_date, interval '1 day') AS d
 WHERE p.slug IN ('solo-leveling-season-3-everything-we-know', 'best-shonen-anime-for-beginners')
ON CONFLICT (post_id, day) DO NOTHING;

-- A suspended contributor: the studio must block them on the next request.
INSERT INTO contributors (email, display_name, slug, status, terms_version, terms_accepted_at)
VALUES ('suspended@example.com', 'Sam Suspended', 'sam-suspended', 'suspended', '2026-02-01-draft-1', now())
ON CONFLICT (email) DO UPDATE SET status = 'suspended';
