const get = (id) => document.getElementById(id);
const standalone = document.body.dataset.page;
const PAGE_SIZE = standalone ? 12 : 15;
const pagePaths = {sources: "sources/", radar: "radar/"};
const dataFiles = {sources: "sources.json", radar: "radar/index.json"};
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
const formatDate = (value, options = {month: "short", day: "numeric", year: "numeric"}) =>
  new Intl.DateTimeFormat("en-US", {...options, timeZone: "UTC"}).format(calendar(value));
const shortDate = (value) => formatDate(value, {month: "short", day: "numeric"});
const regionNames = new Intl.DisplayNames("en", {type: "region", fallback: "none"});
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
  if (first === last) return formatDate(first);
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
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = calendar(value);
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

function dateBounds(period, today, legacyWeek) {
  if (period === "all") return null;
  if (isDate(period)) return [period, legacyWeek ? offset(period, 6) : period];
  const first = {
    today,
    "last-7-days": offset(today, -6),
    "last-month": monthsBefore(today, 1),
    "this-year": today.slice(0, 4) + "-01-01",
    "last-year": monthsBefore(today, 12),
  }[period];
  return [first, today];
}

function element(tag, className, content) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (content) node.textContent = content;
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

async function readJson(path, options) {
  const response = await fetch(new URL("data/" + path, import.meta.url), options);
  if (!response.ok) throw new Error("Unable to load the public snapshot.");
  return response.json();
}

async function start() {
  const data = await readJson(dataFiles[standalone] || "update-index.json", {cache: "no-cache"});
  if (data.schema_version !== 1) throw new Error("Unsupported public snapshot.");
  const sources = new Map(data.sources.map((source) => [source.id, source]));
  const regions = distinct(data.sources.map((source) => source.region)).sort();
  const trackedCountries = new Set(data.sources.map((source) => source.country).filter(Boolean));
  const names = new Map();
  const countryLabel = (id) => locationNames.get(id) || (/^[A-Z]{2}$/.test(id) && regionNames.of(id)) || names.get(id) || id;
  const sourceLocation = (source) => source.country ? countryLabel(source.country) : source.region;
  const run = data.last_run;
  const today = standalone ? "" : new Intl.DateTimeFormat("sv-SE", {timeZone: data.timezone}).format(new Date());
  const radar = standalone === "radar";
  const quarters = data.quarters || [];
  const download = get("radar-download");
  const inputs = {period: get("period"), topic: get("topic"), search: get("search"), country: get("country"), region: get("region")};
  const earth = get("globe");
  const ranking = get("top-countries");
  const unclassifiedButton = get("unclassified-filter");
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
    const validCountry = country === unclassifiedCountry || (/^(?:[A-Z]{2}|NE-\d+)$/.test(country)
      && (!names.size || names.has(country) || trackedCountries.has(country) || additionalLocations.includes(country)));
    return {
      period,
      legacyWeek: !standalone && params.get("view") === "weekly" && isDate(period),
      topic: data.topics.includes(params.get("topic")) ? params.get("topic") : "",
      country: validCountry ? country : "",
      region: (!validCountry || country === unclassifiedCountry) && regions.includes(params.get("region")) ? params.get("region") : "",
      search: (params.get("q") || "").slice(0, 200), page: 0,
    };
  }

  function writeFilters(url) {
    const fields = {topic: state.topic, country: state.country, region: state.region, q: state.search};
    for (const [key, value] of Object.entries(fields)) {
      if (value) url.searchParams.set(key, value);
    }
  }

  function saveLocation() {
    const url = new URL(location.href);
    url.search = "";
    if (state.legacyWeek && isDate(state.period)) url.searchParams.set("view", "weekly");
    if (state.period) url.searchParams.set(!standalone && dateRanges.has(state.period) ? "range" : "period", state.period);
    writeFilters(url);
    history.replaceState(null, "", url);
  }

  function matchesLocation(source) {
    const matchesCountry = state.country === unclassifiedCountry ? !source.country : !state.country || source.country === state.country;
    return matchesCountry && (!state.region || source.region === state.region);
  }

  function matchesContent(item, source, query, searchText) {
    if (state.topic && item.topic !== state.topic) return false;
    if (!query) return true;
    const description = searchText ? searchText[item.id] || "" : [item.title || source.name, item.summary].join(" ");
    const content = [description, source.name, item.topic, sourceLocation(source)].join(" ").toLowerCase();
    return content.includes(query);
  }

  function countryOptions() {
    const options = [option("", "All countries and regions"), option(unclassifiedCountry, countryLabel(unclassifiedCountry))];
    const selectedCountry = state.country !== unclassifiedCountry && state.country;
    const ids = distinct([...names.keys(), ...trackedCountries, ...additionalLocations, ...(selectedCountry ? [selectedCountry] : [])]);
    for (const group of [{label: "With tracked sources", mapped: true}, {label: "Other countries or regions", mapped: false}]) {
      const members = ids.filter((id) => trackedCountries.has(id) === group.mapped)
        .sort((a, b) => countryLabel(a).localeCompare(countryLabel(b)));
      if (!members.length) continue;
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
    for (const {source: id} of coverageUpdates) {
      const source = sources.get(id);
      if (source.country) displayed.set(source.country, (displayed.get(source.country) || 0) + 1);
      else unclassified += 1;
      if (sourceLinks.size < 5) sourceLinks.add(source);
    }
    const unclassifiedSelected = state.country === unclassifiedCountry;
    globe?.setCoverage(displayed, unclassifiedSelected ? "" : state.country);
    const count = coverageUpdates.length;
    get("coverage-caption").textContent = unclassified
      ? `${count - unclassified} of ${count} updates assigned to a country or region`
      : "Matching updates by country or region";

    const top = [...displayed].sort(([a, countA], [b, countB]) =>
      countB - countA || countryLabel(a).localeCompare(countryLabel(b))).slice(0, 4);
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
    get("unclassified-count").textContent = unclassified;
    unclassifiedButton.setAttribute("aria-pressed", String(unclassifiedSelected));
    ranking.parentElement.hidden = top.length === 0 && unclassifiedRow.hidden;
    for (const button of ranking.querySelectorAll("button")) {
      button.setAttribute("aria-pressed", String(button.dataset.country === state.country));
    }

    const area = state.country ? countryLabel(state.country) : state.region || "All locations";
    get("location-name").textContent = area;
    get("location-count").textContent = count;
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
    writeFilters(directory);
    get("browse-location").href = directory.href;
  }

  async function render() {
    const legacyDate = earth && isDate(state.period);
    const available = earth ? [...dateRanges.keys()] : quarters;
    if (legacyDate) available.push(state.period);
    const defaultPeriod = earth ? defaultRange : available[0] || "";
    if (!available.includes(state.period)) state.period = defaultPeriod;
    const bounds = earth ? dateBounds(state.period, today, state.legacyWeek) : null;
    if (inputs.period) {
      const optionsKey = available.join(",");
      if (inputs.period.dataset.options !== optionsKey) {
        const label = (period) => earth ? dateRanges.get(period) || dateSpan(...bounds) : period.replace("-", " ");
        inputs.period.replaceChildren(...available.map((period) => option(period, label(period))));
        inputs.period.dataset.options = optionsKey;
      }
      inputs.period.disabled = !available.length;
      inputs.period.value = state.period;
    }
    inputs.topic.value = state.topic;
    inputs.region.value = state.region;
    if (inputs.country.value !== state.country) countryOptions();
    if (inputs.search.value !== state.search) inputs.search.value = state.search;
    get("reset-filters").disabled = !(state.country || state.region || state.topic || state.search || state.period !== defaultPeriod);
    if (radar) {
      download.hidden = !state.period;
      if (state.period) {
        download.href = new URL("data/radar/" + state.period + ".md", import.meta.url);
        get("radar-download-label").textContent = "Download " + state.period.replace("-", " ") + " Markdown";
      }
    }
    const results = get("results");
    const query = state.search.trim().toLowerCase();
    pageRequest?.abort();
    const request = earth || radar ? new AbortController() : null;
    pageRequest = request;
    if (earth) results.replaceChildren(element("p", "empty", "Loading updates…"));

    try {
      let searchText;
      if (earth && query) {
        if (!searchIndex) get("pagination").hidden = true;
        const pending = searchIndex ??= readJson("update-items/" + data.search_file);
        try {
          searchText = await pending;
        } catch (error) {
          if (searchIndex === pending) searchIndex = undefined;
          throw error;
        }
        if (request.signal.aborted) return;
      } else {
        searchIndex = undefined;
      }

      let items = data.sources;
      if (earth) items = bounds ? data.events.filter((event) => event.observed_on >= bounds[0] && event.observed_on <= bounds[1]) : data.events;
      if (radar) {
        const period = state.period;
        if (period && radarQuarter?.period !== period) {
          radarQuarter = undefined;
          get("pagination").hidden = true;
          get("period-caption").textContent = "Loading " + period.replace("-", " ") + "…";
          results.replaceChildren(element("p", "empty", "Loading quarterly evidence…"));
          const events = await readJson("radar/" + period + ".json", {cache: "no-cache", signal: request.signal});
          if (request.signal.aborted) return;
          radarQuarter = {period, events};
        }
        items = radarQuarter?.events || [];
      }
      items = items.filter((item) => {
        const source = sources.get(item.source) || item;
        return matchesLocation(source) && matchesContent(item, source, query, searchText);
      });
      if (earth) {
        coverageUpdates = items;
        renderCoverage();
      }

      const pages = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
      state.page = Math.min(state.page, pages - 1);
      let current = items.slice(state.page * PAGE_SIZE, (state.page + 1) * PAGE_SIZE);
      get("pagination").hidden = pages <= 1;
      get("page-status").textContent = "Page " + (state.page + 1) + " of " + pages;
      get("previous-page").disabled = state.page === 0;
      get("next-page").disabled = state.page + 1 >= pages;

      const heading = earth
        ? (bounds ? dateSpan(...bounds) : "All dates")
        : standalone === "sources" ? "Public sources" : (state.period ? state.period.replace("-", " ") : "Archive");
      const noun = standalone === "sources" ? "source" : radar ? "evidence item" : "update";
      const area = state.country ? countryLabel(state.country) : state.region;
      get("period-caption").textContent = heading + " · " + items.length + " " + noun + (items.length === 1 ? "" : "s") + (area ? " · " + area : "");

      if (!current.length) {
        const message = state.country || state.region || state.topic || state.search ? "No matches for these filters." : "No entries found for this period.";
        results.replaceChildren(element("p", "empty", message));
        return;
      }

      if (earth) {
        current = await Promise.all(current.map((item) => readJson("update-items/" + item.id + ".json", {signal: request.signal})));
        if (request.signal.aborted) return;
      }
      results.replaceChildren(...current.map((item) => {
        if (standalone === "sources") {
          return row(item.name, item.url, item.summary, item.kind === "github" ? "GitHub" : "Website", item.topic, sourceLocation(item));
        }
        const source = sources.get(item.source);
        const published = item.published_on ? formatDate(item.published_on) : item.publication_label;
        const meta = [source.name, item.kind, published ? "Source date: " + published : ""].filter(Boolean).join(" · ");
        const shownOn = radar ? (item.published_on ? shortDate(item.published_on) : item.publication_label || "Observed " + shortDate(item.observed_on)) : formatDate(item.observed_on);
        return row(item.title, item.url, item.summary, shownOn, item.topic, meta);
      }));
    } catch (error) {
      if (request?.signal.aborted) return;
      console.error(error);
      results.replaceChildren(element("p", "empty", "This page could not be loaded. Reload the site to try again."));
    }
  }

  function update(changes) {
    state = {...state, ...changes, page: 0};
    render();
    saveLocation();
  }

  function selectCountry(country, focus) {
    const preserveRegion = country === unclassifiedCountry || (!country && state.country === unclassifiedCountry);
    update({country, region: preserveRegion ? state.region : ""});
    if (focus) globe?.focus(country, state.region);
  }

  state = readLocation();
  countryOptions();
  if (earth) {
    get("total-sources").textContent = data.sources.length;
    get("total-countries").textContent = trackedCountries.size;
    get("total-events").textContent = data.events.length;
    status.textContent = run
      ? new Intl.DateTimeFormat("en-US", {dateStyle: "medium", timeZone: data.timezone}).format(new Date(run.started_at))
        + " · " + run.succeeded + " of " + run.checked + " checks succeeded."
      : "Initial editorial snapshot · automated collection pending.";

  }

  for (const region of regions) inputs.region.append(option(region, region));
  for (const topic of data.topics) inputs.topic.append(option(topic, topic));
  inputs.country.addEventListener("change", () => selectCountry(inputs.country.value, true));
  unclassifiedButton?.addEventListener("click", () => {
    selectCountry(state.country === unclassifiedCountry ? "" : unclassifiedCountry, false);
  });
  inputs.region.addEventListener("change", () => {
    update({region: inputs.region.value, country: state.country === unclassifiedCountry ? unclassifiedCountry : ""});
    globe?.focus("", state.region);
  });
  inputs.period?.addEventListener("change", () => update({period: inputs.period.value, legacyWeek: false}));
  inputs.topic.addEventListener("change", () => update({topic: inputs.topic.value}));
  inputs.search.addEventListener("input", () => update({search: inputs.search.value}));
  get("reset-filters").addEventListener("click", () => {
    update({country: "", region: "", topic: "", search: "", period: "", legacyWeek: false});
    globe?.focus("", "");
  });
  function changePage(step) {
    state.page += step;
    render();
    if (earth) get("stream-title").focus();
  }
  get("previous-page").addEventListener("click", () => changePage(-1));
  get("next-page").addEventListener("click", () => changePage(1));
  addEventListener("popstate", () => { state = readLocation(); render(); globe?.focus(state.country, state.region); });
  render();

  if (!earth) return;
  try {
    const {loadCountries, mountGlobe} = await import("./globe.js?v=update-counts");
    const countries = (await loadCountries()).map((feature) => ({...feature, id: locationCode(feature.id)}));
    for (const feature of countries) names.set(feature.id, feature.properties.name);
    countryOptions();
    globe = mountGlobe(earth, countries, countryLabel, (id) => selectCountry(id, false));
    globe.focus(state.country, state.region);
    renderCoverage();
  } catch (error) {
    console.error(error);
    earth.hidden = true;
    get("reset-globe").parentElement.hidden = true;
    get("map-error").hidden = false;
  }
}

function redirectLegacyView() {
  const current = new URL(location.href);
  const view = current.searchParams.get("view");
  if (standalone || !Object.hasOwn(pagePaths, view)) return false;
  const next = new URL(pagePaths[view], import.meta.url);
  current.searchParams.delete("view");
  next.search = current.searchParams.toString();
  next.hash = current.hash;
  location.replace(next);
  return true;
}

if (!redirectLegacyView()) {
  start().catch((error) => {
    console.error(error);
    get("period-caption").textContent = "The public snapshot could not be loaded.";
    const status = get("snapshot-status");
    if (status) status.textContent = "Snapshot unavailable.";
    get("results").append(element("p", "empty", "Reload the page to try again."));
  });
}
