const get = (id) => document.getElementById(id);
const PAGE_SIZE = 12;
const titles = {daily: "Daily updates", weekly: "Weekly updates", sources: "Source directory", radar: "Quarterly Actuarial AI Radar"};
const standalone = document.body.dataset.page;
const pagePaths = {sources: "sources/", radar: "radar/"};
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

function offset(value, days) {
  const date = calendar(value);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

const monday = (value) => offset(value, -((calendar(value).getUTCDay() + 6) % 7));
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

function dateBounds(period, view, today) {
  if (period === "all") return null;
  if (isDate(period)) return [period, view === "weekly" ? offset(period, 6) : period];
  const first = {
    today,
    "last-7-days": offset(today, -6),
    "last-month": monthsBefore(today, 1),
    "this-year": today.slice(0, 4) + "-01-01",
    "last-year": monthsBefore(today, 12),
  }[period];
  return [first, today];
}

function countryCounts(sourceList) {
  const counts = new Map();
  for (const source of sourceList) {
    if (source.country) counts.set(source.country, (counts.get(source.country) || 0) + 1);
  }
  return counts;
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

async function start() {
  const response = await fetch(new URL("data/updates.json", import.meta.url), {cache: "no-cache"});
  if (!response.ok) throw new Error("Unable to load the public snapshot.");
  const data = await response.json();
  if (data.schema_version !== 1) throw new Error("Unsupported public snapshot.");
  const sources = new Map(data.sources.map((source) => [source.id, source]));
  const regions = distinct(data.sources.map((source) => source.region)).sort();
  const counts = countryCounts(data.sources);
  const names = new Map();
  const countryLabel = (id) => names.get(id) || (/^[A-Z]{2}$/.test(id) && regionNames.of(id)) || id;
  const sourceLocation = (source) => source.country ? countryLabel(source.country) : source.region;
  const run = data.last_run;
  const today = new Intl.DateTimeFormat("sv-SE", {timeZone: data.timezone}).format(new Date());
  const quarters = Object.keys(data.quarters).sort().reverse();
  const eventsByUrl = new Map(data.events.map((event) => [event.url, event]));
  const inputs = {period: get("period"), topic: get("topic"), search: get("search"), country: get("country"), region: get("region")};
  const earth = get("globe");
  const ranking = get("top-countries");
  const status = get("snapshot-status");
  let state;
  let globe;

  function readLocation() {
    const params = new URLSearchParams(location.search);
    const view = params.get("view");
    const country = params.get("country") || "";
    const validCountry = /^(?:[A-Z]{2}|NE-\d+)$/.test(country) && (!names.size || names.has(country) || counts.has(country));
    return {
      view: standalone || (view === "weekly" ? "weekly" : "daily"),
      period: (!standalone && params.get("range")) || params.get("period") || "",
      topic: data.topics.includes(params.get("topic")) ? params.get("topic") : "",
      country: validCountry ? country : "",
      region: !validCountry && regions.includes(params.get("region")) ? params.get("region") : "",
      search: (params.get("q") || "").slice(0, 200), page: 0,
    };
  }

  function writeFilters(url) {
    const fields = {topic: state.topic, country: state.country, region: state.region, q: state.search};
    for (const [key, value] of Object.entries(fields)) {
      if (value) url.searchParams.set(key, value);
    }
  }

  function saveLocation(push) {
    const url = new URL(location.href);
    url.search = "";
    if (!standalone) url.searchParams.set("view", state.view);
    if (state.period) url.searchParams.set(!standalone && dateRanges.has(state.period) ? "range" : "period", state.period);
    writeFilters(url);
    history[push ? "pushState" : "replaceState"](null, "", url);
  }

  function matchesLocation(source) {
    return (!state.country || source.country === state.country) && (!state.region || source.region === state.region);
  }

  function matchesContent(item, source) {
    const query = state.search.trim().toLowerCase();
    const content = [item.title || source.name, item.summary, source.name, item.topic, sourceLocation(source)].join(" ").toLowerCase();
    return (!state.topic || item.topic === state.topic) && (!query || content.includes(query));
  }

  function countryOptions() {
    const options = [option("", "All countries")];
    const ids = distinct([...names.keys(), ...counts.keys(), ...(state.country ? [state.country] : [])]);
    for (const group of [{label: "With tracked sources", mapped: true}, {label: "Other countries and territories", mapped: false}]) {
      const members = ids.filter((id) => counts.has(id) === group.mapped)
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

  function renderCoverage(matchingEvents) {
    const matchingSources = [...new Set(matchingEvents.map((event) => event.source))].map((id) => sources.get(id));
    const displayed = countryCounts(matchingSources);
    globe?.setCoverage(displayed, state.country);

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
    ranking.parentElement.hidden = top.length === 0;
    for (const button of ranking.querySelectorAll("button")) {
      button.setAttribute("aria-pressed", String(button.dataset.country === state.country));
    }

    const area = state.country ? countryLabel(state.country) : state.region || "All locations";
    const group = matchingSources.filter(matchesLocation);
    get("location-name").textContent = area;
    get("location-count").textContent = group.length;
    get("location-count-label").textContent = group.length === 1 ? "matching source" : "matching sources";
    get("location-empty").hidden = group.length > 0;
    get("location-sources").replaceChildren(...group.slice(0, 5).map((source) => {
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

  function render() {
    const view = state.view;
    const legacyDate = earth && isDate(state.period);
    const available = earth ? [...dateRanges.keys()] : view === "radar" ? quarters : [];
    if (legacyDate) available.push(state.period);
    const defaultPeriod = earth ? defaultRange : available[0] || "";
    if (!available.includes(state.period)) state.period = defaultPeriod;
    const bounds = earth ? dateBounds(state.period, view, today) : null;
    if (earth) get("stream-title").textContent = titles[view];
    if (inputs.period) {
      const optionsKey = view + (legacyDate ? state.period : "");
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
    for (const link of document.querySelectorAll("[data-view]")) {
      if (link.dataset.view === view) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    }
    let items = data.sources;
    if (earth) items = bounds ? data.events.filter((event) => event.observed_on >= bounds[0] && event.observed_on <= bounds[1]) : data.events;
    if (view === "radar") items = (data.quarters[state.period] || []).map((url) => eventsByUrl.get(url)).filter(Boolean);
    const matching = items.filter((item) => {
      const source = sources.get(item.source) || item;
      return (!state.region || source.region === state.region) && matchesContent(item, source);
    });
    if (earth) renderCoverage(matching);
    items = matching.filter((item) => matchesLocation(sources.get(item.source) || item));

    const pages = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
    state.page = Math.min(state.page, pages - 1);
    const current = items.slice(state.page * PAGE_SIZE, (state.page + 1) * PAGE_SIZE);
    const heading = earth
      ? (bounds ? dateSpan(...bounds) : "All dates")
      : view === "sources" ? "Public sources" : (state.period ? state.period.replace("-", " ") : "Archive");
    const noun = view === "sources" ? "source" : view === "radar" ? "evidence item" : "update";
    const area = state.country ? countryLabel(state.country) : state.region;
    get("period-caption").textContent = heading + " · " + items.length + " " + noun + (items.length === 1 ? "" : "s") + (area ? " · " + area : "");

    let groupWeek;
    const results = get("results");
    results.replaceChildren();
    for (const item of current) {
      if (view === "sources") {
        results.append(row(item.name, item.url, item.summary, item.kind === "github" ? "GitHub" : "Website", item.topic, sourceLocation(item)));
        continue;
      }
      if (view === "weekly") {
        const week = monday(item.observed_on);
        if (week !== groupWeek) {
          results.append(element("h3", "week-heading", dateSpan(week, offset(week, 6))));
          groupWeek = week;
        }
      }
      const source = sources.get(item.source);
      const published = item.published_on ? formatDate(item.published_on) : item.publication_label;
      const meta = [source.name, item.kind, published ? "Source date: " + published : ""].filter(Boolean).join(" · ");
      const shownOn = view === "radar" ? (item.published_on ? shortDate(item.published_on) : item.publication_label || "Observed " + shortDate(item.observed_on)) : formatDate(item.observed_on);
      results.append(row(item.title, item.url, item.summary, shownOn, item.topic, meta));
    }
    if (!items.length) {
      const message = state.country || state.region || state.topic || state.search ? "No matches for these filters." : "No entries found for this period.";
      get("results").append(element("p", "empty", message));
    }
    get("pagination").hidden = pages <= 1;
    get("page-status").textContent = "Page " + (state.page + 1) + " of " + pages;
    get("previous-page").disabled = state.page === 0;
    get("next-page").disabled = state.page + 1 >= pages;
  }

  function update(changes, push = false) {
    state = {...state, ...changes, page: 0};
    render();
    saveLocation(push);
  }

  function selectCountry(country, focus) {
    update({country, region: ""});
    if (focus) globe?.focus(country, "");
  }

  state = readLocation();
  countryOptions();
  if (earth) {
    get("total-sources").textContent = data.sources.length;
    get("total-countries").textContent = counts.size;
    get("total-events").textContent = data.events.length;
    status.textContent = run
      ? new Intl.DateTimeFormat("en-US", {dateStyle: "medium", timeZone: data.timezone}).format(new Date(run.started_at))
        + " · " + run.succeeded + " of " + run.checked + " checks succeeded."
      : "Initial editorial snapshot · automated collection pending.";

  }

  for (const region of regions) inputs.region.append(option(region, region));
  for (const topic of data.topics) inputs.topic.append(option(topic, topic));
  for (const link of document.querySelectorAll("[data-view]")) {
    link.addEventListener("click", (event) => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      update({view: link.dataset.view, period: dateRanges.has(state.period) ? state.period : ""}, true);
    });
  }
  inputs.country.addEventListener("change", () => selectCountry(inputs.country.value, true));
  inputs.region.addEventListener("change", () => {
    update({region: inputs.region.value, country: ""});
    globe?.focus("", state.region);
  });
  inputs.period?.addEventListener("change", () => update({period: inputs.period.value}));
  inputs.topic.addEventListener("change", () => update({topic: inputs.topic.value}));
  inputs.search.addEventListener("input", () => update({search: inputs.search.value}));
  get("reset-filters").addEventListener("click", () => {
    update({country: "", region: "", topic: "", search: "", period: ""});
    globe?.focus("", "");
  });
  get("previous-page").addEventListener("click", () => { state.page -= 1; render(); });
  get("next-page").addEventListener("click", () => { state.page += 1; render(); });
  addEventListener("popstate", () => { state = readLocation(); render(); globe?.focus(state.country, state.region); });
  render();

  if (!earth) return;
  try {
    const {loadCountries, mountGlobe} = await import("./globe.js?v=ranges");
    const countries = await loadCountries();
    for (const feature of countries) names.set(feature.id, countryLabel(feature.id) === feature.id ? feature.properties.name : countryLabel(feature.id));
    countryOptions();
    globe = mountGlobe(earth, countries, countryLabel, (id) => selectCountry(id, false));
    globe.focus(state.country, state.region);
    render();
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
    get("results").append(element("p", "empty", "Reload the page or open the public JSON feed."));
  });
}
