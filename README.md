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

A clean public clone can preview the static snapshot without a token, local database or collector. Use [uv](https://docs.astral.sh/uv/) and Node.js 22.18 or newer. Python 3.13 is the minimum supported version. The repository pins Python 3.14 for development and for the publication tools once both CI jobs pass. GitHub Pages serves static files and needs no Python runtime.

Run these commands from the repository root.

```sh
uv run --locked --no-dev python -B scripts/apply_editorial_reviews.py --check
uv run --locked --no-dev python -m http.server 8765 --bind 127.0.0.1 --directory docs
```

Open http://127.0.0.1:8765/ for the preview. The check is read-only and needs no npm install or build. With a supported Python already on `PATH`, both commands also work without the `uv run --locked --no-dev` prefix. See the [test guide](tests/README.md) for Ruff, Playwright and the CI matrix.

## Maintainer regeneration and editorial reviews

Publish a discovery in Updates before adding its IAA proposal. Confirm the original URL on the live feed, including for manually reviewed papers. Reuse an existing update when it already covers the same resource. In `docs/contributions/approved-brief.md`, put the original link first and the proposal detail link on the same line. The publisher checks that the original URL matches an update. Dated Markdown archives are exempt.

The collector and snapshot generator are external to this public repository. Editorial review manifests and English IAA candidate drafts are stored independently under [`docs/contributions/`](docs/contributions/). The December 10 review adds six distinct editorial update records (including a provisional provenance lead) and five candidate entries. The records describe editorial review dates. Official IAA submissions follow the IAA process.

The current local build runs the public editorial apply followed by the check. The standalone commands remain available: after other snapshot regeneration, run `python scripts/apply_editorial_reviews.py` before publishing, then `python -B scripts/apply_editorial_reviews.py --check`. The public Python bridge invokes the TypeScript publisher using Node.js 22.18 or newer. It reapplies reviewed events to the feed and filter index, rebuilds content-addressed details and search, and restores the approved brief section from the independently stored fragment. The check also verifies source and Radar consistency. Preserve `docs/contributions/` and homepage review links, and manually review generated output and links before publication. Quarterly Radar remains a selected source-date archive. Historical tutorial discoveries and governance reviews do not count as new quarterly publications.
