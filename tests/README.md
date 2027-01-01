# Public v1 contract and baseline

Use a full Git clone with the fixture commits available, Node.js 22.18 or newer and uv. Run these commands from the repository root. The default Python is 3.14. CI runs the same tests with Python 3.13 and 3.14.

```sh
uv sync --locked
uv run --locked ruff check
uv run --locked ruff format --check
npm ci
npm run check:types
npm run check:browser
uv run --locked npm test
```

On Windows, use `npm.cmd` in place of `npm` after `uv run --locked`. To test the minimum version, set `UV_PYTHON=3.13` for the commands above and the browser tests, then unset it and run `uv sync --locked` to restore 3.14. Leave `PYTHON` unset unless deliberately overriding the interpreter for the Node tests.

Run `uv run --locked ruff format` to format Python files. Manage development dependencies with `uv add --dev` and commit both `pyproject.toml` and `uv.lock`.

`contracts/v1.ts` exports runtime type guards for unknown JSON and the TypeScript types inferred from those guards. The full feed, filter index, Sources catalog and Radar index require `schema_version: 1`. Individual update details, search maps and quarter arrays inherit v1 from their parent artifact. Their existing file bodies have no version field. Each detail uses its content-addressed filename and each search map uses the filename from the filter index.

Source profiles used in the feed and catalog have a summary. Lightweight source records in filter and Radar indices do not require one. Missing country means unclassified. Exact source dates and publication labels are optional event fields that remain distinct from the observation date. On the feed and filter index, `last_run` and `last_attempt` can be omitted or explicitly null. A populated `last_run` represents a recorded run with successful checks. A populated `last_attempt` can report zero successful checks. Existing records with only `last_run` still validate. The guards leave unknown additive fields and the input itself intact. File joins, active filenames and consistency across public artifacts are checked by the baseline.

## Replaying the baseline

The fixture is the public revision `8a366bacd61673a6503f5efdddc5d7e2c0ed7c0b`. The tests export it into a temporary directory and compare Node serialization with the archived Python publisher output and raw public bytes. Equality covers the ordered feed and index, all 23 content-addressed details, and the named search file, including two-space indents, UTF-8 and the final LF. The replay also checks source and event identities, geography, ordered pagination, Radar membership, the contribution links and a clean HTTP preview under the project path. The expected fixture has 25 sources, 23 distinct updates, 18 assigned, 5 unclassified, US 7, GB 4, pages of 15 and 8, and Q2/Q3/Q4 with 1/2/7 members.

The pinned brief points to two proposal pages and two dated archives. Removing the approved block in the temporary copy reproduces the #10 baseline gap. The existing editorial check reports 26 files and 0 stale, and apply reports 0 updated. The block stays missing. The replay leaves the public checkout untouched.

The measurement uses the script from `87949d7e2c0bf844ecac4434c351a5222fdab771` against the pinned public fixture twice. Both runs are read-only and produce identical results. The original browser trace records the 15 and 8 detail requests, the named search index on first input, and independent Sources and Radar loading. [Measurement and browser trace from PR #24](https://github.com/ferryhe/AI-Actuarial-CaseStudy/pull/24)

## Running the public editorial publisher

The public command is `python scripts/apply_editorial_reviews.py`. Apply and check run the TypeScript publisher using Node.js 22.18.0 or newer on `PATH`. The command needs no npm install or build. With no `--docs`, it uses the repository's `docs/` beside `scripts/`, regardless of the working directory. Relative `--docs` paths start from the working directory. Point `--docs` at a disposable copy when replaying publication.

```sh
python scripts/apply_editorial_reviews.py --docs "/path/to/docs copy" --check
python scripts/apply_editorial_reviews.py --docs "/path/to/docs copy"
```

`npm run test:publisher` compares the public command against the archived Python publisher for the pinned 26 outputs and exercises curated and new events with tied observation dates, Unicode, mixed input newlines, and optional and additive fields. It compares the repaired docs tree byte for byte and checks the canonical bytes against the detail and search filenames. Canonical JSON uses UTF-8, two-space indentation and a final LF for hashing. New JSON files use platform newlines. Current files keep their original newlines.

The current publisher also checks and restores the approved section of `docs/data/iaa-brief.md` from [the versioned fragment](../docs/contributions/approved-brief.md). Make approved-section edits in the fragment and resolve its relative URLs from the brief's directory. The regression removes or changes the marked section in temporary copies. A missing or stale section now fails `--check` without writing. Apply restores the approved block, keeps either review-list heading and its surrounding content, and makes no further changes on reapply. The tests also check all four contribution targets and reject missing targets and malformed markers before writing. The pinned Python reference and rollback still cover the original outputs. See the closing PR linked from [Issue #10](https://github.com/ferryhe/AI-Actuarial-CaseStudy/issues/10) for the failing and passing public checks and the restored brief diff.

To rehearse rollback in a disposable checkout, restore the previous Python implementation and run the same command. The test suite does this with a deleted detail, first checking that `--check` reports it without writing, then applying the repair and checking again. This restored command runs with Python alone.

```sh
git restore --source=2c2546c05f0ff4e9798a82ea991681a468bb7142 -- scripts/apply_editorial_reviews.py
python scripts/apply_editorial_reviews.py --check
python scripts/apply_editorial_reviews.py
python scripts/apply_editorial_reviews.py --check
```

## Building and testing the browser

After `npm ci`, run `npm run build:browser` to compile `site.ts`, `globe.ts` and the shared v1 guards into the checked-in JavaScript under `docs/`. Run `npm run check:browser` to compare a fresh build with those files byte for byte. The site serves these static modules on GitHub Pages.

```sh
uv run --locked playwright install chromium
uv run --locked npm run test:browser
```

Run `uv run --locked npm run test:browser -- --channel chrome` if Chrome is already installed. The smoke serves the current static browser assets and pinned public data under `/AI-Actuarial-CaseStudy/`. To replay the original reader, pass `--docs` with the path to the pinned revision's extracted `docs/`. The test covers the four public views, representative legacy links, the globe and filters, and the exact JSON requests for initial Updates, pagination and first search.

## Acceptance inventory

[`inventory.json`](inventory.json) maps the 52 original Epic #23 IDs to their linked issue checkboxes in order. Each item records its original expectation, stage and the observed automated part (A), manual part (M), or both (B). Later stages require verification against their own version pair. [Epic #23 regression register](https://github.com/ferryhe/AI-Actuarial-CaseStudy/issues/23)

| Evidence key | Command or record |
| --- | --- |
| `baseline` | `node tests/baseline.test.mjs`. The output lists the IDs, replay observations, byte measurements and pinned revision. |
| `browser` | `npm run test:browser`. Includes the real Chromium project-subpath smoke and pinned browser behavior. |
| `contract` | `node tests/contract.test.mjs` and `npm run check:types`. Includes positive and negative v1 inputs and the R15.1 metadata shapes. |
| `issue11` | Offline build verification summarized below. |
| `issue12` | Offline default-export verification summarized below. |
| `issue14` | Offline commit collection verification summarized below. |
| `issue15` | Offline snapshot status verification summarized below. |
| `issue16` | Offline editorial queue verification summarized below. |
| `issue17` | Offline discovery retry matrix below. |
| `publisher` | `npm run test:publisher`. Includes the disposable brief-repair replay, whole-tree comparisons, and the R10 evidence in the closing PR linked above. |
| `pr24` | [Original merged measurement report and browser trace](https://github.com/ferryhe/AI-Actuarial-CaseStudy/pull/24). |
| `pr40` | [Issue #20 rendered README walkthrough, clean public preview and scope review](https://github.com/ferryhe/AI-Actuarial-CaseStudy/pull/40). |
| `snapshot-parity` | Aggregate Windows and Ubuntu replay of the explicit build candidate, summarized below. |

`npm run check:inventory` validates the inventory structure and allows pending items. `npm run check:inventory -- --complete` passes when all 52 historical acceptance IDs have passing evidence for their required parts. The final cutover verification is recorded below.

## Local build verification for Issue 11

On disposable public fixtures, the baseline build produced 17 updates and the manual editorial apply restored 23. The verified build produced the same 23 event records in order, with one reviewed two-stage TabPFN record. Two full builds generated identical bytes. The tests independently exercised a missing bridge, apply failure and check failure, and verified the collection outcomes 0, 1 and 2.

Static preview and mocked daily intake left the site tree byte-identical. The previous public snapshot and proposed output had the same 23 event URLs, two ordered proposal targets, four ordered brief targets, and exact Radar membership with 1, 2 and 7 entries for Q2, Q3 and Q4. No event URLs or targets were removed. [Issue #11 acceptance criteria](https://github.com/ferryhe/AI-Actuarial-CaseStudy/issues/11)

## Default export verification for Issue 12

An offline replay with 100 synthetic GitHub commits had 99 unapproved exports on the baseline and zero after the fix. The fixed replay preserved 100 local rows and added one approved update to the original 23. A separate replay added one control release for 25 updates. The artifact membership, dates, detail IDs and search keys matched across two byte-identical builds.

The rebuilt fixed sample passed the All dates browser check with 23 updates, 18 assigned and 5 unclassified, US 7, GB 4, and 15 and 8 details across the two pages. The Issue #11 regressions also passed. [Issue #12 acceptance criteria](https://github.com/ferryhe/AI-Actuarial-CaseStudy/issues/12)

## Commit collection verification for Issue 14

The synthetic two-source baseline raised `IndexError` before returning a collection code. It recorded zero runs, checkpoints and signals. The corrected empty-only replay raised no exception, returned 0 and recorded one 2/2 run, two successful checkpoints and zero signals.

Two mixed runs each returned 0 with 2/2 successful checks. The one eligible commit and one release stayed at two signals total. The commit matched the trimmed first line capped at 200 Unicode characters. Empty, blank-first-line, whitespace-only and merge records produced zero signals.

The handled `OSError` control returned 1 with 1/2 successful checks and one signal. The successful source kept its new checkpoint. The failed source kept its older success and recorded its failed attempt. [Issue #14 acceptance criteria](https://github.com/ferryhe/AI-Actuarial-CaseStudy/issues/14)

## Snapshot status verification for Issue 15

The current browser loads the pinned v1 data as served and with both metadata fields omitted or only `last_run` present. It shows the latest attempt when present, a separate previous result after a later 0/25 attempt, and the 20/25 count for a partial run. Equal instants with different ISO offsets render one result. The 00:01 UTC fixture is dated Dec 11 in New York.

An offline replay matched both exported metadata objects to the browser status. Across recorded outcomes the 23 event records, dates, filter and search details, and Q2/Q3/Q4 membership stayed stable. An all-failed run recorded 25 checked and zero succeeded, returned 2, and skipped the build. [Issue #15 acceptance criteria](https://github.com/ferryhe/AI-Actuarial-CaseStudy/issues/15)

## Editorial queue verification for Issue 16

In a disposable offline replay, the original status count was 3 while the parsed review list had 1 entry. The corrected commands reported 1/1 on the same three-row fixture and 0/0 after the remaining link was curated. All three rows were retained.

The fresh queue reported 0/0. The mixed-visibility fixture reported 4/4 and verified newest-added order and the existing URL comparison rules. Source status text and ordering stayed intact. The established journal, discovery files and public files in the disposable fixtures retained their bytes and timestamps. The local regression and strict TypeScript check passed. [Issue #16 acceptance criteria](https://github.com/ferryhe/AI-Actuarial-CaseStudy/issues/16)

## Discovery retry verification for Issue 17

| Offline case | Candidate and query results | Files |
| --- | --- | --- |
| Pre-fix baseline (failure reproduced), complete then partial | 4 candidates became 1 after 3 query failures | 1 daily file overwritten |
| Complete, then two rapid partial retries | 4 daily candidates retained byte-for-byte. Each retry had 1 candidate. The retries recorded 3 query failures and 1 incomplete response respectively. | 1 daily file and 2 attempts |
| Partial first, then complete recovery | 1 candidate on the first run and 4 on recovery | 1 daily file, plus 1 attempt when a second partial preceded recovery |
| All queries failed | Exit 2 | 0 new files. Existing files were byte-identical. |
| Smaller complete runs | 4 candidates became 1 and then 0. All 4 queries succeeded in each replacement. | The same daily filename held each replacement. |

Offline assertions also passed for filtering, deduplication, rank and tie order, the configured date at a UTC boundary, and exit codes 0, 1 and 2. [Issue #17 acceptance criteria](https://github.com/ferryhe/AI-Actuarial-CaseStudy/issues/17)

## Public README verification for Issue 20

- R20.1 followed the four rendered README links, the separate sample search and two-stage proposal, and the proposal return link. On the pinned preview the search returned one result with the original IFoA report as its title target. The two proposals and both dated archive targets remained discoverable.
- R20.2 ran `python -B scripts/apply_editorial_reviews.py --check` in a clean public checkout. It exited 0 with 27 files checked and zero stale. `python -m http.server 8765 --bind 127.0.0.1 --directory docs` served the preview without a token, database or collector.
- R20.3 verified the PR changed only the README and retained the independent editorial workflow and the distinction between publication on the Monitor and official IAA submission and acceptance.

[Issue #20 verification in PR #40](https://github.com/ferryhe/AI-Actuarial-CaseStudy/pull/40)

## Offline snapshot build comparison

On Windows and Ubuntu, strict TypeScript and six paired replay tests passed on Node.js 22.18.0. Both actual build commands used separate temporary journals and site copies with the same fixed inputs and public revision `924632013946ae04823d20b23ad4918ec8411c49`. For each successful comparison, both commands ran twice with the same file paths and raw bytes. Both journals retained their bytes and passed SQLite readback.

Editorial apply took the fixture from 17 to 23 events, with one reviewed two-stage proposal, four brief links and 1, 2 and 7 quarterly entries. The 100-commit replay added only one approved update. One eligible control release then brought the total to 25, and two withheld controls stayed in the journal. Publication and observation dates, ordering, detail IDs and the search hash matched. The latest attempt and latest successful run matched for empty, all-failed, successful and partial histories.

Missing bridge, apply failure and check failure tests exited nonzero without reporting readiness. Apply and check could each acquire a SQLite write lock. The explicit candidate also returned nonzero during writer contention and invalid fixture input, then succeeded on retry. The Python maintenance command was the reference for this comparison.

## Offline collection and run comparison

Thirteen offline tests passed on both Windows and Ubuntu with Node.js 22.18.0 and strict TypeScript checking. The Python and TypeScript collection commands used separate temporary journals and copies of public revision `b2924e465ea9cce18f2b44f6dfcd2e592134e943`. Both received the same fixed clock and prearranged responses. The fixture rejected unplanned network requests.

The two commands produced the same ordered rows in all four SQLite tables, source status output and collection exit codes. The replay checked organization discovery and same-run intake, the 21-day initial window and one-day overlap, pagination and HTTP 409, commit and release filtering, website link parsing, and duplicate keys. It also checked redirects, character decoding, the 8 MB response limit and the 15-second inactivity timeout using synthetic responses. The Python command resumed successfully on a copy of the journal written by TypeScript.

A source failure preserved its prior success. A database failure rolled back the attempt. On exit 0 or 1, `run` invoked the existing builder once after the SQLite lock was released and returned the collection code when the build succeeded. On exit 2, it skipped the build. Collection alone and the all-failed run left the fixture site byte-identical.

The existing local regression suites passed, and the public inventory confirmed complete evidence for all 52 historical acceptance IDs. This is an offline rehearsal for the local collector. Scheduling, production cutover and deployment verification are later stages.

## Offline compatibility cutover rehearsal

On Windows and Ubuntu with Node.js 22.18.0, separate temporary copies replayed the existing `collect`, `run`, `build`, `status`, `review`, discovery and daily commands against the same public revision `640d0ac1e35444c9e0eae0b5bfbb8f1b043913ac`. The fixtures fixed the clock and allowed only prearranged responses. The commands matched the reference exit codes, output and SQLite records for the paired cases.

The daily runner passed all nine collection and discovery exit-code combinations. Each command ran once, discovery still ran after a collection failure, and two runs appended to the existing UTF-8 log without changing the site. A local stand-in captured the Windows task name, local time and quoted paths. Ubuntu returned the expected unsupported-platform error.

On each platform, two full builds from the same inputs produced byte-identical copies of 58 files with 23 events and matched the Python reference. Each frozen Python reference resumed collection on a separate copy of the candidate-written SQLite journal. Both preserved the previous runs and signals, appended one run and recorded one new source link. The test restored all 59 original static files byte for byte.

The clean public preview passed in Chromium using only the public checkout. The editorial check reported 27 files and zero stale, and the complete inventory verified all 52 historical IDs. All cutover and recovery tests used disposable copies.

## Reviewed cutover and rollback acceptance

[PR #43](https://github.com/ferryhe/AI-Actuarial-CaseStudy/pull/43) was reviewed and merged. GitHub Pages [deployed](https://github.com/ferryhe/AI-Actuarial-CaseStudy/actions/runs/49046300664/job/150864457065) `ac6d8641f7d437a76837bd722d8c62b6c7c2b125`. Browser verification passed for [Updates](https://ferryhe.github.io/AI-Actuarial-CaseStudy/?range=all#updates), [Sources](https://ferryhe.github.io/AI-Actuarial-CaseStudy/sources/), [Quarterly Radar](https://ferryhe.github.io/AI-Actuarial-CaseStudy/radar/) and [IAA Proposals](https://ferryhe.github.io/AI-Actuarial-CaseStudy/contributions/) under the project subpath, including the sample search, proposal return links and selected quarterly archives.

The complete inventory verified all 52 historical acceptance IDs, and the public editorial check reported 27 files and zero stale. Windows and Ubuntu each passed 53 maintainer tests on the frozen candidate pair. Two isolated builds from the same inputs matched byte for byte. The Windows daily dry run covered all nine exit combinations and left the public snapshot unchanged. The 23-event and quarterly counts above describe the specified historical fixtures, not a current site total.

In disposable rollback rehearsals, all 59 prior static files were restored byte for byte. The prior collector continued on a copy of the candidate-written journal, preserving its prior history and adding a run and source link. The reviewed local activation covered 16 files. The prior public deployment was `640d0ac1e35444c9e0eae0b5bfbb8f1b043913ac`. [Issue #23 deployment and rollback record](https://github.com/ferryhe/AI-Actuarial-CaseStudy/issues/23#issuecomment-7662921471)
