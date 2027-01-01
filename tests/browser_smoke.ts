/** Exercise the public snapshot in Chromium at the GitHub Pages project path. */
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, renameSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { chromium, type Browser, type Locator, type Page } from "playwright";
import { expect } from "playwright/test";
import type { Event, ExcelProject, Feed, FilterIndex, FilterRow, Quarter, Run, SourceCatalog } from "../contracts/v1.ts";
import { serveDocs } from "../scripts/preview.ts";
import { archive, git } from "./public_fixture.ts";

const PROJECT = "/AI-Actuarial-CaseStudy/";
const FIXTURE = "8a366bacd61673a6503f5efdddc5d7e2c0ed7c0b";
const CAPTION = "#period-caption";
const RESULTS = "#results";
const PAGE_ERROR = "This page could not be loaded. Reload the site to try again.";
const UNAVAILABLE_STATUS = "Collection status unavailable in this snapshot.";
const FIXED_TIME = new Date("2026-12-12T15:00:00Z");

type ViewportOptions = { width?: number; height?: number; touch?: boolean; javascript?: boolean };

async function freshPage(
  browser: Browser,
  base: string,
  check: (page: Page, requests: string[]) => Promise<void>,
  { width = 1440, height = 940, touch = false, javascript = true }: ViewportOptions = {},
) {
  const page = await browser.newPage({
    viewport: { width, height }, isMobile: touch, hasTouch: touch, javaScriptEnabled: javascript,
  });
  page.setDefaultTimeout(8000);
  const requests: string[] = [];
  const errors: Error[] = [];
  try {
    await page.clock.setFixedTime(FIXED_TIME);
    page.on("request", (request) => requests.push(request.url()));
    page.on("pageerror", (error) => errors.push(error));
    await check(page, requests);
    assert.deepEqual(errors, []);
    assert(requests.every((url) => url.startsWith(base)), JSON.stringify(requests));
  } finally {
    await page.close();
  }
}

function readJson<T>(docs: string, filename: string): T {
  return JSON.parse(readFileSync(join(docs, filename), "utf8"));
}

function detail(row: FilterRow) {
  return `data/update-items/${row.id}.json`;
}

function requestsFor(requests: string[], suffix: string) {
  return requests.map((url) => new URL(url).pathname)
    .filter((path) => path.endsWith(suffix))
    .map((path) => path.slice(PROJECT.length));
}

function checkJsonRequests(requests: string[], expected: string[]) {
  assert.deepEqual(requestsFor(requests, ".json").sort(), [...expected].sort());
}

function query(url: string) {
  const params = new URL(url).searchParams;
  const pairs = [...new Set(params.keys())].map((key) => [key, params.getAll(key).filter(Boolean)] as const);
  return Object.fromEntries(pairs.filter(([, values]) => values.length));
}

async function checkCards(page: Page, urls: string[]) {
  const links = page.locator(RESULTS + " article h3 a");
  await expect(links).toHaveCount(urls.length);
  assert.deepEqual(await links.evaluateAll((links) => links.map((link) => (link as HTMLAnchorElement).href)), urls);
}

async function checkUpdateCards(page: Page, docs: string, rows: FilterRow[]) {
  await checkCards(page, rows.map((row) => readJson<Event>(docs, detail(row)).url));
}

function searchMatches(docs: string, rows: FilterRow[]) {
  return rows.filter((row) => readJson<Event>(docs, detail(row)).title === "Two-Stage TabPFN for Zero-Inflated Counts");
}

async function checkUpdatesJump(browser: Browser, base: string, docs: string, rows: FilterRow[]) {
  const allDates = base + "?range=all";
  const matchingUrl = allDates + "&q=zero-inflated+counts";
  const emptyUrl = allDates + "&q=no+matches+for+these+words";
  const matches = searchMatches(docs, rows);
  assert.equal(matches.length, 1);

  for (const [width, height] of [[1440, 940], [390, 844], [360, 800]] as const) {
    const touch = width < 580;
    await freshPage(browser, base, async (page, requests) => {
      await page.goto(allDates);
      await checkUpdateCards(page, docs, rows.slice(0, 15));
      await expect(page.locator("#globe path.land").first()).toBeAttached();
      await checkNoOverflow(page);
      const shortcut = page.locator(".intro").getByRole("link", { name: "View updates", exact: true });
      const skip = page.getByRole("link", { name: "Skip to results", exact: true });
      if (touch) {
        await expect(shortcut).toBeInViewport({ ratio: 1 });
      } else {
        await expect(shortcut).toBeHidden();
        await page.keyboard.press("Tab");
        await expect(skip).toBeFocused();
      }
      await page.getByRole("button", { name: "Next", exact: true }).click();
      await checkUpdateCards(page, docs, rows.slice(15));
      await page.evaluate("scrollTo(0, 0)");
      const historyLength = await page.evaluate("history.length");
      const start = requests.length;
      if (touch) {
        await shortcut.tap();
      } else {
        await skip.focus();
        await page.keyboard.press("Enter");
      }
      await expect(page.locator("#page-status")).toHaveText("Page 2 of 2");
      await checkUpdateCards(page, docs, rows.slice(15));
      await checkJumpDestination(page, page.locator(RESULTS + " article").first());
      checkJsonRequests(requests.slice(start), []);
      assert.equal(page.url(), allDates);
      assert.equal(await page.evaluate("history.length"), historyLength);
    }, { width, height, touch });
  }

  for (const [url, search] of [[matchingUrl, "zero-inflated counts"], [emptyUrl, "no matches for these words"]] as const) {
    await freshPage(browser, base, async (page, requests) => {
      await page.goto(url);
      await expect(page.locator("#globe path.land").first()).toBeAttached();
      let result: Locator;
      if (url === matchingUrl) {
        await checkUpdateCards(page, docs, matches);
        result = page.locator(RESULTS + " article").first();
      } else {
        result = page.getByText("No matches for these filters.", { exact: true });
        await expect(result).toBeVisible();
      }
      const historyLength = await page.evaluate("history.length");
      const start = requests.length;
      await page.getByRole("link", { name: "View updates", exact: true }).tap();
      await checkJumpDestination(page, result);
      await expect(page.getByRole("searchbox", { name: "Search" })).toHaveValue(search);
      checkJsonRequests(requests.slice(start), []);
      assert.equal(page.url(), url);
      assert.equal(await page.evaluate("history.length"), historyLength);
      await checkNoOverflow(page);
    }, { width: 390, height: 844, touch: true });
  }

  await freshPage(browser, base, async (page) => {
    await page.goto(matchingUrl + "#updates");
    await checkUpdateCards(page, docs, matches);
    await expect(page.locator("#stream-title")).toBeInViewport({ ratio: 1 });
    // Filters replace the current entry. Add a second entry to exercise browser traversal.
    await page.evaluate((url) => history.pushState(null, "", url), allDates);
    await page.goBack();
    await expect(page.getByRole("searchbox", { name: "Search" })).toHaveValue("zero-inflated counts");
    await page.goForward();
    await checkUpdateCards(page, docs, rows.slice(0, 15));
    await expect(page.getByRole("searchbox", { name: "Search" })).toHaveValue("");
    const skip = page.getByRole("link", { name: "Skip to results", exact: true });
    await skip.focus();
    const [opened] = await Promise.all([
      page.context().waitForEvent("page"),
      skip.click({ modifiers: ["ControlOrMeta"] }),
    ]);
    await opened.waitForURL(allDates + "#updates");
    await opened.close();
    assert.equal(page.url(), allDates);
  });

  await freshPage(browser, base, async (page) => {
    await page.goto(matchingUrl);
    await page.getByRole("link", { name: "View updates", exact: true }).tap();
    assert.equal(page.url(), matchingUrl + "#updates");
    await expect(page.locator("#stream-title")).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole("link", { name: "public feed" })).toBeInViewport();
  }, { width: 390, height: 844, touch: true, javascript: false });
  console.log(
    "R21.1–R21.5: mobile and keyboard jumps, pinned pagination and filters, zero JSON on jumps, native links, and no overflow.",
  );
}

async function checkNoOverflow(page: Page) {
  assert(await page.evaluate("document.documentElement.scrollWidth === document.documentElement.clientWidth"));
}

async function checkJumpDestination(page: Page, result: Locator) {
  const heading = page.locator("#stream-title");
  await expect(heading).toBeFocused();
  await expect(heading).toBeInViewport({ ratio: 1 });
  await expect(result).toBeInViewport();
}

async function checkCalendar(browser: Browser, base: string, docs: string, rows: FilterRow[]) {
  await freshPage(browser, base, async (page, requests) => {
    await page.goto(base);
    await expect(page.locator(CAPTION)).toHaveText("Dec 6 – Dec 12, 2026 · 23 updates");
    await expect(page.getByLabel("Date range")).toHaveValue("last-7-days");
    await checkUpdateCards(page, docs, rows.slice(0, 15));
    assert.equal(page.url(), base);

    await page.goto(base + "?period=2026-12-11");
    await expect(page.locator(CAPTION)).toHaveText("Dec 11, 2026 · 7 updates");
    await expect(page.getByLabel("Date range")).toHaveValue("2026-12-11");
    await checkUpdateCards(page, docs, rows.filter((row) => row.observed_on === "2026-12-11"));

    await page.goto(base + "?view=weekly&period=2026-12-07");
    await expect(page.locator(CAPTION)).toHaveText("Dec 7 – Dec 13, 2026 · 23 updates");
    await expect(page.getByLabel("Date range")).toHaveValue("2026-12-07");
    await checkUpdateCards(page, docs, rows.slice(0, 15));
    await page.locator("#topic").selectOption("Research");
    await checkUpdateCards(page, docs, rows.filter((row) => row.topic === "Research"));
    assert.deepEqual(query(page.url()), { view: ["weekly"], period: ["2026-12-07"], topic: ["Research"] });

    const start = requests.length;
    await page.goto(base + "?range=today");
    await expect(page.locator(RESULTS)).toHaveText("No entries found for this period.");
    await expect(page.locator("#globe path.land").first()).toBeAttached();
    checkJsonRequests(requests.slice(start), ["data/update-index.json", "data/country-boundaries.json"]);
  });
  console.log("Updates calendar: fixed Eastern clock, default, legacy daily and weekly URLs, and empty date.");
}

async function checkUrlCompatibility(browser: Browser, base: string, docs: string, rows: FilterRow[]) {
  await freshPage(browser, base, async (page) => {
    await page.addInitScript("delete URL.canParse");
    await page.goto(base + "?range=all");
    assert.equal(await page.evaluate("typeof URL.canParse"), "undefined");
    await expect(page.locator(CAPTION)).toHaveText("All dates · 23 updates");
    await checkUpdateCards(page, docs, rows.slice(0, 15));
  });
  console.log("Updates loads the same 15 cards without URL.canParse.");
}

async function checkUpdates(browser: Browser, base: string, docs: string, index: FilterIndex, legacy: boolean) {
  const rows = index.events;
  const sources = new Map(index.sources.map((source) => [source.id, source]));
  const countries = rows.map((row) => sources.get(row.source)!.country ?? null);
  assert.deepEqual([
    sources.size, rows.length, ...[null, "US", "GB"].map((name) => countries.filter((country) => country === name).length),
  ], [25, 23, 5, 7, 4]);

  await freshPage(browser, base, async (page, requests) => {
    await page.goto(base + "?range=all");
    await expect(page.locator(CAPTION)).toHaveText("All dates · 23 updates");
    await expect(page.locator("#page-status")).toHaveText("Page 1 of 2");
    await expect(page.locator("#total-sources")).toHaveText("25");
    await expect(page.locator("#total-events")).toHaveText("23");
    await expect(page.locator("#coverage-caption")).toHaveText("18 of 23 updates assigned to a country or region");
    await expect(page.locator("#unclassified-count")).toHaveText("5");
    await expect(page.locator(RESULTS)).toHaveAttribute("aria-live", "polite");
    await expect(page.locator('#top-countries button[data-country="US"]')).toHaveText("United States7");
    await expect(page.locator('#top-countries button[data-country="GB"]')).toHaveText("United Kingdom4");
    await expect(page.locator(RESULTS + " article .meta").first()).toContainText("Research update: November 29, 2026");
    await checkUpdateCards(page, docs, rows.slice(0, 15));
    const globe = page.getByRole("img", { name: "Interactive globe" });
    await expect(globe).toHaveAccessibleDescription(/use arrow keys to rotate/);
    const us = globe.locator('path.land-3[data-country="US"]');
    await expect(us).toHaveAttribute("d", /^M/);
    checkJsonRequests(requests, initialJsonRequests(rows));
    const scripts = requestsFor(requests, ".js");
    for (const script of ["site.js", "globe.js", "vendor/d3-array.v3.min.js", "vendor/d3-geo.v3.min.js"]) {
      assert(scripts.includes(script), JSON.stringify(scripts));
    }
    await page.keyboard.press("Tab");
    await expect(page.getByRole("link", { name: "Skip to results" })).toBeFocused();
    if (!legacy) {
      await expect(page.getByRole("link", { name: "Open AI Climate Monitor" })).toHaveAttribute(
        "href", "https://ferryhe.github.io/AI-climate-monitor/",
      );
      await page.getByRole("button", { name: "Switch to dark mode" }).click();
      await expect(page.locator("#ocean stop").first()).toHaveCSS("stop-color", "rgb(40, 81, 106)");
      await page.getByRole("button", { name: "Switch to light mode" }).click();
      await expect(page.locator("#ocean stop").first()).toHaveCSS("stop-color", "rgb(244, 252, 255)");
    }

    let start = requests.length;
    await page.getByRole("button", { name: "Next", exact: true }).press("Enter");
    await checkUpdateCards(page, docs, rows.slice(15));
    await expect(page.locator("#page-status")).toHaveText("Page 2 of 2");
    await expect(page.getByRole("heading", { name: "Updates", exact: true })).toBeFocused();
    await expect(page.getByRole("button", { name: "Next", exact: true })).toBeDisabled();
    await expect(page.locator("#location-count")).toHaveText("23");
    checkJsonRequests(requests.slice(start), rows.slice(15).map(detail));

    start = requests.length;
    const search = page.getByRole("searchbox", { name: "Search" });
    await search.fill("zero-inflated counts");
    const matches = searchMatches(docs, rows);
    assert.equal(matches.length, 1);
    await checkUpdateCards(page, docs, matches);
    await expect(page.locator(RESULTS + " article .meta")).toContainText("Source date: Nov 23, 2026");
    checkJsonRequests(requests.slice(start), ["data/update-items/" + index.search_file, ...matches.map(detail)]);

    start = requests.length;
    await page.getByRole("link", { name: "Browse source directory" }).click();
    await expect(page.locator(CAPTION)).toHaveText(legacy ? "Public sources · 0 sources" : "Public sources · 25 sources");
    assert.deepEqual(query(page.url()), legacy ? { q: ["zero-inflated counts"] } : {});
    if (!legacy) {
      const catalog = readJson<SourceCatalog>(docs, "data/sources.json").sources;
      assert(catalog.slice(0, 12).some((source) => source.id === "ifoa-actuarial-tabpfn"));
      await checkCards(page, catalog.slice(0, 12).map((source) => source.url));
    }
    checkJsonRequests(requests.slice(start), ["data/sources.json"]);
    await page.goBack();
    await checkUpdateCards(page, docs, matches);
    await expect(search).toHaveValue("zero-inflated counts");

    start = requests.length;
    await search.fill("No match for these words");
    await expect(page.locator(RESULTS)).toHaveText("No matches for these filters.");
    checkJsonRequests(requests.slice(start), []);
    await search.fill("");
    await checkUpdateCards(page, docs, rows.slice(0, 15));
    await expect(us).toHaveAttribute("d", /^M/);

    const path = await us.getAttribute("d");
    assert(path !== null);
    await globe.press("ArrowRight");
    await expect(us).not.toHaveAttribute("d", path);
    await expect(globe).toBeFocused();
    await globe.press("Home");
    await expect(us).toHaveAttribute("d", path);
    await page.getByRole("button", { name: "Zoom in" }).click();
    await expect(us).not.toHaveAttribute("d", path);
    await page.getByRole("button", { name: "Reset globe view" }).click();
    await expect(us).toHaveAttribute("d", path);

    const usMarker = globe.locator('.country-marker[data-country="US"]');
    await usMarker.hover();
    await expect(page.locator("#map-tooltip")).toHaveText("United States · 7 matching updates");
    await usMarker.click();
    await checkUpdateCards(page, docs, rows.filter((_, i) => countries[i] === "US"));
    const usRank = page.locator('#top-countries button[data-country="US"]');
    await expect(usRank).toHaveAttribute("aria-pressed", "true");
    await expect(globe.locator('path.selected-land[data-country="US"]')).toBeAttached();
    await usRank.click();
    await checkUpdateCards(page, docs, rows.slice(0, 15));

    await page.locator("#country").selectOption("GB");
    await expect(page.locator("#location-name")).toHaveText("United Kingdom");
    await expect(globe.locator('path.selected-land[data-country="GB"]')).toBeAttached();
    const britishRows = rows.filter((_, i) => countries[i] === "GB");
    await checkUpdateCards(page, docs, britishRows);
    if (!legacy) {
      await search.fill("zero-inflated counts");
      await checkUpdateCards(page, docs, matches);
      await page.getByRole("link", { name: "Browse source directory" }).click();
      await expect(page.locator(CAPTION)).toHaveText("Public sources · 1 source · United Kingdom");
      assert.deepEqual(query(page.url()), { country: ["GB"] });
      await page.goBack();
      await checkUpdateCards(page, docs, matches);
      await search.fill("");
      await checkUpdateCards(page, docs, britishRows);
    }
    await page.locator("#region").selectOption("Global");
    const globalRows = rows.filter((row) => sources.get(row.source)!.region === "Global");
    await checkUpdateCards(page, docs, globalRows);
    const unclassified = page.getByRole("button", { name: "Global / Unclassified" });
    await unclassified.click();
    await expect(unclassified).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator("#region")).toHaveValue("Global");
    assert.deepEqual(query(page.url()), { range: ["all"], country: ["unclassified"], region: ["Global"] });
    await checkUpdateCards(page, docs, globalRows.filter((row) => !sources.get(row.source)!.country));
    if (!legacy) {
      await page.getByRole("link", { name: "Browse source directory" }).click();
      assert.deepEqual(query(page.url()), { country: ["unclassified"], region: ["Global"] });
      await page.goBack();
      await expect(unclassified).toHaveAttribute("aria-pressed", "true");
    }
    await unclassified.click();
    await expect(unclassified).toHaveAttribute("aria-pressed", "false");
    await expect(page.locator("#region")).toHaveValue("Global");
    assert.deepEqual(query(page.url()), { range: ["all"], region: ["Global"] });
    await checkUpdateCards(page, docs, globalRows);
    if (!legacy) {
      await page.getByRole("link", { name: "Browse source directory" }).click();
      assert.deepEqual(query(page.url()), { region: ["Global"] });
      await page.goBack();
      await page.locator("#region").selectOption("");
      await page.locator("#topic").selectOption("Governance");
      await expect(page.locator(CAPTION)).toHaveText("All dates · 4 updates");
      await page.getByRole("link", { name: "Browse source directory" }).click();
      await expect(page.locator(CAPTION)).toHaveText("Public sources · 25 sources");
      assert.equal(new URL(page.url()).search, "");
    }
  });
  console.log(
    "R12.3, R18 and R21 desktop subsets: ordered cards, country counts, redirects, globe pointer and keyboard, and focus.",
  );
  console.log("R22.2: exact 15 + 8 detail URLs, one named search plus its matching detail, no other JSON.");
}

function checkStandaloneScripts(requests: string[]) {
  const scripts = requestsFor(requests, ".js").filter((path) => path !== "theme.js");
  assert.deepEqual(scripts, scripts.includes("contracts/v1.js") ? ["site.js", "contracts/v1.js"] : ["site.js"]);
}

async function checkStandalone(browser: Browser, base: string, docs: string) {
  await freshPage(browser, base, async (page, requests) => {
    const catalog = readJson<SourceCatalog>(docs, "data/sources.json").sources;
    await page.goto(base + "sources/");
    await expect(page.locator(CAPTION)).toHaveText("Public sources · 25 sources");
    for (let number = 0; number < 3; number++) {
      if (number) await page.getByRole("button", { name: "Next", exact: true }).click();
      await checkCards(page, catalog.slice(number * 12, (number + 1) * 12).map((source) => source.url));
    }
    checkJsonRequests(requests, ["data/sources.json"]);
    checkStandaloneScripts(requests);

    for (const [filter, field, value, sourceId] of [
      ["q=IFoA+Tabular", "#search", "IFoA Tabular", "ifoa-actuarial-tabpfn"],
      ["topic=Governance", "#topic", "Governance", "dav-fairness-notebooks"],
    ] as const) {
      const start = requests.length;
      await page.goto(base + "sources/?" + filter);
      await expect(page.locator(field)).toHaveValue(value);
      await expect(page.locator(CAPTION)).toHaveText("Public sources · 1 source");
      await checkCards(page, catalog.filter((source) => source.id === sourceId).map((source) => source.url));
      checkJsonRequests(requests.slice(start), ["data/sources.json"]);
    }

    let start = requests.length;
    await page.goto(base + "?view=sources&country=GB&topic=Research#updates");
    await expect(page).toHaveURL(base + "sources/?country=GB&topic=Research#updates");
    await expect(page.locator(CAPTION)).toHaveText("Public sources · 1 source · United Kingdom");
    const britishSources = catalog.filter((source) => source.country === "GB").map((source) => source.url);
    await checkCards(page, britishSources);
    await page.locator("#region").selectOption("Europe");
    await page.getByRole("searchbox", { name: "Search" }).fill("IFoA Tabular");
    await checkCards(page, britishSources);
    assert.deepEqual(query(page.url()), { topic: ["Research"], region: ["Europe"], q: ["IFoA Tabular"] });
    checkJsonRequests(requests.slice(start), ["data/sources.json"]);
    start = requests.length;
    await page.reload();
    await checkCards(page, britishSources);
    checkJsonRequests(requests.slice(start), ["data/sources.json"]);
  });

  await freshPage(browser, base, async (page, requests) => {
    await page.goto(base + "radar/");
    let events: Quarter = [];
    for (const [quarter, total] of [["2026-Q4", 7], ["2026-Q3", 2], ["2026-Q2", 1]] as const) {
      if (quarter !== "2026-Q4") await page.locator("#period").selectOption(quarter);
      events = readJson<Quarter>(docs, `data/radar/${quarter}.json`);
      assert.equal(events.length, total);
      await checkCards(page, events.map((event) => event.url));
      const wording = total === 1 ? "evidence item" : "evidence items";
      await expect(page.locator(CAPTION)).toHaveText(`${quarter.replace("-", " ")} · ${total} ${wording}`);
      const markdown = `data/radar/${quarter}.md`;
      const downloadLink = page.getByRole("link", { name: `Download ${quarter.replace("-", " ")} Markdown` });
      await expect(downloadLink).toHaveAttribute("href", base + markdown);
      if (quarter === "2026-Q3") {
        const [download] = await Promise.all([page.waitForEvent("download"), downloadLink.click()]);
        assert.deepEqual(readFileSync(await download.path()), readFileSync(join(docs, markdown)));
      }
    }
    checkJsonRequests(
      requests,
      ["data/radar/index.json", "data/radar/2026-Q4.json", "data/radar/2026-Q3.json", "data/radar/2026-Q2.json"],
    );
    checkStandaloneScripts(requests);

    const start = requests.length;
    await page.goto(base + "?view=radar&period=2026-Q2#updates");
    await expect(page).toHaveURL(base + "radar/?period=2026-Q2#updates");
    await checkCards(page, events.map((event) => event.url));
    await page.locator("#topic").selectOption(events[0]!.topic);
    await checkCards(page, events.map((event) => event.url));
    await page.getByRole("searchbox", { name: "Search" }).fill("No match for these words");
    await expect(page.locator(RESULTS)).toHaveText("No matches for these filters.");
    checkJsonRequests(requests.slice(start), ["data/radar/index.json", "data/radar/2026-Q2.json"]);
  });
  console.log(
    "R13.2–3 and R22.3 browser subsets: independent Sources/Radar requests and selected Q2/Q3/Q4 counts of 1/2/7.",
  );
}

async function checkExcel(browser: Browser, base: string, docs: string) {
  const { projects } = readJson<{ projects: ExcelProject[] }>(docs, "excel/projects.json");
  const newest = projects.sort((a, b) => Date.parse(b.committed) - Date.parse(a.committed));
  const feed = readJson<Feed>(docs, "data/updates.json");
  await freshPage(browser, base, async (page, requests) => {
    await page.goto(base + "excel/");
    const cards = page.locator("#projects article");
    await expect(cards.locator(".owner")).toHaveText(newest.map(p => p.repository));
    await checkNoOverflow(page);
    await page.locator("#area").selectOption("Validation");
    await expect(cards.locator(".owner")).toHaveText(newest.filter(p => p.area === "Validation").map(p => p.repository));
    await page.locator("#search").fill("excel-TWIN");
    await expect(cards).toHaveCount(1);
    checkJsonRequests(requests, ["excel/projects.json"]);
    const event = feed.events[0];
    assert(event);
    const review = {
      ...event,
      url: "https://github.com/d0m3n1c0x/excel-twin/pull/7",
      title: "Reconciliation checks",
    };
    await page.route(base + "data/updates.json", (route) => route.fulfill({ json: { ...feed, events: [review] } }));
    await page.locator("#activity").click();
    await expect(cards.filter({ hasText: "Monitor review" })).toHaveCount(1);
    await expect(cards.getByText("Release", { exact: true })).toHaveCount(1);
    await expect(cards.locator("a[href*='/commit/']")).toHaveCount(1);
    await checkNoOverflow(page);
    await page.locator("#directory").click();
    await page.locator("#search").fill("unmatched-project");
    await expect(page.locator("#projects")).toContainText("No matches");
    await page.locator("#reset").click();
    await expect(cards).toHaveCount(projects.length);
    checkJsonRequests(requests, ["excel/projects.json", "data/updates.json"]);
    await page.route(base + "data/updates.json", (route) => route.abort());
    await cards.filter({ hasText: "LifeMetrics" }).getByText("Updates", { exact: true }).click();
    await expect(page.locator("#warning")).toContainText("could not be loaded");
    await expect(cards.locator("a[href*='/commit/']")).toHaveCount(1);
  }, { width: 390, height: 844, touch: true });
  console.log("Excel directory, search, filters, releases, linked reviews and partial failure passed.");
}

async function checkProposals(browser: Browser, base: string) {
  await freshPage(browser, base, async (page, requests) => {
    await page.goto(base + "contributions/");
    const nav = page.getByRole("navigation", { name: "Site navigation" });
    for (const [label, path] of [
      ["Updates", base], ["Sources", base + "sources/"], ["Quarterly Radar", base + "radar/"],
      ["IAA Proposals", base + "contributions/"],
    ] as const) {
      assert.equal(await nav.getByRole("link", { name: label, exact: true })
        .evaluate((link) => (link as HTMLAnchorElement).href), path);
    }
    for (const [title, slug] of [
      ["Two-Stage TabPFN for Zero-Inflated Counts", "two-stage-tabpfn"],
      ["Non-Life Pricing Agent", "non-life-pricing-agent"],
    ] as const) {
      await page.getByRole("link", { name: new RegExp(title) }).click();
      await expect(page).toHaveURL(base + "contributions/" + slug + ".html");
      await expect(page.getByRole("heading", { level: 1 })).toContainText(title);
      await page.locator("a.contribution-back").click();
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Proposed IAA catalog entries");
    }
    for (const name of ["December 10 English draft archive", "IAA contribution review"]) {
      const href = await page.getByRole("link", { name }).evaluate((link) => (link as HTMLAnchorElement).href);
      assert(href.startsWith(base));
      const response = await page.request.get(href);
      assert(response.ok());
      assert((await response.body()).length);
    }
    checkJsonRequests(requests, []);
  });
  console.log("R10.3 and R20.1 browser subsets: all four navigation links, two proposals, return links and Markdown.");
}

function initialJsonRequests(rows: FilterRow[]) {
  return ["data/update-index.json", "data/country-boundaries.json", ...rows.slice(0, 15).map(detail)];
}

async function checkDetailFailures(browser: Browser, base: string, docs: string, index: FilterIndex, legacy: boolean) {
  const rows = index.events;
  const initial = initialJsonRequests(rows);
  if (legacy) {
    for (const [status, body] of [[404, ""], [200, "{"], [200, "{}"]] as const) {
      await freshPage(browser, base, async (page, requests) => {
        await page.route(base + detail(rows[0]!), (route) => route.fulfill({ status, body }));
        await page.goto(base + "?range=all");
        await expect(page.locator(RESULTS)).toHaveText(PAGE_ERROR);
        await checkCards(page, []);
        await expect(page.locator("#location-count")).toHaveText("23");
        await expect(page.locator("#globe path.land").first()).toBeAttached();
        checkJsonRequests(requests, initial);
      });
    }
    console.log("R19 baseline: 404, malformed JSON and {} each hid all 15 cards; coverage stayed at 23.");
    return;
  }

  for (const [label, position, status, body] of [
    ["404", 0, 404, ""], ["malformed JSON", 5, 200, "{"], ["empty object", 5, 200, "{}"],
  ] as const) {
    await freshPage(browser, base, async (page, requests) => {
      await page.route(base + detail(rows[position]!), (route) => route.fulfill({ status, body }));
      await page.goto(base + "?range=all");
      await checkFailedSlot(page, docs, rows, position);
      checkJsonRequests(requests, initial);
      console.log(
        `R19.1/R19.4 ${label}: 15 detail requests, 14 ordered cards, retry at slot ${position + 1}, and Globe total 23.`,
      );
    });
  }

  const position = 5;
  const target = base + detail(rows[position]!);
  const original = readJson<Event>(docs, detail(rows[position]!));
  const otherSource = index.sources.find((source) => source.id !== original.source);
  const otherTopic = index.topics.find((topic) => topic !== original.topic);
  assert(otherSource && otherTopic);
  for (const [field, value] of [
    ["source", "missing-source"], ["source", otherSource.id], ["topic", otherTopic], ["observed_on", "2025-01-01"],
  ] as const) {
    await freshPage(browser, base, async (page, requests) => {
      await page.route(target, (route) => route.fulfill({ json: { ...original, [field]: value } }));
      await page.goto(base + "?range=all");
      await checkFailedSlot(page, docs, rows, position);
      checkJsonRequests(requests, initial);
    });
  }

  await freshPage(browser, base, async (page, requests) => {
    const title = JSON.stringify(original.title + " ↗");
    await page.addInitScript(`(() => {
      const property = Object.getOwnPropertyDescriptor(Node.prototype, 'textContent');
      Object.defineProperty(Node.prototype, 'textContent', {...property, set(value) {
        if (this instanceof HTMLAnchorElement && value === ${title}) throw new Error('Fixture card rendering failure');
        property.set.call(this, value);
      }});
    })();`);
    await page.goto(base + "?range=all");
    await checkFailedSlot(page, docs, rows, position);
    checkJsonRequests(requests, initial);
  });
  console.log(
    "R19.1: unknown and different sources, mismatched topic and date, and a per-card DOM render error each isolated one slot.",
  );

  await freshPage(browser, base, async (page, requests) => {
    await holdDetailResponse(page, target, 2);
    await page.route(target, (route) => route.fulfill({ status: 404 }), { times: 2 });
    await page.goto(base + "?range=all");
    const retry = await checkFailedSlot(page, docs, rows, position);
    checkJsonRequests(requests, initial);
    let start = requests.length;
    await Promise.all([page.waitForRequest(target), retry.press("Enter")]);
    await page.waitForFunction("Boolean(window.releaseDetail)");
    await expect(retry).toBeDisabled();
    await retry.evaluate((node) => {
      const button = node as HTMLButtonElement;
      button.click();
      button.click();
    });
    assert.equal(await page.evaluate("window.releaseDetail()"), 404);
    await expect(retry).toBeEnabled();
    await checkFailedSlot(page, docs, rows, position);
    checkJsonRequests(requests.slice(start), [detail(rows[position]!)]);

    start = requests.length;
    await retry.press("Enter");
    await checkUpdateCards(page, docs, rows.slice(0, 15));
    await expect(page.locator(RESULTS + " article").nth(position).getByRole("link")).toBeFocused();
    await expect(page.getByRole("button", { name: /^Retry update / })).toHaveCount(0);
    checkJsonRequests(requests.slice(start), [detail(rows[position]!)]);
    await expect(page.locator("#location-count")).toHaveText("23");
  });
  console.log(
    "R19.2/R19.4: two retry attempts each made one original-ID request; duplicate clicks made zero, and recovery restored all 15 links in order.",
  );

  await freshPage(browser, base, async (page, requests) => {
    const itemsBase = base + "data/update-items/";
    await page.route(
      (url) => url.href.startsWith(itemsBase) && /^[a-f0-9]{64}\.json$/.test(url.href.slice(itemsBase.length)),
      (route) => route.fulfill({ status: 404 }),
    );
    await page.goto(base + "?range=all");
    await expect(page.getByRole("button", { name: /^Retry update / })).toHaveCount(15);
    await expect(page.getByRole("heading", { name: /^Update \d+ could not be loaded\.$/ })).toHaveCount(15);
    await checkCards(page, []);
    await expect(page.locator(CAPTION)).toHaveText("All dates · 23 updates");
    await expect(page.locator("#location-count")).toHaveText("23");
    await expect(page.getByRole("button", { name: "Next", exact: true })).toBeEnabled();
    checkJsonRequests(requests, initial);
  });
  console.log("R19.2: all 15 failures show their own explanation and retry; pagination and 23 matches remain visible.");

  await freshPage(browser, base, async (page, requests) => {
    const matching = searchMatches(docs, rows);
    assert.equal(matching.length, 1);
    await page.route(base + detail(matching[0]!), (route) => route.fulfill({ status: 404 }));
    await page.goto(base + "?range=all&q=zero-inflated+counts");
    await expect(page.getByRole("button", { name: "Retry update 1" })).toBeVisible();
    await expect(page.locator(RESULTS + " article")).toHaveCount(1);
    await expect(page.locator(CAPTION)).toHaveText("All dates · 1 update");
    await expect(page.locator("#location-count")).toHaveText("1");
    await expect(page.locator("#globe path.land").first()).toBeAttached();
    checkJsonRequests(requests, [...initial.slice(0, 2), "data/update-items/" + index.search_file, ...matching.map(detail)]);
  });
  console.log("R19.4: a search-result 404 keeps one filtered slot and requests the named index and exactly one detail.");
}

async function checkFailedSlot(page: Page, docs: string, rows: FilterRow[], position: number) {
  const slot = page.locator(RESULTS + " article").nth(position);
  await expect(slot.getByRole("heading", { name: `Update ${position + 1} could not be loaded.` })).toBeVisible();
  const retry = slot.getByRole("button", { name: `Retry update ${position + 1}` });
  await expect(retry).toBeVisible();
  await expect(page.locator(RESULTS + " article")).toHaveCount(15);
  await checkUpdateCards(page, docs, [...rows.slice(0, position), ...rows.slice(position + 1, 15)]);
  await expect(page.locator(CAPTION)).toHaveText("All dates · 23 updates");
  await expect(page.locator("#location-count")).toHaveText("23");
  await expect(page.locator("#coverage-caption")).toHaveText("18 of 23 updates assigned to a country or region");
  await expect(page.locator('#globe path.land-3[data-country="US"]')).toHaveAttribute("d", /^M/);
  return retry;
}

async function checkDetailIdentity(browser: Browser, base: string, docs: string, index: FilterIndex) {
  const rows = index.events;
  const first = rows[0];
  const swapped = rows[6];
  assert(first && swapped);
  assert.notEqual(first.id, swapped.id);
  for (const field of ["source", "topic", "observed_on"] as const) assert.equal(first[field], swapped[field]);
  const target = base + detail(first);
  const otherBody = readFileSync(join(docs, detail(swapped)));
  const correctBody = readFileSync(join(docs, detail(first)), "utf8").replaceAll("\r\n", "\n");

  await freshPage(browser, base, async (page, requests) => {
    await page.route(target, (route) => route.fulfill({ contentType: "application/json", body: otherBody }), { times: 1 });
    await page.goto(base + "?range=all");
    const retry = await checkFailedSlot(page, docs, rows, 0);
    checkJsonRequests(requests, initialJsonRequests(rows));

    const start = requests.length;
    const checkedOut = correctBody.replaceAll("\n", "\r\n");
    await page.route(target, (route) => route.fulfill({ contentType: "application/json", body: checkedOut }), { times: 1 });
    await retry.press("Enter");
    await checkUpdateCards(page, docs, rows.slice(0, 15));
    await expect(page.getByRole("button", { name: "Retry update 1" })).toHaveCount(0);
    checkJsonRequests(requests.slice(start), [detail(first)]);
  });
  console.log(
    "R19.1/R19.4: a different detail with identical index fields leaves one failed slot; one retry accepts the original CRLF body and restores 15 ordered links.",
  );
}

function holdDetailResponse(page: Page, target: string, attempt: number) {
  // Let the held HTTP response reach the caller even after the page aborts the request.
  const path = JSON.stringify(new URL(target).pathname);
  return page.addInitScript(`(() => {
    const fetch = window.fetch;
    let attempts = 0;
    window.fetch = (url, options) => {
      if (new URL(url, location.href).pathname !== ${path} || ++attempts !== ${attempt}) return fetch(url, options);
      const response = fetch(url, {...options, signal: null});
      window.heldDetailOptions = options;
      return new Promise(resolve => {
        window.releaseDetail = async () => {
          const result = await response;
          await result.clone().arrayBuffer();
          resolve(result);
          await new Promise(requestAnimationFrame);
          return result.status;
        };
      });
    };
  })();`);
}

async function checkDetailRaces(browser: Browser, base: string, docs: string, index: FilterIndex) {
  const rows = index.events;
  const first = rows[0];
  assert(first);
  const target = base + detail(first);
  await freshPage(browser, base, async (page, requests) => {
    await holdDetailResponse(page, target, 1);
    await page.route(target, (route) => route.fulfill({ status: 404 }));
    await page.goto(base + "?range=all");
    await page.waitForFunction("Boolean(window.releaseDetail)");
    await expect(page.locator(RESULTS)).toHaveText("Loading updates…");
    await expect(page.locator("#globe path.land").first()).toBeAttached();
    checkJsonRequests(requests, initialJsonRequests(rows));
    const start = requests.length;
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await checkUpdateCards(page, docs, rows.slice(15));
    assert(await page.evaluate("window.heldDetailOptions.signal.aborted"));
    assert.equal(await page.evaluate("window.releaseDetail()"), 404);
    await checkUpdateCards(page, docs, rows.slice(15));
    await expect(page.locator("#page-status")).toHaveText("Page 2 of 2");
    await expect(page.locator(RESULTS + " button")).toHaveCount(0);
    checkJsonRequests(requests.slice(start), rows.slice(15).map(detail));
  });
  console.log(
    "R19.3/R19.4: page 1's delayed 404 arrived after abort; page 2 kept 8 ordered cards and made exactly 8 detail requests.",
  );

  for (const responseStatus of [200, 404]) {
    await freshPage(browser, base, async (page, requests) => {
      await holdDetailResponse(page, target, 2);
      await page.route(target, (route) => route.fulfill({ status: 404 }), { times: responseStatus === 200 ? 1 : 2 });
      await page.goto(base + "?range=all");
      const retry = await checkFailedSlot(page, docs, rows, 0);
      let start = requests.length;
      await Promise.all([page.waitForRequest(target), retry.press("Enter")]);
      await page.waitForFunction("Boolean(window.releaseDetail)");
      assert.equal(await page.evaluate("window.heldDetailOptions.cache"), "reload");
      checkJsonRequests(requests.slice(start), [detail(first)]);
      start = requests.length;
      let matching: FilterRow[];
      let expected: string[];
      if (responseStatus === 200) {
        await page.getByRole("searchbox", { name: "Search" }).fill("zero-inflated counts");
        matching = searchMatches(docs, rows);
        expected = ["data/update-items/" + index.search_file, ...matching.map(detail)];
      } else {
        const other = rows.find((row) => row.topic !== first.topic);
        assert(other);
        await page.locator("#topic").selectOption(other.topic);
        matching = rows.filter((row) => row.topic === other.topic);
        expected = matching.map(detail);
      }
      assert(matching.length && !matching.includes(first));
      await checkUpdateCards(page, docs, matching);
      assert(await page.evaluate("window.heldDetailOptions.signal.aborted"));
      assert.equal(await page.evaluate("window.releaseDetail()"), responseStatus);
      await checkUpdateCards(page, docs, matching);
      await expect(page.locator(RESULTS + " button")).toHaveCount(0);
      checkJsonRequests(requests.slice(start), expected);
    });
  }
  console.log(
    "R19.3/R19.4: delayed retry 200 and 404 arrived after abort; the current named-search and topic results and exact requests stayed intact.",
  );
}

async function checkFailures(browser: Browser, base: string, docs: string, index: FilterIndex) {
  const rows = index.events;
  await freshPage(browser, base, async (page) => {
    await page.route(base + "data/update-index.json", (route) => route.fulfill({ json: { schema_version: 9 } }));
    await page.goto(base);
    await expect(page.locator(CAPTION)).toHaveText("The public snapshot could not be loaded.");
    await expect(page.locator("#snapshot-status")).toHaveText("Snapshot unavailable.");
    await expect(page.locator(RESULTS)).toHaveText("Reload the page to try again.");
  });

  await freshPage(browser, base, async (page) => {
    await page.route(base + "data/country-boundaries.json", (route) =>
      route.fulfill({ json: { type: "FeatureCollection", features: [] } }));
    await page.goto(base + "?range=all");
    await checkUpdateCards(page, docs, rows.slice(0, 15));
    await expect(page.locator("#map-error")).not.toHaveAttribute("hidden", "");
    await expect(page.getByRole("button", { name: "Zoom in" })).toHaveCount(0);
    assert.equal(await page.locator("#globe").evaluate((node) => (node as HTMLElement).hidden), true);
  });

  await freshPage(browser, base, async (page) => {
    await page.route(base + "data/update-items/" + index.search_file, (route) => route.fulfill({ body: "{" }));
    await page.goto(base + "?range=all");
    await checkUpdateCards(page, docs, rows.slice(0, 15));
    await page.getByRole("searchbox", { name: "Search" }).fill("zero-inflated counts");
    await expect(page.locator(RESULTS)).toHaveText(PAGE_ERROR);
  });

  await freshPage(browser, base, async (page) => {
    await page.route(base + "data/radar/2026-Q4.json", (route) => route.fulfill({ json: {} }));
    await page.goto(base + "radar/");
    await expect(page.locator(RESULTS)).toHaveText(PAGE_ERROR);
  });
  console.log("Existing startup, search, quarter, and geographic fallback paths exercised.");
}

async function checkStatus(browser: Browser, base: string, index: FilterIndex, legacy: boolean) {
  const { last_run, last_attempt, ...publicIndex } = index;
  if (last_run == null && last_attempt == null) {
    await freshPage(browser, base, async (page) => {
      await page.goto(base + "?range=all");
      const status = legacy ? "Initial editorial snapshot · automated collection pending." : UNAVAILABLE_STATUS;
      await expect(page.locator("#snapshot-status")).toHaveText(status);
    });
  }
  if (legacy) return;

  const timestamp = "2026-12-12T00:01:00+00:00";
  const success = { started_at: timestamp, checked: 25, succeeded: 25 };
  const failed = { ...success, started_at: "2026-12-12T00:02:00+00:00", succeeded: 0 };
  const partialRun = { ...failed, started_at: "2026-12-12T00:03:00+00:00", succeeded: 20 };
  const equivalentSuccess = { ...success, started_at: "2026-12-11T19:01:00-05:00" };
  const easternDate = "Dec 11, 2026";
  const attemptStatus = `Latest recorded collection attempt in this snapshot · ${easternDate}`;
  const failedStatus = `${attemptStatus} · 0 of 25 checks succeeded.`;
  const successStatus = `${attemptStatus} · 25 of 25 checks succeeded.`;
  const cases: [{ last_run?: Run | null; last_attempt?: Run | null }, string][] = [
    [{}, UNAVAILABLE_STATUS],
    [{ last_run: null, last_attempt: null }, UNAVAILABLE_STATUS],
    [{ last_run: success }, `Last recorded run with successful checks · ${easternDate} · 25 of 25 checks succeeded.`],
    [{ last_run: null, last_attempt: failed }, failedStatus],
    [
      { last_run: success, last_attempt: failed },
      `${failedStatus} Previous recorded run with successful checks · ${easternDate} · 25 of 25 checks succeeded.`,
    ],
    [{ last_run: partialRun, last_attempt: partialRun }, `${attemptStatus} · 20 of 25 checks succeeded.`],
    [{ last_run: success, last_attempt: success }, successStatus],
    [{ last_run: success, last_attempt: equivalentSuccess }, successStatus],
  ];
  for (const [metadata, status] of cases) {
    await freshPage(browser, base, async (page) => {
      await page.route(base + "data/update-index.json", (route) => route.fulfill({ json: { ...publicIndex, ...metadata } }));
      await page.goto(base + "?range=today");
      await expect(page.locator("#snapshot-status")).toHaveText(status);
    });
  }
  console.log(
    "R15.1–2 and R15.4 browser: original v1, omitted and null metadata, failed and partial attempts, equal instants and Eastern dates.",
  );
}

async function smoke(docs: string, channel: string | undefined, legacy: boolean) {
  const index = readJson<FilterIndex>(docs, "data/update-index.json");
  const server = await serveDocs(docs, PROJECT);
  try {
    const address = server.address();
    assert(address && typeof address !== "string");
    const base = `http://127.0.0.1:${address.port}${PROJECT}`;
    const browser = await chromium.launch(channel === undefined ? {} : { channel });
    try {
      console.log(`Chromium ${browser.version()} at ${PROJECT}`);
      await checkUrlCompatibility(browser, base, docs, index.events);
      await checkCalendar(browser, base, docs, index.events);
      await checkUpdates(browser, base, docs, index, legacy);
      if (!legacy) {
        await checkUpdatesJump(browser, base, docs, index.events);
        await checkExcel(browser, base, docs);
      }
      await checkStandalone(browser, base, docs);
      await checkProposals(browser, base);
      await checkDetailFailures(browser, base, docs, index, legacy);
      if (!legacy) {
        await checkDetailIdentity(browser, base, docs, index);
        await checkDetailRaces(browser, base, docs, index);
      }
      await checkFailures(browser, base, docs, index);
      await checkStatus(browser, base, index, legacy);
      const context = await browser.newContext();
      const unmounted = await context.request.get(base.replace(PROJECT, "/data/update-index.json"));
      assert.equal(unmounted.status(), 404);
    } finally {
      await browser.close();
    }
  } finally {
    await new Promise<void>((done, fail) => server.close((error) => error ? fail(error) : done()));
  }
  console.log("PASS: public browser smoke.");
}

const { values: { channel, docs: explicit, help } } = parseArgs({
  options: { channel: { type: "string" }, docs: { type: "string" }, help: { type: "boolean", short: "h" } },
});

if (help) {
  console.log("Exercise the public snapshot in Chromium at the GitHub Pages project path.");
  console.log("  --channel <name>  Use an installed Chromium channel such as chrome.");
  console.log("  --docs <path>     Use an existing static tree of the same fixture for legacy parity.");
} else if (explicit !== undefined) {
  const docs = resolve(explicit);
  const current = readFileSync(join(docs, "site.js"), "utf8").replaceAll("\r\n", "\n");
  const pinned = git("show", `${FIXTURE}:docs/site.js`).toString("utf8").replaceAll("\r\n", "\n");
  await smoke(docs, channel, current === pinned);
} else {
  const directory = mkdtempSync(join(tmpdir(), "monitor-smoke-"));
  try {
    archive(FIXTURE, directory, "docs/data", "docs/contributions");
    const docs = join(directory, "preview");
    const pinnedPaths = ["data", "contributions"];
    cpSync(join(import.meta.dirname, "..", "docs"), docs, {
      recursive: true, filter: (path) => !pinnedPaths.includes(basename(path)),
    });
    for (const path of pinnedPaths) renameSync(join(directory, "docs", path), join(docs, path));
    await smoke(docs, channel, false);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}
