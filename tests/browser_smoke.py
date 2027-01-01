"""Exercise the public snapshot in Chromium at the GitHub Pages project path."""

import argparse
import json
import re
import tarfile
from collections import Counter
from contextlib import contextmanager
from datetime import UTC, datetime
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from io import BytesIO
from pathlib import Path
from shutil import copytree, ignore_patterns
from tempfile import TemporaryDirectory
from threading import Thread
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import expect, sync_playwright
from public_fixture import git

PROJECT = "/AI-Actuarial-CaseStudy/"
FIXTURE = "8a366bacd61673a6503f5efdddc5d7e2c0ed7c0b"
CAPTION = "#period-caption"
RESULTS = "#results"
PAGE_ERROR = "This page could not be loaded. Reload the site to try again."
UNAVAILABLE_STATUS = "Collection status unavailable in this snapshot."
FIXED_TIME = datetime(2026, 12, 12, 15, tzinfo=UTC)


class ProjectServer(ThreadingHTTPServer):
    # The browser requests 15 details and Globe assets concurrently.
    request_queue_size = 32


class ProjectHandler(SimpleHTTPRequestHandler):
    def send_head(self):
        if not urlsplit(self.path).path.startswith(PROJECT):
            self.send_error(404)
            return None
        return super().send_head()

    def translate_path(self, path):
        return super().translate_path(path[len(PROJECT) - 1 :])

    def copyfile(self, source, outputfile):
        try:
            super().copyfile(source, outputfile)
        except (BrokenPipeError, ConnectionAbortedError, ConnectionResetError):
            pass

    def log_message(self, *_):
        pass


@contextmanager
def preview_docs(explicit):
    if explicit is not None:
        yield explicit.resolve()
        return
    with TemporaryDirectory(prefix="monitor-smoke-") as directory:
        archive_bytes = git("-c", "core.autocrlf=false", "archive", FIXTURE, "docs")
        with tarfile.open(fileobj=BytesIO(archive_bytes)) as archive:
            archive.extractall(directory)
        fixture = Path(directory) / "docs"
        docs = Path(directory) / "preview"
        current = Path(__file__).resolve().parents[1] / "docs"
        copytree(current, docs, ignore=ignore_patterns("data", "contributions"))
        for name in ("data", "contributions"):
            (fixture / name).rename(docs / name)
        yield docs


@contextmanager
def fresh_page(browser, base, width=1440, height=940, touch=False, javascript=True):
    page = browser.new_page(
        viewport={"width": width, "height": height}, is_mobile=touch, has_touch=touch, java_script_enabled=javascript
    )
    page.set_default_timeout(8000)
    page.clock.set_fixed_time(FIXED_TIME)
    requests, errors = [], []
    page.on("request", lambda request: requests.append(request.url))
    page.on("pageerror", lambda error: errors.append(str(error)))
    try:
        yield page, requests
        assert not errors, errors
        assert all(url.startswith(base) for url in requests), requests
    finally:
        page.close()


def read_json(docs, filename):
    return json.loads((docs / filename).read_bytes())


def detail(row):
    return "data/update-items/" + row["id"] + ".json"


def details(rows):
    return [detail(row) for row in rows]


def requests_for(requests, suffix):
    return [path[len(PROJECT) :] for url in requests if (path := urlsplit(url).path).endswith(suffix)]


def check_json_requests(requests, expected):
    assert Counter(requests_for(requests, ".json")) == Counter(expected), (requests, expected)


def check_cards(page, urls):
    links = page.locator(RESULTS + " article h3 a")
    expect(links).to_have_count(len(urls))
    assert links.evaluate_all("links => links.map(link => link.href)") == urls


def check_update_cards(page, docs, rows):
    check_cards(page, [read_json(docs, detail(row))["url"] for row in rows])


def check_updates_jump(browser, base, docs, rows):
    all_dates = base + "?range=all"
    matching_url = all_dates + "&q=zero-inflated+counts"
    empty_url = all_dates + "&q=no+matches+for+these+words"
    matches = [
        row for row in rows if read_json(docs, detail(row))["title"] == "Two-Stage TabPFN for Zero-Inflated Counts"
    ]
    assert len(matches) == 1

    for width, height in [(1440, 940), (390, 844), (360, 800)]:
        touch = width < 580
        with fresh_page(browser, base, width, height, touch) as (page, requests):
            page.goto(all_dates)
            check_update_cards(page, docs, rows[:15])
            expect(page.locator("#globe path.land").first).to_be_attached()
            check_no_overflow(page)
            shortcut = page.locator(".intro").get_by_role("link", name="View updates", exact=True)
            skip = page.get_by_role("link", name="Skip to results", exact=True)
            if touch:
                expect(shortcut).to_be_in_viewport(ratio=1)
            else:
                expect(shortcut).to_be_hidden()
                page.keyboard.press("Tab")
                expect(skip).to_be_focused()
            page.get_by_role("button", name="Next", exact=True).click()
            check_update_cards(page, docs, rows[15:])
            page.evaluate("scrollTo(0, 0)")
            history_length = page.evaluate("history.length")
            start = len(requests)
            if touch:
                shortcut.tap()
            else:
                skip.focus()
                page.keyboard.press("Enter")
            expect(page.locator("#page-status")).to_have_text("Page 2 of 2")
            check_update_cards(page, docs, rows[15:])
            check_jump_destination(page, page.locator(RESULTS + " article").first)
            check_json_requests(requests[start:], [])
            assert page.url == all_dates and page.evaluate("history.length") == history_length

    for url, query in [(matching_url, "zero-inflated counts"), (empty_url, "no matches for these words")]:
        with fresh_page(browser, base, 390, 844, touch=True) as (page, requests):
            page.goto(url)
            expect(page.locator("#globe path.land").first).to_be_attached()
            if url == matching_url:
                check_update_cards(page, docs, matches)
                result = page.locator(RESULTS + " article").first
            else:
                result = page.get_by_text("No matches for these filters.", exact=True)
                expect(result).to_be_visible()
            history_length = page.evaluate("history.length")
            start = len(requests)
            page.get_by_role("link", name="View updates", exact=True).tap()
            check_jump_destination(page, result)
            expect(page.get_by_role("searchbox", name="Search")).to_have_value(query)
            check_json_requests(requests[start:], [])
            assert page.url == url and page.evaluate("history.length") == history_length
            check_no_overflow(page)

    with fresh_page(browser, base) as (page, _):
        page.goto(matching_url + "#updates")
        check_update_cards(page, docs, matches)
        expect(page.locator("#stream-title")).to_be_in_viewport(ratio=1)
        # Filters replace the current entry. Add a second entry to exercise browser traversal.
        page.evaluate("url => history.pushState(null, '', url)", all_dates)
        page.go_back()
        expect(page.get_by_role("searchbox", name="Search")).to_have_value("zero-inflated counts")
        page.go_forward()
        check_update_cards(page, docs, rows[:15])
        expect(page.get_by_role("searchbox", name="Search")).to_have_value("")
        skip = page.get_by_role("link", name="Skip to results", exact=True)
        skip.focus()
        with page.context.expect_page() as new_page:
            skip.click(modifiers=["ControlOrMeta"])
        opened = new_page.value
        opened.wait_for_url(all_dates + "#updates")
        opened.close()
        assert page.url == all_dates

    with fresh_page(browser, base, 390, 844, touch=True, javascript=False) as (page, _):
        page.goto(matching_url)
        page.get_by_role("link", name="View updates", exact=True).tap()
        assert page.url == matching_url + "#updates"
        expect(page.locator("#stream-title")).to_be_in_viewport(ratio=1)
        expect(page.get_by_role("link", name="public feed")).to_be_in_viewport()
    print(
        "R21.1–R21.5: mobile and keyboard jumps, pinned pagination and filters, zero JSON on jumps, native links, and no overflow."
    )


def check_no_overflow(page):
    assert page.evaluate("document.documentElement.scrollWidth === document.documentElement.clientWidth")


def check_jump_destination(page, result):
    heading = page.locator("#stream-title")
    expect(heading).to_be_focused()
    expect(heading).to_be_in_viewport(ratio=1)
    expect(result).to_be_in_viewport()


def check_calendar(browser, base, docs, rows):
    with fresh_page(browser, base) as (page, requests):
        page.goto(base)
        expect(page.locator(CAPTION)).to_have_text("Dec 6 – Dec 12, 2026 · 23 updates")
        expect(page.get_by_label("Date range")).to_have_value("last-7-days")
        check_update_cards(page, docs, rows[:15])
        assert page.url == base

        page.goto(base + "?period=2026-12-11")
        expect(page.locator(CAPTION)).to_have_text("Dec 11, 2026 · 7 updates")
        expect(page.get_by_label("Date range")).to_have_value("2026-12-11")
        check_update_cards(page, docs, [row for row in rows if row["observed_on"] == "2026-12-11"])

        page.goto(base + "?view=weekly&period=2026-12-07")
        expect(page.locator(CAPTION)).to_have_text("Dec 7 – Dec 13, 2026 · 23 updates")
        expect(page.get_by_label("Date range")).to_have_value("2026-12-07")
        check_update_cards(page, docs, rows[:15])
        page.locator("#topic").select_option("Research")
        check_update_cards(page, docs, [row for row in rows if row["topic"] == "Research"])
        assert parse_qs(urlsplit(page.url).query) == {
            "view": ["weekly"],
            "period": ["2026-12-07"],
            "topic": ["Research"],
        }

        start = len(requests)
        page.goto(base + "?range=today")
        expect(page.locator(RESULTS)).to_have_text("No entries found for this period.")
        expect(page.locator("#globe path.land").first).to_be_attached()
        check_json_requests(requests[start:], ["data/update-index.json", "data/country-boundaries.json"])
    print("Updates calendar: fixed Eastern clock, default, legacy daily and weekly URLs, and empty date.")


def check_url_compatibility(browser, base, docs, rows):
    with fresh_page(browser, base) as (page, _):
        page.add_init_script("delete URL.canParse")
        page.goto(base + "?range=all")
        assert page.evaluate("typeof URL.canParse") == "undefined"
        expect(page.locator(CAPTION)).to_have_text("All dates · 23 updates")
        check_update_cards(page, docs, rows[:15])
    print("Updates loads the same 15 cards without URL.canParse.")


def check_updates(browser, base, docs, index, legacy):
    rows = index["events"]
    sources = {source["id"]: source for source in index["sources"]}
    countries = [sources[row["source"]].get("country") for row in rows]
    assert (len(sources), len(rows), countries.count(None), countries.count("US"), countries.count("GB")) == (
        25,
        23,
        5,
        7,
        4,
    )
    with fresh_page(browser, base) as (page, requests):
        page.goto(base + "?range=all")
        expect(page.locator(CAPTION)).to_have_text("All dates · 23 updates")
        expect(page.locator("#page-status")).to_have_text("Page 1 of 2")
        expect(page.locator("#total-sources")).to_have_text("25")
        expect(page.locator("#total-events")).to_have_text("23")
        expect(page.locator("#coverage-caption")).to_have_text("18 of 23 updates assigned to a country or region")
        expect(page.locator("#unclassified-count")).to_have_text("5")
        expect(page.locator(RESULTS)).to_have_attribute("aria-live", "polite")
        expect(page.locator('#top-countries button[data-country="US"]')).to_have_text("United States7")
        expect(page.locator('#top-countries button[data-country="GB"]')).to_have_text("United Kingdom4")
        expect(page.locator(RESULTS + " article .meta").first).to_contain_text("Research update: November 29, 2026")
        check_update_cards(page, docs, rows[:15])
        globe = page.get_by_role("img", name="Interactive globe")
        expect(globe).to_have_accessible_description(re.compile("use arrow keys to rotate"))
        us = globe.locator('path.land-3[data-country="US"]')
        expect(us).to_have_attribute("d", re.compile("^M"))
        first = ["data/update-index.json", "data/country-boundaries.json", *details(rows[:15])]
        check_json_requests(requests, first)
        assert set(requests_for(requests, ".js")) >= {
            "site.js",
            "globe.js",
            "vendor/d3-array.v3.min.js",
            "vendor/d3-geo.v3.min.js",
        }
        page.keyboard.press("Tab")
        expect(page.get_by_role("link", name="Skip to results")).to_be_focused()
        if not legacy:
            expect(page.get_by_role("link", name="Open AI Climate Monitor")).to_have_attribute(
                "href", "https://ferryhe.github.io/AI-climate-monitor/"
            )
            page.get_by_role("button", name="Switch to dark mode").click()
            expect(page.locator("#ocean stop").first).to_have_css("stop-color", "rgb(40, 81, 106)")
            page.get_by_role("button", name="Switch to light mode").click()
            expect(page.locator("#ocean stop").first).to_have_css("stop-color", "rgb(244, 252, 255)")

        start = len(requests)
        page.get_by_role("button", name="Next", exact=True).press("Enter")
        check_update_cards(page, docs, rows[15:])
        expect(page.locator("#page-status")).to_have_text("Page 2 of 2")
        expect(page.get_by_role("heading", name="Updates", exact=True)).to_be_focused()
        expect(page.get_by_role("button", name="Next", exact=True)).to_be_disabled()
        expect(page.locator("#location-count")).to_have_text("23")
        check_json_requests(requests[start:], details(rows[15:]))

        start = len(requests)
        search = page.get_by_role("searchbox", name="Search")
        search.fill("zero-inflated counts")
        matches = [
            row for row in rows if read_json(docs, detail(row))["title"] == "Two-Stage TabPFN for Zero-Inflated Counts"
        ]
        assert len(matches) == 1
        check_update_cards(page, docs, matches)
        expect(page.locator(RESULTS + " article .meta")).to_contain_text("Source date: Nov 23, 2026")
        check_json_requests(requests[start:], ["data/update-items/" + index["search_file"], *details(matches)])

        start = len(requests)
        page.get_by_role("link", name="Browse source directory").click()
        expect(page.locator(CAPTION)).to_have_text(
            "Public sources · 0 sources" if legacy else "Public sources · 25 sources"
        )
        assert parse_qs(urlsplit(page.url).query) == ({"q": ["zero-inflated counts"]} if legacy else {})
        if not legacy:
            catalog = read_json(docs, "data/sources.json")["sources"]
            assert any(source["id"] == "ifoa-actuarial-tabpfn" for source in catalog[:12])
            check_cards(page, [source["url"] for source in catalog[:12]])
        check_json_requests(requests[start:], ["data/sources.json"])
        page.go_back()
        check_update_cards(page, docs, matches)
        expect(search).to_have_value("zero-inflated counts")

        start = len(requests)
        search.fill("No match for these words")
        expect(page.locator(RESULTS)).to_have_text("No matches for these filters.")
        check_json_requests(requests[start:], [])
        search.fill("")
        check_update_cards(page, docs, rows[:15])
        expect(us).to_have_attribute("d", re.compile("^M"))

        path = us.get_attribute("d")
        globe.press("ArrowRight")
        expect(us).not_to_have_attribute("d", path)
        expect(globe).to_be_focused()
        globe.press("Home")
        expect(us).to_have_attribute("d", path)
        page.get_by_role("button", name="Zoom in").click()
        expect(us).not_to_have_attribute("d", path)
        page.get_by_role("button", name="Reset globe view").click()
        expect(us).to_have_attribute("d", path)

        us_marker = globe.locator('.country-marker[data-country="US"]')
        us_marker.hover()
        expect(page.locator("#map-tooltip")).to_have_text("United States · 7 matching updates")
        us_marker.click()
        check_update_cards(page, docs, [row for row, country in zip(rows, countries) if country == "US"])
        us_rank = page.locator('#top-countries button[data-country="US"]')
        expect(us_rank).to_have_attribute("aria-pressed", "true")
        expect(globe.locator('path.selected-land[data-country="US"]')).to_be_attached()
        us_rank.click()
        check_update_cards(page, docs, rows[:15])

        page.locator("#country").select_option("GB")
        expect(page.locator("#location-name")).to_have_text("United Kingdom")
        expect(globe.locator('path.selected-land[data-country="GB"]')).to_be_attached()
        check_update_cards(page, docs, [row for row, country in zip(rows, countries) if country == "GB"])
        if not legacy:
            search.fill("zero-inflated counts")
            check_update_cards(page, docs, matches)
            page.get_by_role("link", name="Browse source directory").click()
            expect(page.locator(CAPTION)).to_have_text("Public sources · 1 source · United Kingdom")
            assert parse_qs(urlsplit(page.url).query) == {"country": ["GB"]}
            page.go_back()
            check_update_cards(page, docs, matches)
            search.fill("")
            check_update_cards(page, docs, [row for row, country in zip(rows, countries) if country == "GB"])
        page.locator("#region").select_option("Global")
        global_rows = [row for row in rows if sources[row["source"]]["region"] == "Global"]
        check_update_cards(page, docs, global_rows)
        unclassified = page.get_by_role("button", name="Global / Unclassified")
        unclassified.click()
        expect(unclassified).to_have_attribute("aria-pressed", "true")
        expect(page.locator("#region")).to_have_value("Global")
        assert parse_qs(urlsplit(page.url).query) == {
            "range": ["all"],
            "country": ["unclassified"],
            "region": ["Global"],
        }
        check_update_cards(page, docs, [row for row in global_rows if not sources[row["source"]].get("country")])
        if not legacy:
            page.get_by_role("link", name="Browse source directory").click()
            assert parse_qs(urlsplit(page.url).query) == {"country": ["unclassified"], "region": ["Global"]}
            page.go_back()
            expect(unclassified).to_have_attribute("aria-pressed", "true")
        unclassified.click()
        expect(unclassified).to_have_attribute("aria-pressed", "false")
        expect(page.locator("#region")).to_have_value("Global")
        assert parse_qs(urlsplit(page.url).query) == {"range": ["all"], "region": ["Global"]}
        check_update_cards(page, docs, global_rows)
        if not legacy:
            page.get_by_role("link", name="Browse source directory").click()
            assert parse_qs(urlsplit(page.url).query) == {"region": ["Global"]}
            page.go_back()
            page.locator("#region").select_option("")
            page.locator("#topic").select_option("Governance")
            expect(page.locator(CAPTION)).to_have_text("All dates · 4 updates")
            page.get_by_role("link", name="Browse source directory").click()
            expect(page.locator(CAPTION)).to_have_text("Public sources · 25 sources")
            assert not urlsplit(page.url).query
    print(
        "R12.3, R18 and R21 desktop subsets: ordered cards, country counts, redirects, globe pointer and keyboard, and focus."
    )
    print("R22.2: exact 15 + 8 detail URLs, one named search plus its matching detail, no other JSON.")


def check_standalone(browser, base, docs):
    with fresh_page(browser, base) as (page, requests):
        catalog = read_json(docs, "data/sources.json")["sources"]
        page.goto(base + "sources/")
        expect(page.locator(CAPTION)).to_have_text("Public sources · 25 sources")
        for number in range(3):
            if number:
                page.get_by_role("button", name="Next", exact=True).click()
            check_cards(page, [source["url"] for source in catalog[number * 12 : (number + 1) * 12]])
        check_json_requests(requests, ["data/sources.json"])
        assert [js for js in requests_for(requests, ".js") if js != "theme.js"] in (
            ["site.js"],
            ["site.js", "contracts/v1.js"],
        )

        for query, field, value, source_id in [
            ("q=IFoA+Tabular", "#search", "IFoA Tabular", "ifoa-actuarial-tabpfn"),
            ("topic=Governance", "#topic", "Governance", "dav-fairness-notebooks"),
        ]:
            start = len(requests)
            page.goto(base + "sources/?" + query)
            expect(page.locator(field)).to_have_value(value)
            expect(page.locator(CAPTION)).to_have_text("Public sources · 1 source")
            check_cards(page, [source["url"] for source in catalog if source["id"] == source_id])
            check_json_requests(requests[start:], ["data/sources.json"])

        start = len(requests)
        page.goto(base + "?view=sources&country=GB&topic=Research#updates")
        expect(page).to_have_url(base + "sources/?country=GB&topic=Research#updates")
        expect(page.locator(CAPTION)).to_have_text("Public sources · 1 source · United Kingdom")
        check_cards(page, [source["url"] for source in catalog if source.get("country") == "GB"])
        page.locator("#region").select_option("Europe")
        page.get_by_role("searchbox", name="Search").fill("IFoA Tabular")
        check_cards(page, [source["url"] for source in catalog if source.get("country") == "GB"])
        assert parse_qs(urlsplit(page.url).query) == {
            "topic": ["Research"],
            "region": ["Europe"],
            "q": ["IFoA Tabular"],
        }
        check_json_requests(requests[start:], ["data/sources.json"])
        start = len(requests)
        page.reload()
        check_cards(page, [source["url"] for source in catalog if source.get("country") == "GB"])
        check_json_requests(requests[start:], ["data/sources.json"])

    with fresh_page(browser, base) as (page, requests):
        page.goto(base + "radar/")
        for quarter, total in [("2026-Q4", 7), ("2026-Q3", 2), ("2026-Q2", 1)]:
            if quarter != "2026-Q4":
                page.locator("#period").select_option(quarter)
            events = read_json(docs, f"data/radar/{quarter}.json")
            assert len(events) == total
            check_cards(page, [event["url"] for event in events])
            wording = "evidence item" if total == 1 else "evidence items"
            expect(page.locator(CAPTION)).to_have_text(f"{quarter.replace('-', ' ')} · {total} {wording}")
            markdown = f"data/radar/{quarter}.md"
            download_link = page.get_by_role("link", name=f"Download {quarter.replace('-', ' ')} Markdown")
            expect(download_link).to_have_attribute("href", base + markdown)
            if quarter == "2026-Q3":
                with page.expect_download() as downloaded:
                    download_link.click()
                assert downloaded.value.path().read_bytes() == (docs / markdown).read_bytes()
        check_json_requests(
            requests,
            ["data/radar/index.json", "data/radar/2026-Q4.json", "data/radar/2026-Q3.json", "data/radar/2026-Q2.json"],
        )
        assert [js for js in requests_for(requests, ".js") if js != "theme.js"] in (
            ["site.js"],
            ["site.js", "contracts/v1.js"],
        )

        start = len(requests)
        page.goto(base + "?view=radar&period=2026-Q2#updates")
        expect(page).to_have_url(base + "radar/?period=2026-Q2#updates")
        check_cards(page, [event["url"] for event in events])
        page.locator("#topic").select_option(events[0]["topic"])
        check_cards(page, [event["url"] for event in events])
        page.get_by_role("searchbox", name="Search").fill("No match for these words")
        expect(page.locator(RESULTS)).to_have_text("No matches for these filters.")
        check_json_requests(requests[start:], ["data/radar/index.json", "data/radar/2026-Q2.json"])
    print(
        "R13.2–3 and R22.3 browser subsets: independent Sources/Radar requests and selected Q2/Q3/Q4 counts of 1/2/7."
    )


def check_excel(browser, base, docs):
    projects = read_json(docs, "excel/projects.json")["projects"]
    feed = read_json(docs, "data/updates.json")
    with fresh_page(browser, base, 390, 844, touch=True) as (page, requests):
        page.goto(base + "excel/")
        cards = page.locator("#projects article")
        expect(cards).to_have_count(len(projects))
        check_no_overflow(page)
        page.locator("#area").select_option("Validation")
        page.locator("#search").fill("excel-TWIN")
        expect(cards).to_have_count(1)
        check_json_requests(requests, ["excel/projects.json"])
        review = {
            **feed["events"][0],
            "url": "https://github.com/d0m3n1c0x/excel-twin/pull/7",
            "title": "Reconciliation checks",
        }
        page.route(base + "data/updates.json", lambda route: route.fulfill(json={**feed, "events": [review]}))
        page.locator("#activity").click()
        expect(cards.filter(has_text="Monitor review")).to_have_count(1)
        expect(cards.get_by_text("Release", exact=True)).to_have_count(1)
        expect(cards.locator("a[href*='/commit/']")).to_have_count(1)
        check_no_overflow(page)
        page.locator("#directory").click()
        page.locator("#search").fill("unmatched-project")
        expect(page.locator("#projects")).to_contain_text("No matches")
        page.locator("#reset").click()
        expect(cards).to_have_count(len(projects))
        check_json_requests(requests, ["excel/projects.json", "data/updates.json"])
        page.route(base + "data/updates.json", lambda route: route.abort())
        cards.filter(has_text="LifeMetrics").get_by_text("Updates", exact=True).click()
        expect(page.locator("#warning")).to_contain_text("could not be loaded")
        expect(cards.locator("a[href*='/commit/']")).to_have_count(1)
    print("Excel directory, search, filters, releases, linked reviews and partial failure passed.")


def check_proposals(browser, base):
    with fresh_page(browser, base) as (page, requests):
        page.goto(base + "contributions/")
        nav = page.get_by_role("navigation", name="Site navigation")
        for label, path in [
            ("Updates", base),
            ("Sources", base + "sources/"),
            ("Quarterly Radar", base + "radar/"),
            ("IAA Proposals", base + "contributions/"),
        ]:
            assert nav.get_by_role("link", name=label, exact=True).evaluate("(link) => link.href") == path
        for title, slug in [
            ("Two-Stage TabPFN for Zero-Inflated Counts", "two-stage-tabpfn"),
            ("Non-Life Pricing Agent", "non-life-pricing-agent"),
        ]:
            page.get_by_role("link", name=re.compile(title)).click()
            expect(page).to_have_url(base + "contributions/" + slug + ".html")
            expect(page.get_by_role("heading", level=1)).to_contain_text(title)
            page.locator("a.contribution-back").click()
            expect(page.get_by_role("heading", level=1)).to_have_text("Proposed IAA catalog entries")
        for name in ["December 10 English draft archive", "IAA contribution review"]:
            href = page.get_by_role("link", name=name).evaluate("(link) => link.href")
            response = page.request.get(href)
            assert href.startswith(base) and response.ok and response.body()
        check_json_requests(requests, [])
    print("R10.3 and R20.1 browser subsets: all four navigation links, two proposals, return links and Markdown.")


def respond(**response):
    # Playwright passes the request as a second argument to multi-parameter handlers.
    return lambda route: route.fulfill(**response)


def check_detail_failures(browser, base, docs, index, legacy):
    rows = index["events"]
    initial = ["data/update-index.json", "data/country-boundaries.json", *details(rows[:15])]
    if legacy:
        for status, body in [(404, ""), (200, "{"), (200, "{}")]:
            with fresh_page(browser, base) as (page, requests):
                page.route(base + detail(rows[0]), respond(status=status, body=body))
                page.goto(base + "?range=all")
                expect(page.locator(RESULTS)).to_have_text(PAGE_ERROR)
                check_cards(page, [])
                expect(page.locator("#location-count")).to_have_text("23")
                expect(page.locator("#globe path.land").first).to_be_attached()
                check_json_requests(requests, initial)
        print("R19 baseline: 404, malformed JSON and {} each hid all 15 cards; coverage stayed at 23.")
        return

    for label, position, status, body in [
        ("404", 0, 404, ""),
        ("malformed JSON", 5, 200, "{"),
        ("empty object", 5, 200, "{}"),
    ]:
        with fresh_page(browser, base) as (page, requests):
            page.route(base + detail(rows[position]), respond(status=status, body=body))
            page.goto(base + "?range=all")
            check_failed_slot(page, docs, rows, position)
            check_json_requests(requests, initial)
            print(
                f"R19.1/R19.4 {label}: 15 detail requests, 14 ordered cards, retry at slot {position + 1}, and Globe total 23."
            )

    position = 5
    original = read_json(docs, detail(rows[position]))
    other_source = next(source["id"] for source in index["sources"] if source["id"] != original["source"])
    other_topic = next(topic for topic in index["topics"] if topic != original["topic"])
    for field, value in [
        ("source", "missing-source"),
        ("source", other_source),
        ("topic", other_topic),
        ("observed_on", "2025-01-01"),
    ]:
        with fresh_page(browser, base) as (page, requests):
            page.route(base + detail(rows[position]), respond(json={**original, field: value}))
            page.goto(base + "?range=all")
            check_failed_slot(page, docs, rows, position)
            check_json_requests(requests, initial)

    with fresh_page(browser, base) as (page, requests):
        title = json.dumps(original["title"] + " ↗")
        page.add_init_script(f"""(() => {{
          const property = Object.getOwnPropertyDescriptor(Node.prototype, 'textContent');
          Object.defineProperty(Node.prototype, 'textContent', {{...property, set(value) {{
            if (this instanceof HTMLAnchorElement && value === {title}) throw new Error('Fixture card rendering failure');
            property.set.call(this, value);
          }}}});
        }})();""")
        page.goto(base + "?range=all")
        check_failed_slot(page, docs, rows, position)
        check_json_requests(requests, initial)
    print(
        "R19.1: unknown and different sources, mismatched topic and date, and a per-card DOM render error each isolated one slot."
    )

    with fresh_page(browser, base) as (page, requests):
        target = base + detail(rows[position])
        hold_detail_response(page, target, 2)
        page.route(target, lambda route: route.fulfill(status=404), times=2)
        page.goto(base + "?range=all")
        retry = check_failed_slot(page, docs, rows, position)
        check_json_requests(requests, initial)
        start = len(requests)
        with page.expect_request(target):
            retry.press("Enter")
        page.wait_for_function("Boolean(window.releaseDetail)")
        expect(retry).to_be_disabled()
        retry.evaluate("button => { button.click(); button.click(); }")
        assert page.evaluate("window.releaseDetail()") == 404
        expect(retry).to_be_enabled()
        check_failed_slot(page, docs, rows, position)
        check_json_requests(requests[start:], [detail(rows[position])])

        start = len(requests)
        retry.press("Enter")
        check_update_cards(page, docs, rows[:15])
        expect(page.locator(RESULTS + " article").nth(position).get_by_role("link")).to_be_focused()
        expect(page.get_by_role("button", name=re.compile("^Retry update "))).to_have_count(0)
        check_json_requests(requests[start:], [detail(rows[position])])
        expect(page.locator("#location-count")).to_have_text("23")
    print(
        "R19.2/R19.4: two retry attempts each made one original-ID request; duplicate clicks made zero, and recovery restored all 15 links in order."
    )

    with fresh_page(browser, base) as (page, requests):
        page.route(
            re.compile(re.escape(base + "data/update-items/") + r"[a-f0-9]{64}\.json$"),
            lambda route: route.fulfill(status=404),
        )
        page.goto(base + "?range=all")
        expect(page.get_by_role("button", name=re.compile("^Retry update "))).to_have_count(15)
        expect(page.get_by_role("heading", name=re.compile(r"^Update \d+ could not be loaded\.$"))).to_have_count(15)
        check_cards(page, [])
        expect(page.locator(CAPTION)).to_have_text("All dates · 23 updates")
        expect(page.locator("#location-count")).to_have_text("23")
        expect(page.get_by_role("button", name="Next", exact=True)).to_be_enabled()
        check_json_requests(requests, initial)
    print("R19.2: all 15 failures show their own explanation and retry; pagination and 23 matches remain visible.")

    with fresh_page(browser, base) as (page, requests):
        matching = [
            row for row in rows if read_json(docs, detail(row))["title"] == "Two-Stage TabPFN for Zero-Inflated Counts"
        ]
        assert len(matching) == 1
        page.route(base + detail(matching[0]), lambda route: route.fulfill(status=404))
        page.goto(base + "?range=all&q=zero-inflated+counts")
        expect(page.get_by_role("button", name="Retry update 1")).to_be_visible()
        expect(page.locator(RESULTS + " article")).to_have_count(1)
        expect(page.locator(CAPTION)).to_have_text("All dates · 1 update")
        expect(page.locator("#location-count")).to_have_text("1")
        expect(page.locator("#globe path.land").first).to_be_attached()
        check_json_requests(requests, [*initial[:2], "data/update-items/" + index["search_file"], *details(matching)])
    print("R19.4: a search-result 404 keeps one filtered slot and requests the named index and exactly one detail.")


def check_failed_slot(page, docs, rows, position):
    slot = page.locator(RESULTS + " article").nth(position)
    expect(slot.get_by_role("heading", name=f"Update {position + 1} could not be loaded.")).to_be_visible()
    retry = slot.get_by_role("button", name=f"Retry update {position + 1}")
    expect(retry).to_be_visible()
    expect(page.locator(RESULTS + " article")).to_have_count(15)
    check_update_cards(page, docs, rows[:position] + rows[position + 1 : 15])
    expect(page.locator(CAPTION)).to_have_text("All dates · 23 updates")
    expect(page.locator("#location-count")).to_have_text("23")
    expect(page.locator("#coverage-caption")).to_have_text("18 of 23 updates assigned to a country or region")
    expect(page.locator('#globe path.land-3[data-country="US"]')).to_have_attribute("d", re.compile("^M"))
    return retry


def check_detail_identity(browser, base, docs, index):
    rows = index["events"]
    first, swapped = rows[0], rows[6]
    assert first["id"] != swapped["id"]
    assert all(first[field] == swapped[field] for field in ("source", "topic", "observed_on"))
    target = base + detail(first)
    other_body = (docs / detail(swapped)).read_bytes()
    correct_body = (docs / detail(first)).read_bytes().replace(b"\r\n", b"\n")

    with fresh_page(browser, base) as (page, requests):
        page.route(target, lambda route: route.fulfill(content_type="application/json", body=other_body), times=1)
        page.goto(base + "?range=all")
        retry = check_failed_slot(page, docs, rows, 0)
        check_json_requests(requests, ["data/update-index.json", "data/country-boundaries.json", *details(rows[:15])])

        start = len(requests)
        checked_out = correct_body.replace(b"\n", b"\r\n")
        page.route(target, lambda route: route.fulfill(content_type="application/json", body=checked_out), times=1)
        retry.press("Enter")
        check_update_cards(page, docs, rows[:15])
        expect(page.get_by_role("button", name="Retry update 1")).to_have_count(0)
        check_json_requests(requests[start:], [detail(first)])
    print(
        "R19.1/R19.4: a different detail with identical index fields leaves one failed slot; one retry accepts the original CRLF body and restores 15 ordered links."
    )


def hold_detail_response(page, target, attempt):
    # Let the held HTTP response reach the caller even after the page aborts the request.
    path = json.dumps(urlsplit(target).path)
    page.add_init_script(f"""(() => {{
      const fetch = window.fetch;
      let attempts = 0;
      window.fetch = (url, options) => {{
        if (new URL(url, location.href).pathname !== {path} || ++attempts !== {attempt}) return fetch(url, options);
        const response = fetch(url, {{...options, signal: null}});
        window.heldDetailOptions = options;
        return new Promise(resolve => {{
          window.releaseDetail = async () => {{
            const result = await response;
            await result.clone().arrayBuffer();
            resolve(result);
            await new Promise(requestAnimationFrame);
            return result.status;
          }};
        }});
      }};
    }})();""")


def check_detail_races(browser, base, docs, index):
    rows = index["events"]
    position = 0
    target = base + detail(rows[position])
    with fresh_page(browser, base) as (page, requests):
        hold_detail_response(page, target, 1)
        page.route(target, lambda route: route.fulfill(status=404))
        page.goto(base + "?range=all")
        page.wait_for_function("Boolean(window.releaseDetail)")
        expect(page.locator(RESULTS)).to_have_text("Loading updates…")
        expect(page.locator("#globe path.land").first).to_be_attached()
        check_json_requests(requests, ["data/update-index.json", "data/country-boundaries.json", *details(rows[:15])])
        start = len(requests)
        page.get_by_role("button", name="Next", exact=True).click()
        check_update_cards(page, docs, rows[15:])
        assert page.evaluate("window.heldDetailOptions.signal.aborted")
        assert page.evaluate("window.releaseDetail()") == 404
        check_update_cards(page, docs, rows[15:])
        expect(page.locator("#page-status")).to_have_text("Page 2 of 2")
        expect(page.locator(RESULTS + " button")).to_have_count(0)
        check_json_requests(requests[start:], details(rows[15:]))
    print(
        "R19.3/R19.4: page 1's delayed 404 arrived after abort; page 2 kept 8 ordered cards and made exactly 8 detail requests."
    )

    for response_status in (200, 404):
        with fresh_page(browser, base) as (page, requests):
            hold_detail_response(page, target, 2)
            page.route(target, lambda route: route.fulfill(status=404), times=1 if response_status == 200 else 2)
            page.goto(base + "?range=all")
            retry = check_failed_slot(page, docs, rows, position)
            start = len(requests)
            with page.expect_request(target):
                retry.press("Enter")
            page.wait_for_function("Boolean(window.releaseDetail)")
            assert page.evaluate("window.heldDetailOptions.cache") == "reload"
            check_json_requests(requests[start:], [detail(rows[position])])
            start = len(requests)
            if response_status == 200:
                page.get_by_role("searchbox", name="Search").fill("zero-inflated counts")
                matching = [
                    row
                    for row in rows
                    if read_json(docs, detail(row))["title"] == "Two-Stage TabPFN for Zero-Inflated Counts"
                ]
                expected_requests = ["data/update-items/" + index["search_file"], *details(matching)]
            else:
                topic = next(row["topic"] for row in rows if row["topic"] != rows[position]["topic"])
                page.locator("#topic").select_option(topic)
                matching = [row for row in rows if row["topic"] == topic]
                expected_requests = details(matching)
            assert matching and rows[position] not in matching
            check_update_cards(page, docs, matching)
            assert page.evaluate("window.heldDetailOptions.signal.aborted")
            assert page.evaluate("window.releaseDetail()") == response_status
            check_update_cards(page, docs, matching)
            expect(page.locator(RESULTS + " button")).to_have_count(0)
            check_json_requests(requests[start:], expected_requests)
    print(
        "R19.3/R19.4: delayed retry 200 and 404 arrived after abort; the current named-search and topic results and exact requests stayed intact."
    )


def check_failures(browser, base, docs, index):
    rows = index["events"]

    with fresh_page(browser, base) as (page, _):
        page.route(base + "data/update-index.json", lambda route: route.fulfill(json={"schema_version": 9}))
        page.goto(base)
        expect(page.locator(CAPTION)).to_have_text("The public snapshot could not be loaded.")
        expect(page.locator("#snapshot-status")).to_have_text("Snapshot unavailable.")
        expect(page.locator(RESULTS)).to_have_text("Reload the page to try again.")

    with fresh_page(browser, base) as (page, _):
        page.route(
            base + "data/country-boundaries.json",
            lambda route: route.fulfill(json={"type": "FeatureCollection", "features": []}),
        )
        page.goto(base + "?range=all")
        check_update_cards(page, docs, rows[:15])
        expect(page.locator("#map-error")).not_to_have_attribute("hidden", "")
        expect(page.get_by_role("button", name="Zoom in")).to_have_count(0)
        assert page.locator("#globe").evaluate("node => node.hidden") is True

    with fresh_page(browser, base) as (page, _):
        page.route(base + "data/update-items/" + index["search_file"], lambda route: route.fulfill(body="{"))
        page.goto(base + "?range=all")
        check_update_cards(page, docs, rows[:15])
        page.get_by_role("searchbox", name="Search").fill("zero-inflated counts")
        expect(page.locator(RESULTS)).to_have_text(PAGE_ERROR)

    with fresh_page(browser, base) as (page, _):
        page.route(base + "data/radar/2026-Q4.json", lambda route: route.fulfill(json={}))
        page.goto(base + "radar/")
        expect(page.locator(RESULTS)).to_have_text(PAGE_ERROR)
    print("Existing startup, search, quarter, and geographic fallback paths exercised.")


def check_status(browser, base, index, legacy):
    if index.get("last_run") is None and index.get("last_attempt") is None:
        with fresh_page(browser, base) as (page, _):
            page.goto(base + "?range=all")
            status = "Initial editorial snapshot · automated collection pending." if legacy else UNAVAILABLE_STATUS
            expect(page.locator("#snapshot-status")).to_have_text(status)
    if legacy:
        return

    timestamp = "2026-12-12T00:01:00+00:00"
    success = {"started_at": timestamp, "checked": 25, "succeeded": 25}
    failed = {**success, "started_at": "2026-12-12T00:02:00+00:00", "succeeded": 0}
    partial_run = {**failed, "started_at": "2026-12-12T00:03:00+00:00", "succeeded": 20}
    equivalent_success = {**success, "started_at": "2026-12-11T19:01:00-05:00"}
    public_index = {key: value for key, value in index.items() if key not in ("last_run", "last_attempt")}
    eastern_date = "Dec 11, 2026"
    attempt_status = f"Latest recorded collection attempt in this snapshot · {eastern_date}"
    failed_status = f"{attempt_status} · 0 of 25 checks succeeded."
    success_status = f"{attempt_status} · 25 of 25 checks succeeded."
    for metadata, status in [
        ({}, UNAVAILABLE_STATUS),
        ({"last_run": None, "last_attempt": None}, UNAVAILABLE_STATUS),
        (
            {"last_run": success},
            f"Last recorded run with successful checks · {eastern_date} · 25 of 25 checks succeeded.",
        ),
        ({"last_run": None, "last_attempt": failed}, failed_status),
        (
            {"last_run": success, "last_attempt": failed},
            f"{failed_status} Previous recorded run with successful checks · {eastern_date} · 25 of 25 checks succeeded.",
        ),
        ({"last_run": partial_run, "last_attempt": partial_run}, f"{attempt_status} · 20 of 25 checks succeeded."),
        ({"last_run": success, "last_attempt": success}, success_status),
        ({"last_run": success, "last_attempt": equivalent_success}, success_status),
    ]:
        with fresh_page(browser, base) as (page, _):
            page.route(base + "data/update-index.json", respond(json={**public_index, **metadata}))
            page.goto(base + "?range=today")
            expect(page.locator("#snapshot-status")).to_have_text(status)
    print(
        "R15.1–2 and R15.4 browser: original v1, omitted and null metadata, failed and partial attempts, equal instants and Eastern dates."
    )


def smoke(docs, channel, legacy):
    index = read_json(docs, "data/update-index.json")
    handler = partial(ProjectHandler, directory=str(docs))
    with ProjectServer(("127.0.0.1", 0), handler) as server:
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        base = f"http://127.0.0.1:{server.server_port}{PROJECT}"
        try:
            with sync_playwright() as playwright:
                browser = playwright.chromium.launch(channel=channel)
                print(f"Chromium {browser.version} at {PROJECT}")
                check_url_compatibility(browser, base, docs, index["events"])
                check_calendar(browser, base, docs, index["events"])
                check_updates(browser, base, docs, index, legacy)
                if not legacy:
                    check_updates_jump(browser, base, docs, index["events"])
                    check_excel(browser, base, docs)
                check_standalone(browser, base, docs)
                check_proposals(browser, base)
                check_detail_failures(browser, base, docs, index, legacy)
                if not legacy:
                    check_detail_identity(browser, base, docs, index)
                    check_detail_races(browser, base, docs, index)
                check_failures(browser, base, docs, index)
                check_status(browser, base, index, legacy)
                assert browser.new_context().request.get(base.replace(PROJECT, "/data/update-index.json")).status == 404
                browser.close()
        finally:
            server.shutdown()
            thread.join()
    print("PASS: public browser smoke.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--channel", help="Use an installed Chromium channel such as chrome.")
    parser.add_argument("--docs", type=Path, help="Use an existing static tree of the same fixture for legacy parity.")
    args = parser.parse_args()
    with preview_docs(args.docs) as docs:
        legacy = args.docs is not None and (docs / "site.js").read_bytes().replace(b"\r\n", b"\n") == git(
            "show", f"{FIXTURE}:docs/site.js"
        ).replace(b"\r\n", b"\n")
        smoke(docs, args.channel, legacy)


if __name__ == "__main__":
    main()
