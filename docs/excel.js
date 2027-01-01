import { isExcelSnapshot, isFeed } from "./contracts/v1.js";
const get = (id) => document.getElementById(id);
const search = document.querySelector("#search");
const area = document.querySelector("#area");
const reset = document.querySelector("#reset");
const results = get("projects");
const dates = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const date = (value) => dates.format(new Date(value));
const github = (project) => "https://github.com/" + project.repository;
function link(label, url) {
    const a = document.createElement("a");
    a.href = url;
    a.textContent = label;
    return a;
}
function card(project) {
    const article = document.createElement("article");
    article.className = "panel";
    article.innerHTML = '<span class="event-topic"></span><h3></h3><p class="owner"></p><p class="summary"></p><div class="links"></div>';
    const url = github(project);
    article.querySelector(".event-topic").textContent = project.area;
    article.querySelector("h3").append(link(project.name + " ↗", url));
    article.querySelector(".owner").textContent = project.repository;
    article.querySelector(".summary").textContent = project.summary;
    article.querySelector(".links").append(link("Updates", "?view=updates&q=" + encodeURIComponent(project.repository)), link("Commits · " + date(project.committed), url + "/commits/"), link("Releases" + (project.release ? " · " + project.release.tag : ""), url + "/releases"));
    return article;
}
function activity(project) {
    const url = github(project);
    const rows = [{ project, time: project.committed, kind: "Commit",
            title: project.headline || project.commit.slice(0, 8), url: url + "/commit/" + project.commit }];
    if (project.release) {
        const { tag, published } = project.release;
        rows.push({ project, time: published, kind: "Release", title: tag, url: url + "/releases/tag/" + encodeURIComponent(tag) });
    }
    return rows;
}
function reviews(feed, projects) {
    const repos = new Map(projects.map(project => [project.repository.toLowerCase(), project]));
    const sources = new Map(feed.sources.map(source => [source.id, source.url]));
    function find(url) {
        const match = /^https?:\/\/(?:www\.)?github\.com\/([^/?#]+\/[^/?#]+)/i.exec(url);
        return match ? repos.get(match[1].toLowerCase()) : undefined;
    }
    return feed.events.flatMap(event => {
        const project = find(event.url) ?? find(sources.get(event.source) ?? "");
        return project ? [{ project, time: event.observed_on, kind: "Monitor review",
                title: event.title, url: event.url, summary: event.summary }] : [];
    });
}
function updateRow(item) {
    const article = document.createElement("article");
    article.className = "event";
    article.innerHTML = '<div class="event-aside"><div class="event-time"></div><span class="event-topic"></span></div><div><h3></h3><p></p></div>';
    article.querySelector(".event-time").textContent = date(item.time);
    article.querySelector(".event-topic").textContent = item.kind;
    article.querySelector("h3").append(link(item.project.name + " · " + item.title + " ↗", item.url));
    article.querySelector("p").textContent = item.summary || item.project.area + " · " + item.project.repository;
    return article;
}
async function start() {
    const response = await fetch("projects.json", { cache: "no-cache" });
    const data = await response.json();
    if (!response.ok || !isExcelSnapshot(data) || !data.projects.length)
        throw new Error("Invalid Excel snapshot");
    const projects = data.projects.sort((a, b) => Date.parse(b.committed) - Date.parse(a.committed));
    const areas = [...new Set(projects.map(project => project.area))].sort();
    for (const label of areas)
        area.add(new Option(label, label));
    get("total").textContent = String(projects.length);
    get("areas").textContent = String(areas.length);
    get("checked").textContent = date(data.checked);
    const params = new URLSearchParams(location.search);
    search.value = params.get("q") || "";
    area.value = params.get("area") || "";
    let updates = params.get("view") === "updates";
    const entries = projects.flatMap(activity);
    let requested = false;
    async function loadReviews() {
        requested = true;
        try {
            const response = await fetch("../data/updates.json", { cache: "no-cache" });
            const feed = await response.json();
            if (!response.ok || !isFeed(feed))
                throw new Error("Invalid feed");
            entries.push(...reviews(feed, projects));
        }
        catch {
            get("warning").textContent = "Monitor reviews could not be loaded. GitHub activity is still available.";
        }
        render();
    }
    function render() {
        if (updates && !requested)
            void loadReviews();
        const url = new URL(location.href);
        for (const [key, value] of Object.entries({ q: search.value, area: area.value, view: updates ? "updates" : "" })) {
            if (value)
                url.searchParams.set(key, value);
            else
                url.searchParams.delete(key);
        }
        history.replaceState(null, "", url);
        get("directory").setAttribute("aria-pressed", String(!updates));
        get("activity").setAttribute("aria-pressed", String(updates));
        get("note").hidden = get("warning").hidden = !updates;
        reset.disabled = !search.value && !area.value;
        const query = search.value.toLowerCase().trim();
        function matches(p, extra = "") {
            return (!area.value || p.area === area.value) &&
                [p.name, p.repository, p.area, p.summary, extra].join(" ").toLowerCase().includes(query);
        }
        const rows = updates
            ? entries.filter(e => matches(e.project, [e.kind, e.title, e.summary].join(" ")))
                .sort((a, b) => Date.parse(b.time) - Date.parse(a.time)).map(updateRow)
            : projects.filter(p => matches(p)).map(card);
        const noun = updates ? "update" : "project";
        get("count").textContent = rows.length + " " + noun + (rows.length === 1 ? "" : "s");
        results.className = updates || !rows.length ? "main-panel" : "cards";
        results.replaceChildren(...rows);
        if (!rows.length)
            results.innerHTML = '<p class="empty">No matches. Try another keyword or reset the filters.</p>';
    }
    search.oninput = area.onchange = render;
    reset.onclick = () => { search.value = area.value = ""; render(); };
    get("directory").onclick = () => { updates = false; render(); };
    get("activity").onclick = () => { updates = true; render(); };
    render();
}
start().catch(() => { get("warning").textContent = "The Excel project snapshot is unavailable. Reload to try again."; });
