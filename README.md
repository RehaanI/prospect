# SpotScore

Before you sign a lease, drop a pin and see who you are up against and how to beat them.

Built for the Claude Community x Tavily Build Day, Seattle. Track 2: Main Street.

Drop a pin on the Seattle map (or type an address), say what you want to open, and in about 30 seconds you get:

- every nearby competitor on the map with a **Strength** and **Threat** score built from live web reviews
- an **Exposure estimate** of how many people pass the spot, from what surrounds it
- **What's coming**: live local news that changes the outlook
- a **Location score** with a visible breakdown, a verdict, and three ways to win

Every number shows its work and every claim links to its source. If nothing is found on a competitor, it says "Not enough data" rather than guessing.

## Run it

```bash
npm install
cp .env.example .env.local   # add TAVILY_API_KEY and ANTHROPIC_API_KEY
npm run dev
```

Open http://localhost:3000. Without keys the map, competitors and exposure estimate still work (they use free OpenStreetMap data); scoring needs both keys.

Add `?demo=1` to the URL to serve saved results instantly. Every complete run is saved to `data/cache.json`, keyed by pin (rounded to 4 decimal places) and business type; demo mode also accepts a saved run within 150 m of where you click.

## The four Tavily skills

Each Tavily-backed panel carries a badge naming the skill it follows, and the loading card shows the same four as steps. The skill guides are `tavily-entity`, `tavily-list`, `tavily-search` and `tavily-research` from `tavily-ai/skills`; the calls live in `lib/tavily.ts` and the steps in `lib/pipeline.ts`.

| Skill | Panel | What the backend does |
|---|---|---|
| Entity | Who's nearby | Builds a profile for the 5 rivals with the highest starting threat (average strength x proximity, so the 5 closest). It identifies the business first: a search on the name, then a second identifier has to agree with it (the mapped street address, its own domain, or the neighbourhood). Later searches carry that identifier, and the business's own site is read in full. A rival that cannot be told apart from a namesake gets no profile. The other rivals count at an assumed strength of 50. Output JSON and the Strength formula are unchanged. |
| List | What's coming: Opened, opening and closed | Four search angles (openings, closings, announcements, round-up pages), the two best pages read in full, then one table: name, status, date, address, source. Rows are merged by name, capped at 8, and dropped if their source URL is not a page that was actually read. Blank cells stay blank. Rows whose address geocodes within 3 km get a dashed pin. The panel says the list is not complete. |
| Search | What's coming | Advanced depth, 10 results per query. Two neighbourhood news searches (development, and this kind of business opening or closing) plus one for what residents say the area lacks, limited to the past year. |
| Research | Deep report | `POST /api/research` starts a Tavily `/research` job for the pin and business type and `GET /api/research` polls it. It runs only when the button is pressed, takes a minute or two, and is not part of the score. A report with no sources is not shown. Finished reports are saved in `data/cache.json`. |

Nothing is shown without a source URL: list rows, news points, resident wants, rival strengths and weaknesses, and the report all link to the page they came from.

## Heat map: the best areas in the city

Pick a kind of business and press "Show me the best areas in Seattle". `POST /api/heatmap` cuts the city into 400 m squares and scores each one from OpenStreetMap alone:

- **Busy street**: the same exposure formula as a full scan, from what is mapped within 400 m.
- **Space from rivals**: the same competition formula, with every place of that kind within 800 m counted at the assumed average strength of 50 (no reviews are read).
- **Score** = `(0.35 x exposure + 0.30 x competition) / 0.65`, the full-scan weights for the two parts the map can supply.

The three best squares that have at least 5 shops or places to eat nearby, and are at least 1.5 km apart, are marked 1 to 3. Tapping one runs a full scan there. The heat map is a starting point, not a verdict: it reads no reviews and no news.

The city-wide surroundings are fetched once (about 15 seconds) and kept in `data/city-points.json` for 30 days.

## How it works

`POST /api/analyze` with `{ lat, lon, businessType }` returns a Server-Sent Events stream: `site`, `competitors`, `exposure`, `competitor_score` (one per competitor), `momentum`, `verdict`, `done`, `error`.

| Step | Source | Code |
|---|---|---|
| Address and neighbourhood | Nominatim | `lib/geo.ts` |
| Competitors (800 m) and surroundings (400 m) | Overpass / OpenStreetMap | `lib/overpass.ts` |
| Reviews and local news | Tavily search and extract | `lib/tavily.ts` |
| Sub-scores and evidence as JSON | Claude (Haiku per competitor, Sonnet for the verdict) | `lib/claude.ts` |
| Every final number | Plain code | `lib/scoring.ts` |
| Orchestration, time budget, failure handling | | `lib/pipeline.ts` |

Claude never picks a final score. It returns sub-scores and evidence through structured outputs; evidence URLs that were not in the search results it was given are dropped, and a strength or weakness with no source is not shown.

### Scoring

```
strength    = 0.5 * sentiment + 0.3 * ratingNorm + 0.2 * buzzPts      (buzz: low 30, medium 60, high 90)
threat      = strength * proximity                                     (1.0 within 100 m, falling to 0.2)
competition = max(0, 100 - sumOfThreats / 8)
location    = 0.35 * exposure + 0.30 * competition + 0.20 * gap + 0.15 * momentum
```

The exposure estimate is four parts of up to 25 points each (transit, daytime crowd, residents, street life), counted from OpenStreetMap. It is an estimate, not measured foot traffic.

### When things fail

- Overpass is asked on the main public instance first; if it is slow or down, three other public instances are tried and the first answer wins.
- No competitors within 800 m: the search widens once to 1,500 m and says so.
- A failed Tavily or Claude call marks that one competitor "Not enough data"; the run continues.
- The run is capped at 60 seconds and returns what it has.

## Deploy

Deploy to Vercel as a standard Next.js app and set the two environment variables. The filesystem there is read-only, so new runs are not saved, but the `data/cache.json` you commit is still served in demo mode.
