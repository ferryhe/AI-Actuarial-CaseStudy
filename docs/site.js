import { setupGlobe } from "./globe.js";

const get = (id) => document.getElementById(id);
const PAGE_SIZE = 12;
const titles = {daily: "Daily updates", weekly: "Weekly updates", sources: "Source directory", radar: "Quarterly Actuarial AI Radar"};
const calendar = (value) => new Date(value + "T12:00:00Z");
const formatDate = (value, options = {month: "short", day: "numeric", year: "numeric"}) =>
  new Intl.DateTimeFormat("en-US", {...options, timeZone: "UTC"}).format(calendar(value));
const shortDate = (value) => formatDate(value, {month: "short", day: "numeric"});

function offset(value, days) {
  const date = calendar(value);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

const monday = (value) => offset(value, -((calendar(value).getUTCDay() + 6) % 7));
const rangeLabel = (value) => shortDate(value) + " – " + formatDate(offset(value, 6));
const distinct = (values) => [...new Set(values)];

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
  const response = await fetch("data/updates.json");
  if (!response.ok) throw new Error("Unable to load the public snapshot.");
  const data = await response.json();
  if (data.schema_version !== 1) throw new Error("Unsupported public snapshot.");
  const sources = new Map(data.sources.map((source) => [source.id, source]));
  const counts = new Map();
  for (const source of data.sources) counts.set(source.region, (counts.get(source.region) || 0) + 1);
  const dates = distinct(data.events.map((event) => event.observed_on));
  const run = data.last_run;
  if (run) dates.push(new Intl.DateTimeFormat("sv-SE", {timeZone: data.timezone}).format(new Date(run.started_at)));
  const days = distinct(dates).sort().reverse();
  const weeks = distinct(days.map(monday));
  const quarters = Object.keys(data.quarters).sort().reverse();
  const eventsByUrl = new Map(data.events.map((event) => [event.url, event]));
  const inputs = {period: get("period"), topic: get("topic"), search: get("search")};
  let state;
  let focusGlobe;

  function readLocation() {
    const params = new URLSearchParams(location.search);
    const view = params.get("view");
    return {
      view: Object.hasOwn(titles, view) ? view : "daily",
      period: params.get("period") || "",
      topic: data.topics.includes(params.get("topic")) ? params.get("topic") : "",
      region: counts.has(params.get("region")) ? params.get("region") : "",
      search: (params.get("q") || "").slice(0, 200), page: 0,
    };
  }

  function saveLocation(push) {
    const url = new URL(location.href);
    url.search = "";
    for (const [key, value] of Object.entries({view: state.view, period: state.period, topic: state.topic, region: state.region, q: state.search})) {
      if (value) url.searchParams.set(key, value);
    }
    history[push ? "pushState" : "replaceState"](null, "", url);
  }

  function visible(item, source) {
    const query = state.search.trim().toLowerCase();
    const content = [item.title || source.name, item.summary, source.name, item.topic].join(" ").toLowerCase();
    return (!state.region || state.region === source.region) && (!state.topic || item.topic === state.topic)
      && (!query || content.includes(query));
  }

  function render() {
    const view = state.view;
    const available = {daily: days, weekly: weeks, radar: quarters, sources: []}[view];
    if (!available.includes(state.period)) state.period = available[0] || "";
    const label = {daily: formatDate, weekly: rangeLabel, radar: (value) => value.replace("-", " "), sources: () => ""}[view];
    get("stream-title").textContent = titles[view];
    get("period-label").textContent = {daily: "Day", weekly: "Week", radar: "Quarter", sources: ""}[view];
    inputs.period.parentElement.hidden = view === "sources";
    inputs.period.replaceChildren(...available.map((period) => option(period, label(period))));
    inputs.period.disabled = !available.length;
    inputs.period.value = state.period;
    inputs.topic.value = state.topic;
    if (inputs.search.value !== state.search) inputs.search.value = state.search;
    for (const link of document.querySelectorAll("[data-view]")) {
      const active = link.dataset.view === view || (link.closest(".topbar") && link.dataset.view === "daily" && view === "weekly");
      if (active) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    }
    for (const button of get("region-controls").children) {
      button.setAttribute("aria-pressed", String(button.dataset.region === state.region));
    }

    let items = [];
    if (view === "sources") items = data.sources;
    if (view === "daily") items = data.events.filter((event) => event.observed_on === state.period);
    if (view === "weekly") items = data.events.filter((event) => monday(event.observed_on) === state.period);
    if (view === "radar") items = (data.quarters[state.period] || []).map((url) => eventsByUrl.get(url));
    items = items.filter((item) => visible(item, sources.get(item.source) || item));

    const pages = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
    state.page = Math.min(state.page, pages - 1);
    const current = items.slice(state.page * PAGE_SIZE, (state.page + 1) * PAGE_SIZE);
    const heading = view === "sources" ? "Public sources" : state.period ? label(state.period) : "Archive";
    const noun = view === "sources" ? "source" : view === "radar" ? "evidence item" : "update";
    const suffix = state.region ? " · " + state.region : "";
    get("period-caption").textContent = heading + " · " + items.length + " " + noun + (items.length === 1 ? "" : "s") + suffix;

    get("results").replaceChildren(...current.map((item) => {
      if (view === "sources") {
        return row(item.name, item.url, item.summary, item.kind === "github" ? "GitHub" : "Website", item.topic, item.region);
      }
      const source = sources.get(item.source);
      const published = item.published_on ? formatDate(item.published_on) : item.publication_label;
      const meta = [source.name, item.kind, published ? "Source date: " + published : ""].filter(Boolean).join(" · ");
      const shownOn = view === "radar" ? (item.published_on ? shortDate(item.published_on) : item.publication_label || "Observed " + shortDate(item.observed_on)) : shortDate(item.observed_on);
      return row(item.title, item.url, item.summary, shownOn, item.topic, meta);
    }));
    if (!items.length) {
      const message = state.region || state.topic || state.search ? "No matches for these filters." : "No entries found for this period.";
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

  state = readLocation();
  get("total-sources").textContent = data.sources.length;
  get("total-regions").textContent = [...counts.keys()].filter((name) => name !== "Global").length;
  get("total-events").textContent = data.events.length;
  get("snapshot-status").textContent = run
    ? new Intl.DateTimeFormat("en-US", {dateStyle: "medium", timeZone: data.timezone}).format(new Date(run.started_at))
      + " · " + run.succeeded + " of " + run.checked + " checks succeeded."
    : "Initial editorial snapshot · automated collection pending.";

  for (const [name, count] of [["", null], ...[...counts.entries()].sort()]) {
    const button = element("button", "", name ? name + " " + count : "All regions");
    button.type = "button";
    button.dataset.region = name;
    button.addEventListener("click", () => {
      update({region: state.region === name ? "" : name});
      focusGlobe?.(state.region);
    });
    get("region-controls").append(button);
  }

  for (const topic of data.topics) inputs.topic.append(option(topic, topic));
  get("toolbar").hidden = false;
  for (const link of document.querySelectorAll("[data-view]")) {
    link.addEventListener("click", (event) => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      update({view: link.dataset.view, period: ""}, true);
      if (link.closest(".topbar")) get("updates").scrollIntoView();
    });
  }
  inputs.period.addEventListener("change", () => update({period: inputs.period.value}));
  inputs.topic.addEventListener("change", () => update({topic: inputs.topic.value}));
  inputs.search.addEventListener("input", () => update({search: inputs.search.value}));
  get("previous-page").addEventListener("click", () => { state.page -= 1; render(); });
  get("next-page").addEventListener("click", () => { state.page += 1; render(); });
  addEventListener("popstate", () => { state = readLocation(); render(); });
  render();

  setupGlobe(get("globe"), get("reset-globe"), counts, (region) => update({region})).then((focus) => {
    focusGlobe = focus;
    focusGlobe?.(state.region);
  }).catch((error) => {
    console.error(error);
    get("globe").hidden = true;
    get("reset-globe").hidden = true;
  });
}

start().catch((error) => {
  console.error(error);
  get("period-caption").textContent = "The public snapshot could not be loaded.";
  get("snapshot-status").textContent = "Snapshot unavailable.";
  get("results").append(element("p", "empty", "Reload the page or open the public JSON feed."));
});
