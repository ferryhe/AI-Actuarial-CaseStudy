# Public v1 contract and baseline

From a regular clone with the fixture commits available, use Node.js 22.18 or newer, Python 3.9 or newer, and Git. Set `PYTHON` to the interpreter executable if it is named `python3` on your system.

```sh
npm ci
npm run check:types
npm test
```

`contracts/v1.ts` exports runtime type guards for unknown JSON and the TypeScript types inferred from those guards. The full feed, filter index, Sources catalog and Radar index require `schema_version: 1`. Individual update details, search maps and quarter arrays inherit v1 from their parent artifact. Their existing file bodies have no version field. Each detail uses its content-addressed filename and each search map uses the filename from the filter index.

Source profiles used in the feed and catalog have a summary. Lightweight source records in filter and Radar indices do not require one. Missing country means unclassified. Exact source dates and publication labels are optional event fields that remain distinct from the observation date. On the feed and filter index, `last_run` and `last_attempt` can be omitted or explicitly null. A populated `last_run` represents a recorded run with successful checks. A populated `last_attempt` can report zero successful checks. Existing records with only `last_run` still validate. The guards leave unknown additive fields and the input itself intact. File joins, active filenames and consistency across public artifacts are checked by the baseline.

## Replaying the baseline

The fixture is the public revision `8a366bacd61673a6503f5efdddc5d7e2c0ed7c0b`. The tests export it into a temporary directory and compare Node serialization with the archived Python publisher output and raw public bytes. Equality covers the ordered feed and index, all 23 content-addressed details, and the named search file, including two-space indents, UTF-8 and the final LF. The replay also checks source and event identities, geography, ordered pagination, Radar membership, the contribution links and a clean HTTP preview under the project path. The expected fixture has 25 sources, 23 distinct updates, 18 assigned, 5 unclassified, US 7, GB 4, pages of 15 and 8, and Q2/Q3/Q4 with 1/2/7 members.

The pinned brief points to two proposal pages and two dated archives. Removing the approved block in the temporary copy reproduces the #10 baseline gap. The existing editorial check reports 26 files and 0 stale, and apply reports 0 updated. The block stays missing. The replay leaves the public checkout untouched.

The measurement uses the script from `87949d7e2c0bf844ecac4434c351a5222fdab771` against the pinned public fixture twice. Both runs are read-only and produce identical results. The original browser trace records the 15 and 8 detail requests, the named search index on first input, and independent Sources and Radar loading. [Measurement and browser trace from PR #24](https://github.com/ferryhe/AI-Actuarial-CaseStudy/pull/24)

## Comparing the parallel editorial publisher

`npm run test:publisher` archives the same public fixture and compares its Python publisher with the TypeScript candidate in temporary copies. It checks the pinned 26 files, then replays curated and new events with tied observation dates, Unicode, mixed input newlines, and optional and additive fields. It compares the entire repaired docs tree byte for byte and checks the canonical bytes against the detail and search filenames. It also checks the read-only failure paths, reruns and repair with the previous Python command.

Use Node.js 22.18 or newer to run the candidate directly. Point `--docs` at a disposable copy for apply or check.

```sh
node scripts/apply_editorial_reviews.ts --docs /path/to/docs-copy --check
node scripts/apply_editorial_reviews.ts --docs /path/to/docs-copy
```

Without `--docs`, the command uses the repository's `docs/` beside `scripts/`, regardless of the working directory. Both commands compare text after normalizing newlines. The canonical JSON uses UTF-8, two-space indentation and a final LF for hashing. Newly written files use CRLF on Windows and LF on other platforms, matching Python. Existing current files keep their original newlines. The ordinary publication command remains `python scripts/apply_editorial_reviews.py`.

## Building and testing the browser

After `npm ci`, run `npm run build:browser` to compile `site.ts`, `globe.ts` and the shared v1 guards into the checked-in JavaScript under `docs/`. Run `npm run check:browser` to compare a fresh build with those files byte for byte. The site serves these static modules on GitHub Pages.

```sh
python -m pip install playwright==1.59.0
python -m playwright install chromium
npm run test:browser
```

Run `npm run test:browser -- --channel chrome` if Chrome is already installed. The smoke serves the current static browser assets and pinned public data under `/AI-Actuarial-CaseStudy/`. To replay the original reader, pass `--docs` with the path to the pinned revision's extracted `docs/`. The test covers the four public views, representative legacy links, the globe and filters, and the exact JSON requests for initial Updates, pagination and first search.

## Acceptance inventory

[`inventory.json`](inventory.json) maps the 52 original Epic #23 IDs to their linked issue checkboxes in order. Each item records its original expectation, stage and the observed automated part (A), manual part (M), or both (B). Results cover the pinned baseline, public contract and browser checks. Later candidate releases and private-workspace fixtures require their own verification. [Epic #23 regression register](https://github.com/ferryhe/AI-Actuarial-CaseStudy/issues/23)

| Evidence key | Command or record |
| --- | --- |
| `baseline` | `node tests/baseline.test.mjs`. The output lists the IDs, replay observations, byte measurements and pinned revision. |
| `browser` | `npm run test:browser`. Includes the real Chromium project-subpath smoke and pinned browser behavior. |
| `contract` | `node tests/contract.test.mjs` and `npm run check:types`. Includes positive and negative v1 inputs and the R15.1 metadata shapes. |
| `pr24` | [Original merged measurement report and browser trace](https://github.com/ferryhe/AI-Actuarial-CaseStudy/pull/24). |

`npm run check:inventory` validates the inventory structure and allows pending items. `npm run check:inventory -- --complete` requires a passing record for every required evidence part and is expected to fail at this stage. The recorded results distinguish observed failures and partial checks from unrun work.
