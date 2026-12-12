import { isEvent, isFilterIndex, isQuarter, isRadarIndex, isSearchIndex, isSourceCatalog, } from "./contracts/v1.js";
// Shared controls are present on all three views. Map controls belong to Updates.
const get = (id) => document.getElementById(id);
const standalone = document.body.dataset.page;
const PAGE_SIZE = standalone ? 12 : 15;
const pagePaths = { sources: "sources/", radar: "radar/" };
const dateRanges = new Map([
    ["today", "Today"],
    ["last-7-days", "Last 7 days"],
    ["last-month", "Past month"],
    ["this-year", "This year"],
    ["last-year", "Past year"],
    ["all", "All dates"],
]);
const defaultRange = "last-7-days";
const calendar = (value) => new Date(value + "T12:00:00Z");
const formatDate = (value, options = { month: "short", day: "numeric", year: "numeric" }) => new Intl.DateTimeFormat("en-US", { ...options, timeZone: "UTC" }).format(calendar(value));
const shortDate = (value) => formatDate(value, { month: "short", day: "numeric" });
const regionNames = new Intl.DisplayNames("en", { type: "region", fallback: "none" });
const unclassifiedCountry = "unclassified";
const locationNames = new Map([
    [unclassifiedCountry, "Global / Unclassified"],
    ["HK", "Hong Kong SAR"],
    ["MO", "Macao SAR"],
    ["TW", "Taiwan"],
    ["FK", "Falkland Islands (Islas Malvinas)"],
    ["NE-1159320531", "Northern Cyprus"],
]);
const additionalLocations = ["HK", "MO", "TW"];
const locationCode = (id) => id === "NE-1159321335" ? "TW" : id;
function offset(value, days) {
    const date = calendar(value);
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
}
const distinct = (values) => [...new Set(values)];
function dateSpan(first, last) {
    if (first === last)
        return formatDate(first);
    const start = first.slice(0, 4) === last.slice(0, 4) ? shortDate(first) : formatDate(first);
    return start + " – " + formatDate(last);
}
function monthsBefore(value, months) {
    const date = calendar(value);
    const day = date.getUTCDate();
    date.setUTCDate(1);
    date.setUTCMonth(date.getUTCMonth() - months);
    const endOfMonth = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
    date.setUTCDate(Math.min(day, endOfMonth));
    return date.toISOString().slice(0, 10);
}
function isDate(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value))
        return false;
    const date = calendar(value);
    return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}
function dateBounds(period, today, legacyWeek) {
    if (period === "all")
        return null;
    if (isDate(period))
        return [period, legacyWeek ? offset(period, 6) : period];
    const ranges = {
        today,
        "last-7-days": offset(today, -6),
        "last-month": monthsBefore(today, 1),
        "this-year": today.slice(0, 4) + "-01-01",
        "last-year": monthsBefore(today, 12),
    };
    const first = ranges[period];
    return first === undefined ? null : [first, today];
}
function element(tag, className, content) {
    const node = document.createElement(tag);
    if (className)
        node.className = className;
    if (content)
        node.textContent = content;
    return node;
}
function option(value, label) {
    const node = element("option", "", label);
    node.value = value;
    return node;
}
function row(title, url, summary, dateLabel, topic, metadata) {
    const article = element("article", "event");
    const aside = element("div", "event-aside");
    aside.append(element("div", "event-time", dateLabel), element("span", "event-topic", topic));
    const body = element("div");
    const heading = element("h3");
    const link = element("a", "", title + " ↗");
    link.href = url;
    heading.append(link);
    body.append(heading, element("p", "", summary), element("p", "meta", metadata));
    article.append(aside, body);
    return article;
}
async function readJson(path, guard, options) {
    const response = await fetch(new URL("data/" + path, import.meta.url), options);
    if (!response.ok)
        throw new Error("Unable to load the public snapshot.");
    const data = await response.json();
    if (!guard(data))
        throw new Error("Invalid public snapshot: " + path);
    return data;
}
async function start() {
    const options = { cache: "no-cache" };
    const snapshot = standalone === "sources"
        ? { view: "sources", data: await readJson("sources.json", isSourceCatalog, options) }
        : standalone === "radar"
            ? { view: "radar", data: await readJson("radar/index.json", isRadarIndex, options) }
            : { view: "updates", data: await readJson("update-index.json", isFilterIndex, options) };
    const data = snapshot.data;
    const updates = snapshot.view === "updates" ? snapshot.data : undefined;
    const radar = snapshot.view === "radar" ? snapshot.data : undefined;
    const catalog = snapshot.view === "sources" ? snapshot.data : undefined;
    const sources = new Map(data.sources.map((source) => [source.id, source]));
    const regions = distinct(data.sources.map((source) => source.region)).sort();
    const trackedCountries = new Set(data.sources.flatMap((source) => source.country ? [source.country] : []));
    const names = new Map();
    const countryLabel = (id) => locationNames.get(id) || (/^[A-Z]{2}$/.test(id) && regionNames.of(id)) || names.get(id) || id;
    const sourceLocation = (source) => source.country ? countryLabel(source.country) : source.region;
    const today = updates ? new Intl.DateTimeFormat("sv-SE", { timeZone: updates.timezone }).format(new Date()) : "";
    const quarters = radar?.quarters || [];
    const download = document.querySelector("#radar-download");
    const inputs = {
        period: document.querySelector("#period"),
        topic: document.querySelector("#topic"),
        search: document.querySelector("#search"),
        country: document.querySelector("#country"),
        region: document.querySelector("#region"),
    };
    const earth = document.querySelector("#globe");
    const ranking = get("top-countries");
    const unclassifiedButton = document.getElementById("unclassified-filter");
    const status = get("snapshot-status");
    let state;
    let globe;
    let coverageUpdates = [];
    let pageRequest;
    let searchIndex;
    let radarQuarter;
    function readLocation() {
        const params = new URLSearchParams(location.search);
        const period = (!standalone && params.get("range")) || params.get("period") || "";
        const country = locationCode(params.get("country") || "");
        const topic = params.get("topic") || "";
        const region = params.get("region") || "";
        const validCountry = country === unclassifiedCountry || (/^(?:[A-Z]{2}|NE-\d+)$/.test(country)
            && (!names.size || names.has(country) || trackedCountries.has(country) || additionalLocations.includes(country)));
        return {
            period,
            legacyWeek: !standalone && params.get("view") === "weekly" && isDate(period),
            topic: data.topics.includes(topic) ? topic : "",
            country: validCountry ? country : "",
            region: (!validCountry || country === unclassifiedCountry) && regions.includes(region) ? region : "",
            search: (params.get("q") || "").slice(0, 200), page: 0,
        };
    }
    function writeFilters(url) {
        const fields = { topic: state.topic, country: state.country, region: state.region, q: state.search };
        for (const [key, value] of Object.entries(fields)) {
            if (value)
                url.searchParams.set(key, value);
        }
    }
    function saveLocation() {
        const url = new URL(location.href);
        url.search = "";
        if (state.legacyWeek && isDate(state.period))
            url.searchParams.set("view", "weekly");
        if (state.period)
            url.searchParams.set(!standalone && dateRanges.has(state.period) ? "range" : "period", state.period);
        writeFilters(url);
        history.replaceState(null, "", url);
    }
    function matchesLocation(source) {
        const matchesCountry = state.country === unclassifiedCountry ? !source?.country : !state.country || source?.country === state.country;
        return matchesCountry && (!state.region || source?.region === state.region);
    }
    function matchesContent(topic, source, query, description) {
        if (state.topic && topic !== state.topic)
            return false;
        if (!query)
            return true;
        const content = [description, source?.name, topic, source && sourceLocation(source)].join(" ").toLowerCase();
        return content.includes(query);
    }
    function countryOptions() {
        const options = [
            option("", "All countries and regions"), option(unclassifiedCountry, countryLabel(unclassifiedCountry)),
        ];
        const selectedCountry = state.country !== unclassifiedCountry && state.country;
        const ids = distinct([...names.keys(), ...trackedCountries, ...additionalLocations, ...(selectedCountry ? [selectedCountry] : [])]);
        for (const group of [{ label: "With tracked sources", mapped: true }, { label: "Other countries or regions", mapped: false }]) {
            const members = ids.filter((id) => trackedCountries.has(id) === group.mapped)
                .sort((a, b) => countryLabel(a).localeCompare(countryLabel(b)));
            if (!members.length)
                continue;
            const list = document.createElement("optgroup");
            list.label = group.label;
            list.append(...members.map((id) => option(id, countryLabel(id))));
            options.push(list);
        }
        inputs.country.replaceChildren(...options);
        inputs.country.value = state.country;
    }
    function renderCoverage() {
        const displayed = new Map();
        const sourceLinks = new Set();
        let unclassified = 0;
        for (const { source: id } of coverageUpdates) {
            const source = sources.get(id);
            if (source.country)
                displayed.set(source.country, (displayed.get(source.country) || 0) + 1);
            else
                unclassified += 1;
            if (sourceLinks.size < 5)
                sourceLinks.add(source);
        }
        const unclassifiedSelected = state.country === unclassifiedCountry;
        globe?.setCoverage(displayed, unclassifiedSelected ? "" : state.country);
        const count = coverageUpdates.length;
        get("coverage-caption").textContent = unclassified
            ? `${count - unclassified} of ${count} updates assigned to a country or region`
            : "Matching updates by country or region";
        const top = [...displayed].sort(([a, countA], [b, countB]) => countB - countA || countryLabel(a).localeCompare(countryLabel(b))).slice(0, 4);
        const key = JSON.stringify(top);
        if (ranking.dataset.top !== key) {
            ranking.replaceChildren(...top.map(([id, count]) => {
                const item = element("li");
                const button = element("button");
                button.type = "button";
                button.dataset.country = id;
                button.append(element("span", "", countryLabel(id)), element("span", "rank-count", String(count)));
                button.addEventListener("click", () => selectCountry(state.country === id ? "" : id, true));
                item.append(button);
                return item;
            }));
            ranking.dataset.top = key;
        }
        const unclassifiedRow = get("unclassified-updates");
        unclassifiedRow.hidden = unclassified === 0 && !unclassifiedSelected;
        get("unclassified-count").textContent = String(unclassified);
        unclassifiedButton.setAttribute("aria-pressed", String(unclassifiedSelected));
        ranking.parentElement.hidden = top.length === 0 && unclassifiedRow.hidden;
        for (const button of ranking.querySelectorAll("button")) {
            button.setAttribute("aria-pressed", String(button.dataset.country === state.country));
        }
        const area = state.country ? countryLabel(state.country) : state.region || "All locations";
        get("location-name").textContent = area;
        get("location-count").textContent = String(count);
        get("location-count-label").textContent = count === 1 ? "matching update" : "matching updates";
        get("location-empty").hidden = count > 0;
        get("location-sources").replaceChildren(...Array.from(sourceLinks, (source) => {
            const item = element("li");
            const link = element("a", "", source.name + " ↗");
            link.href = source.url;
            item.append(link, element("span", "", (source.kind === "github" ? "GitHub" : "Website") + " · " + source.topic));
            return item;
        }));
        const directory = new URL(pagePaths.sources, import.meta.url);
        if (state.country)
            directory.searchParams.set("country", state.country);
        if (state.region)
            directory.searchParams.set("region", state.region);
        document.querySelector("#browse-location").href = directory.href;
    }
    function eventCard(item) {
        const source = sources.get(item.source);
        const published = item.published_on ? formatDate(item.published_on) : item.publication_label;
        const meta = [source.name, item.kind, published ? "Source date: " + published : ""].filter(Boolean).join(" · ");
        const shownOn = radar ? (item.published_on ? shortDate(item.published_on) : item.publication_label || "Observed " + shortDate(item.observed_on)) : formatDate(item.observed_on);
        return row(item.title, item.url, item.summary, shownOn, item.topic, meta);
    }
    async function loadUpdateCard(item, options) {
        const response = await fetch(new URL("data/update-items/" + item.id + ".json", import.meta.url), options);
        if (!response.ok)
            throw new Error("Unable to load the update detail.");
        const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(await response.arrayBuffer());
        // The publisher hashes LF even when a Windows checkout serves CRLF.
        const canonical = text.replaceAll("\r\n", "\n");
        const detail = JSON.parse(canonical);
        if (!isEvent(detail) || detail.source !== item.source || detail.topic !== item.topic || detail.observed_on !== item.observed_on
            || !sources.has(detail.source))
            throw new Error("Update detail does not match its index row.");
        const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonical));
        const id = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
        if (id !== item.id)
            throw new Error("Update detail does not match its content ID.");
        return eventCard(detail);
    }
    function currentUpdateRequest(signal) {
        return signal === pageRequest?.signal && !signal.aborted;
    }
    function failedUpdateCard(item, position, signal) {
        const article = element("article", "event");
        const body = element("div");
        const retry = element("button", "text-button", "Retry");
        retry.type = "button";
        retry.setAttribute("aria-label", "Retry update " + position);
        body.append(element("h3", "", `Update ${position} could not be loaded.`), retry);
        article.append(element("div", "event-time", item.observed_on), body);
        retry.addEventListener("click", async () => {
            if (!currentUpdateRequest(signal) || retry.getAttribute("aria-disabled") === "true")
                return;
            retry.setAttribute("aria-disabled", "true");
            retry.textContent = "Retrying…";
            try {
                const card = await loadUpdateCard(item, { signal, cache: "reload" });
                if (!currentUpdateRequest(signal))
                    return;
                const hadFocus = document.activeElement === retry;
                article.replaceWith(card);
                if (hadFocus)
                    card.querySelector("a")?.focus();
            }
            catch {
                if (!currentUpdateRequest(signal))
                    return;
                retry.removeAttribute("aria-disabled");
                retry.textContent = "Retry";
            }
        });
        return article;
    }
    async function render() {
        const legacyDate = earth && isDate(state.period);
        const available = earth ? [...dateRanges.keys()] : quarters;
        if (legacyDate)
            available.push(state.period);
        const defaultPeriod = earth ? defaultRange : available[0] || "";
        if (!available.includes(state.period))
            state.period = defaultPeriod;
        const bounds = earth ? dateBounds(state.period, today, state.legacyWeek) : null;
        if (inputs.period) {
            const optionsKey = available.join(",");
            if (inputs.period.dataset.options !== optionsKey) {
                const label = (period) => earth
                    ? dateRanges.get(period) || (bounds ? dateSpan(...bounds) : period)
                    : period.replace("-", " ");
                inputs.period.replaceChildren(...available.map((period) => option(period, label(period))));
                inputs.period.dataset.options = optionsKey;
            }
            inputs.period.disabled = !available.length;
            inputs.period.value = state.period;
        }
        inputs.topic.value = state.topic;
        inputs.region.value = state.region;
        if (inputs.country.value !== state.country)
            countryOptions();
        if (inputs.search.value !== state.search)
            inputs.search.value = state.search;
        document.querySelector("#reset-filters").disabled = !(state.country || state.region || state.topic || state.search || state.period !== defaultPeriod);
        if (radar && download) {
            download.hidden = !state.period;
            if (state.period) {
                download.href = new URL("data/radar/" + state.period + ".md", import.meta.url).href;
                get("radar-download-label").textContent = "Download " + state.period.replace("-", " ") + " Markdown";
            }
        }
        const results = get("results");
        const query = state.search.trim().toLowerCase();
        pageRequest?.abort();
        pageRequest = earth || radar ? new AbortController() : null;
        const signal = pageRequest?.signal ?? null;
        if (earth)
            results.replaceChildren(element("p", "empty", "Loading updates…"));
        try {
            let searchText;
            if (earth && updates && query) {
                if (!searchIndex)
                    get("pagination").hidden = true;
                const pending = searchIndex ??= readJson("update-items/" + updates.search_file, isSearchIndex);
                try {
                    searchText = await pending;
                }
                catch (error) {
                    if (searchIndex === pending)
                        searchIndex = undefined;
                    throw error;
                }
                if (signal?.aborted)
                    return;
            }
            else {
                searchIndex = undefined;
            }
            if (radar) {
                const period = state.period;
                if (period && radarQuarter?.period !== period) {
                    radarQuarter = undefined;
                    get("pagination").hidden = true;
                    get("period-caption").textContent = "Loading " + period.replace("-", " ") + "…";
                    results.replaceChildren(element("p", "empty", "Loading quarterly evidence…"));
                    const events = await readJson("radar/" + period + ".json", isQuarter, { cache: "no-cache", signal });
                    if (signal?.aborted)
                        return;
                    radarQuarter = { period, events };
                }
            }
            const items = earth && updates ? {
                view: "updates",
                rows: updates.events.filter((item) => {
                    if (bounds && (item.observed_on < bounds[0] || item.observed_on > bounds[1]))
                        return false;
                    const source = sources.get(item.source);
                    return matchesLocation(source) && matchesContent(item.topic, source, query, searchText?.[item.id] || "");
                }),
            } : radar ? {
                view: "radar",
                rows: (radarQuarter?.events || []).filter((item) => {
                    const source = sources.get(item.source);
                    return matchesLocation(source) && matchesContent(item.topic, source, query, [item.title, item.summary].join(" "));
                }),
            } : {
                view: "sources",
                rows: (catalog?.sources || []).filter((item) => matchesLocation(item) && matchesContent(item.topic, item, query, [item.name, item.summary].join(" "))),
            };
            if (items.view === "updates") {
                coverageUpdates = items.rows;
                renderCoverage();
            }
            const count = items.rows.length;
            const pages = Math.max(1, Math.ceil(count / PAGE_SIZE));
            state.page = Math.min(state.page, pages - 1);
            const first = state.page * PAGE_SIZE;
            const end = first + PAGE_SIZE;
            get("pagination").hidden = pages <= 1;
            get("page-status").textContent = "Page " + (state.page + 1) + " of " + pages;
            document.querySelector("#previous-page").disabled = state.page === 0;
            document.querySelector("#next-page").disabled = state.page + 1 >= pages;
            const heading = earth
                ? (bounds ? dateSpan(...bounds) : "All dates")
                : standalone === "sources" ? "Public sources" : (state.period ? state.period.replace("-", " ") : "Archive");
            const noun = standalone === "sources" ? "source" : radar ? "evidence item" : "update";
            const area = state.country ? countryLabel(state.country) : state.region;
            get("period-caption").textContent = heading + " · " + count + " " + noun + (count === 1 ? "" : "s") + (area ? " · " + area : "");
            if (!count) {
                const message = state.country || state.region || state.topic || state.search ? "No matches for these filters." : "No entries found for this period.";
                results.replaceChildren(element("p", "empty", message));
                return;
            }
            if (items.view === "updates") {
                const rows = items.rows.slice(first, end);
                const cards = await Promise.allSettled(rows.map((item) => loadUpdateCard(item, { signal })));
                if (!currentUpdateRequest(signal))
                    return;
                results.replaceChildren(...rows.map((item, index) => {
                    const card = cards[index];
                    return card?.status === "fulfilled" ? card.value : failedUpdateCard(item, first + index + 1, signal);
                }));
            }
            else if (items.view === "radar") {
                results.replaceChildren(...items.rows.slice(first, end).map(eventCard));
            }
            else {
                results.replaceChildren(...items.rows.slice(first, end).map((item) => row(item.name, item.url, item.summary, item.kind === "github" ? "GitHub" : "Website", item.topic, sourceLocation(item))));
            }
        }
        catch (error) {
            if (signal?.aborted)
                return;
            console.error(error);
            results.replaceChildren(element("p", "empty", "This page could not be loaded. Reload the site to try again."));
        }
    }
    function update(changes) {
        state = { ...state, ...changes, page: 0 };
        render();
        saveLocation();
    }
    function selectCountry(country, focus) {
        const preserveRegion = country === unclassifiedCountry || (!country && state.country === unclassifiedCountry);
        update({ country, region: preserveRegion ? state.region : "" });
        if (focus)
            globe?.focus(country, state.region);
    }
    state = readLocation();
    countryOptions();
    if (earth && updates) {
        get("total-sources").textContent = String(updates.sources.length);
        get("total-countries").textContent = String(trackedCountries.size);
        get("total-events").textContent = String(updates.events.length);
        const { last_attempt: attempt, last_run: run } = updates;
        const date = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: updates.timezone });
        const describe = (entry) => `${date.format(new Date(entry.started_at))} · ${entry.succeeded} of ${entry.checked} checks succeeded.`;
        const attemptTime = attempt ? Date.parse(attempt.started_at) : -Infinity;
        const runTime = run ? Date.parse(run.started_at) : -Infinity;
        if (attempt && attemptTime >= runTime) {
            status.textContent = `Latest recorded collection attempt in this snapshot · ${describe(attempt)}`;
            if (attempt.succeeded === 0 && run && attemptTime > runTime) {
                status.append(element("br"), ` Previous recorded run with successful checks · ${describe(run)}`);
            }
        }
        else {
            status.textContent = run ? `Last recorded run with successful checks · ${describe(run)}`
                : "Collection status unavailable in this snapshot.";
        }
    }
    for (const region of regions)
        inputs.region.append(option(region, region));
    for (const topic of data.topics)
        inputs.topic.append(option(topic, topic));
    inputs.country.addEventListener("change", () => selectCountry(inputs.country.value, true));
    unclassifiedButton?.addEventListener("click", () => {
        selectCountry(state.country === unclassifiedCountry ? "" : unclassifiedCountry, false);
    });
    inputs.region.addEventListener("change", () => {
        update({ region: inputs.region.value, country: state.country === unclassifiedCountry ? unclassifiedCountry : "" });
        globe?.focus("", state.region);
    });
    const period = inputs.period;
    period?.addEventListener("change", () => update({ period: period.value, legacyWeek: false }));
    inputs.topic.addEventListener("change", () => update({ topic: inputs.topic.value }));
    inputs.search.addEventListener("input", () => update({ search: inputs.search.value }));
    get("reset-filters").addEventListener("click", () => {
        update({ country: "", region: "", topic: "", search: "", period: "", legacyWeek: false });
        globe?.focus("", "");
    });
    function changePage(step) {
        state.page += step;
        render();
        if (earth)
            get("stream-title").focus();
    }
    get("previous-page").addEventListener("click", () => changePage(-1));
    get("next-page").addEventListener("click", () => changePage(1));
    addEventListener("popstate", () => { state = readLocation(); render(); globe?.focus(state.country, state.region); });
    render();
    if (!earth)
        return;
    try {
        const { loadCountries, mountGlobe } = await import("./globe.js");
        const countries = (await loadCountries()).map((feature) => ({ ...feature, id: locationCode(feature.id) }));
        for (const feature of countries)
            names.set(feature.id, feature.properties.name);
        countryOptions();
        globe = mountGlobe(earth, countries, countryLabel, (id) => selectCountry(id, false));
        globe.focus(state.country, state.region);
        renderCoverage();
    }
    catch (error) {
        console.error(error);
        // Preserve the original SVG fallback's hidden property.
        Object.assign(earth, { hidden: true });
        get("reset-globe").parentElement.hidden = true;
        get("map-error").hidden = false;
    }
}
function redirectLegacyView() {
    const current = new URL(location.href);
    const view = current.searchParams.get("view");
    if (standalone || (view !== "sources" && view !== "radar"))
        return false;
    const next = new URL(pagePaths[view], import.meta.url);
    current.searchParams.delete("view");
    next.search = current.searchParams.toString();
    next.hash = current.hash;
    location.replace(next);
    return true;
}
if (!redirectLegacyView()) {
    if (!standalone) {
        for (const link of document.querySelectorAll('a.skip[href="#updates"], .intro .updates-shortcut')) {
            link.addEventListener("click", (event) => {
                if (event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey)
                    return;
                event.preventDefault();
                get("stream-title").focus({ preventScroll: true });
                get("updates").scrollIntoView();
            });
        }
    }
    start().catch((error) => {
        console.error(error);
        get("period-caption").textContent = "The public snapshot could not be loaded.";
        const status = get("snapshot-status");
        if (status)
            status.textContent = "Snapshot unavailable.";
        get("results").append(element("p", "empty", "Reload the page to try again."));
    });
}
