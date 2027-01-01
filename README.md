# Actuarial AI Monitor

A public index of actuarial AI updates, case studies, tools, and research. GitHub Pages serves `docs/`. Public snapshots originate in an external collection and editorial workflow.

[Explore updates](https://ferryhe.github.io/AI-Actuarial-CaseStudy/?range=all#updates) · [Browse sources](https://ferryhe.github.io/AI-Actuarial-CaseStudy/sources/) · [Quarterly Radar](https://ferryhe.github.io/AI-Actuarial-CaseStudy/radar/) · [IAA Proposals](https://ferryhe.github.io/AI-Actuarial-CaseStudy/contributions/)

## Reading the Monitor

[Excel Conversion](docs/excel/index.html) has a searchable project directory and a [latest updates view](docs/excel/index.html?view=updates). Each project links to its own activity, commit history and releases. The dated [project snapshot](docs/excel/projects.json) records the default-branch tip and latest published release where available. Monitor reviews are matched by GitHub owner and repository when the updates view opens. The snapshot is refreshed separately from the general feed. Listing a project does not establish numerical equivalence with Excel.

For an example, [search all updates for zero-inflated counts](https://ferryhe.github.io/AI-Actuarial-CaseStudy/?range=all&q=zero-inflated+counts#updates), then open the separate [two-stage TabPFN proposal](https://ferryhe.github.io/AI-Actuarial-CaseStudy/contributions/two-stage-tabpfn.html). The update title leads to the original IFoA report. The proposal has a return link to the proposal list. The experiment used synthetic counts, and the review checked the published result tables. Real-portfolio validation remains a separate step. The proposal is an editorial recommendation from the Monitor.

Updates defaults to a rolling seven-day window. Choose All dates for the full snapshot. Filtering uses the Monitor inclusion date in US Eastern Time, which can differ from the original source date shown when available. Globe shading and Top matches count matching updates by publisher location. International and unclassified sources remain in the directory and overall totals. Unclassified updates can also be selected. Updates search matches a case-insensitive text fragment in event titles and summaries, source name, topic and displayed location. Sources search matches fragments in source names and summaries, topic and displayed location. Updates uses a lightweight filter index and loads up to 15 matching details per page. Quarterly Radar is a selected source-date archive and offers a Markdown download for each selected quarter.

The [full JSON feed](docs/data/updates.json), [source catalog](docs/data/sources.json), [IAA contribution review](docs/data/iaa-brief.md), and [Quarterly Radar archive](docs/data/quarterly-radar.md) are available directly. Source IDs join updates to source profiles across the feed and indexes. Each update detail ID is a SHA-256 hash of its serialized content, so changing the detail changes its ID.

The December 10 [reviewed findings](docs/contributions/review-2026-12-10.md) and [English candidate archive](docs/contributions/iaa-candidate-entries-2026-12-10.md) preserve editorial candidates, including duplicates and items held for further review. The Monitor publishes the two-stage update and [Non-Life Pricing Agent](https://ferryhe.github.io/AI-Actuarial-CaseStudy/contributions/non-life-pricing-agent.html). These are reviewed proposals and editorial recommendations. An official IAA entry requires submission through the IAA process and acceptance there.

The globe uses [Natural Earth](https://www.naturalearthdata.com/) land data, including [1:110m boundaries](https://github.com/nvkelso/natural-earth-vector/blob/master/geojson/ne_110m_admin_0_countries.geojson) and the bundled D3 geographic projection library. Source material, code, model weights and datasets may have different copyright and reuse terms. Check each original source before reuse. To suggest a correction, [open an issue](https://github.com/ferryhe/AI-Actuarial-CaseStudy/issues/new) with the relevant Monitor and original source links and evidence for the change.

## Preview and verification

A clean public clone needs Node.js 22.18 or newer for local verification and preview. Both commands run directly from the repository root without installing packages, building the site, or accessing a token, database or collector.

```sh
node scripts/apply_editorial_reviews.ts --check
node scripts/preview.ts
```

Open http://127.0.0.1:8765/ for the preview. If that port is busy, run `node scripts/preview.ts 0` and open the printed URL. The check is read-only. GitHub Pages serves the static files under `docs/`. See the [test guide](tests/README.md) for the Node.js matrix, Playwright tests and index measurements.

## Versions and dependencies

| Tool | Version | Use |
| --- | --- | --- |
| Node.js | 26.15.1 in [`.nvmrc`](.nvmrc) | Development. CI also tests the minimum 22.18.0 and the 24.x line. |
| npm | 12.2.3 on Node.js 26 | Install from [the lockfile](package-lock.json) with `npm ci`. Compatibility jobs use the npm bundled with Node.js. |
| TypeScript / @types/node | 7.1.2 / 22.20.8 | Compile the site and check scripts against the oldest supported Node.js major. |
| Playwright | 1.66.1 | Test in headless Chromium on CI or reuse installed Chrome with `npm run test:browser -- --channel chrome`. |
| d3-array / d3-geo | 3.2.5 / 3.1.2 | Render the globe from local scripts. The browser build copies both scripts and their licenses to [`docs/vendor/`](docs/vendor/). |

Use a full Git checkout and tar for the historical tests. Run `npm run build:browser` after changing browser sources or D3, then `npm run check:browser` to verify the published files. The site needs no package registry or CDN at runtime.

## Maintainer regeneration and editorial reviews

Publish a discovery in Updates before adding its IAA proposal. Confirm the original URL on the live feed, including for manually reviewed papers. Reuse an existing update when it already covers the same resource. In `docs/contributions/approved-brief.md`, put the original link first and the proposal detail link on the same line. The publisher checks that the original URL matches an update. Dated Markdown archives are exempt.

The collector and snapshot generator are external to this public repository. Editorial review manifests and English IAA candidate drafts are stored independently under [`docs/contributions/`](docs/contributions/). The December 10 review adds six distinct editorial update records (including a provisional provenance lead) and five candidate entries. The records describe editorial review dates. Official IAA submissions follow the IAA process.

The local build runs the TypeScript publisher and checks its output. After regenerating a snapshot separately, run `node scripts/apply_editorial_reviews.ts` and then `node scripts/apply_editorial_reviews.ts --check`. The publisher reapplies reviewed events to the feed and filter index, rebuilds content-addressed details and search, and restores the approved brief section from the independently stored fragment. The check also verifies source and Radar consistency. Preserve `docs/contributions/` and homepage review links, and manually review generated output and links before publication. Quarterly Radar remains a selected source-date archive. Historical tutorial discoveries and governance reviews do not count as new quarterly publications.
