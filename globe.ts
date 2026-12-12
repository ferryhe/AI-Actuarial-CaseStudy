import "./vendor/d3-array.v3.min.js";
import "./vendor/d3-geo.v3.min.js";

type Point = [number, number];
type Position = [number, number, ...number[]];
type Polygon = Position[][];
type Country = {
  type: "Feature";
  id: string;
  properties: {name: string};
  geometry: {type: "Polygon"; coordinates: Polygon} | {type: "MultiPolygon"; coordinates: Polygon[]};
};
type Grid = {type: "MultiLineString"; coordinates: Point[][]};
type Projection = {
  (point: Point): Point;
  translate(point: Point): Projection;
  scale(radius: number): Projection;
  rotate(angles: Point): Projection;
  clipAngle(angle: number): Projection;
  precision(precision: number): Projection;
};
type GeoPath = {
  (object: Country | Grid): string | null;
  digits(places: number): GeoPath;
};

// The vendored UMD scripts attach these methods to the global.
declare global {
  var d3: {
    geoArea(country: Country): number;
    geoCentroid(country: Country): Point;
    geoDistance(a: Point, b: Point): number;
    geoGraticule10(): Grid;
    geoOrthographic(): Projection;
    geoPath(projection: Projection): GeoPath;
  };
}

const {geoArea, geoCentroid, geoDistance, geoGraticule10, geoOrthographic, geoPath} = globalThis.d3;
const GRID = geoGraticule10();
const SVG = "http://www.w3.org/2000/svg";
const DEFAULT_VIEW = {lon: -32, lat: 22, zoom: 1};
const MIN_ZOOM = 0.8;
const MAX_ZOOM = 2.2;
const POINTS = new Map<string, Point>([
  ["US", [-100, 39]], ["CA", [-104, 56]], ["GB", [-2.8, 54.1]], ["FR", [2.2, 46.6]],
  ["BE", [4.6, 50.8]], ["DE", [10.4, 51.2]], ["CH", [8.2, 46.8]], ["ZA", [25, -29]], ["AU", [134, -25]],
  ["HK", [114.17, 22.32]], ["MO", [113.55, 22.19]],
]);
const REGIONS: Record<string, Point> = {
  "North America": [-102, 35], "Europe": [9, 46], "Asia-Pacific": [132, 4],
  "Africa": [19, 7], "South America": [-60, -14], "Asia": [92, 38], "Oceania": [145, -21],
};
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export function countryBin(count: number) {
  if (count >= 5) return 3;
  if (count >= 2) return 2;
  return count;
}

function svg<K extends keyof SVGElementTagNameMap>(tag: K, attributes: Record<string, string | number> = {}, label = "") {
  const node = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, String(value));
  if (label) node.textContent = label;
  return node;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isPosition(value: unknown): value is Position {
  return Array.isArray(value) && value.length >= 2 && value.every(Number.isFinite);
}

function isPolygon(value: unknown): value is Polygon {
  return Array.isArray(value) && value.every((ring: unknown) => Array.isArray(ring) && ring.every(isPosition));
}

function isCountry(value: unknown): value is Country {
  if (!isRecord(value) || value.type !== "Feature" || typeof value.id !== "string"
    || !isRecord(value.properties) || typeof value.properties.name !== "string" || !isRecord(value.geometry)) return false;
  const {type, coordinates} = value.geometry;
  return type === "Polygon" ? isPolygon(coordinates)
    : type === "MultiPolygon" && Array.isArray(coordinates) && coordinates.every(isPolygon);
}

function clockwise(feature: Country): Country {
  if (geoArea(feature) < 2 * Math.PI) return feature;
  const {geometry} = feature;
  const reverse = (polygon: Polygon) => polygon.map((ring) => ring.toReversed());
  return {...feature, geometry: geometry.type === "Polygon"
    ? {...geometry, coordinates: reverse(geometry.coordinates)}
    : {...geometry, coordinates: geometry.coordinates.map(reverse)}};
}

export async function loadCountries() {
  const response = await fetch("data/country-boundaries.json");
  if (!response.ok) throw new Error("Country boundaries could not be loaded.");
  const data: unknown = await response.json();
  if (!isRecord(data) || data.type !== "FeatureCollection" || !Array.isArray(data.features)
    || !data.features.length || !data.features.every(isCountry)) throw new Error("Invalid country boundaries.");
  return data.features.map(clockwise);
}

export function mountGlobe(earth: SVGSVGElement, countries: Country[], countryName: (id: string) => string, selectCountry: (id: string) => void) {
  const stage = earth.parentElement!;
  const tooltip = document.getElementById("map-tooltip")!;
  const zoomIn = document.querySelector<HTMLButtonElement>("#zoom-in")!;
  const zoomOut = document.querySelector<HTMLButtonElement>("#zoom-out")!;
  const reset = document.getElementById("reset-globe")!;
  const points = new Map(countries.map((feature) => [feature.id, geoCentroid(feature)]));
  for (const [id, point] of POINTS) points.set(id, point);
  const shapes = countries.map((feature) => [feature, svg("path", {
    class: "land land-0",
    "data-country": feature.id,
  })] as const);
  const definition = svg("defs");
  const ocean = svg("radialGradient", {id: "ocean", cx: "36%", cy: "30%", r: "73%"});
  ocean.append(svg("stop", {offset: "0%", "stop-color": "#305566"}), svg("stop", {offset: "100%", "stop-color": "#182f40"}));
  definition.append(ocean);

  const outer = svg("circle", {class: "globe-orbit outer-orbit", "pointer-events": "none"});
  const inner = svg("circle", {class: "globe-orbit", "pointer-events": "none"});
  const sphere = svg("circle", {class: "globe-ocean", fill: "url(#ocean)"});
  const grid = svg("path", {class: "globe-grid", "pointer-events": "none"});
  const land = svg("g");
  const tags = svg("g");
  land.append(...shapes.map(([, path]) => path));
  earth.append(definition, outer, inner, sphere, grid, land, tags);

  let view = {...DEFAULT_VIEW};
  let selected = "";
  let counts = new Map<string, number>();
  let ranked: string[] = [];
  let drag: {id: number; x: number; y: number; view: typeof view; country: string | undefined; moved: boolean} | undefined;
  let hovered: SVGElement | undefined;
  let frame: number | undefined;

  function draw() {
    frame = undefined;
    const {width, height} = stage.getBoundingClientRect();
    if (!width || !height) return;
    const radius = Math.max(30, Math.min(width - 32, height - 42) / 2) * view.zoom;
    const center: Point = [width / 2, height / 2];
    const projection = geoOrthographic()
      .translate(center).scale(radius).rotate([-view.lon, -view.lat]).clipAngle(90).precision(0.65);
    const path = geoPath(projection).digits(1);
    earth.setAttribute("viewBox", "0 0 " + width + " " + height);
    for (const [circle, offset] of [[outer, 17], [inner, 8], [sphere, 0]] as const) {
      circle.setAttribute("cx", String(center[0]));
      circle.setAttribute("cy", String(center[1]));
      circle.setAttribute("r", String(radius + offset));
    }
    grid.setAttribute("d", path(GRID) || "");
    for (const [feature, node] of shapes) {
      node.setAttribute("d", path(feature) || "");
    }
    const labelBoxes: {left: number; right: number; top: number; bottom: number}[] = [];
    const markers = [];
    const labels = [];
    const ordered = selected ? [selected, ...ranked.filter((id) => id !== selected)] : ranked;
    for (const id of ordered) {
      const location = points.get(id);
      if (!location || geoDistance([view.lon, view.lat], location) >= Math.PI / 2 - .035) continue;
      const [x, y] = projection(location);
      if (x < 9 || x > width - 9 || y < 9 || y > height - 9) continue;
      const active = id === selected;
      const marker = svg("g", {class: active ? "country-marker selected-marker" : "country-marker",
        "data-country": id, transform: "translate(" + x + " " + y + ")"});
      marker.append(svg("circle", {class: "marker-hit", r: active ? 11 : 8}),
        svg("circle", {class: "marker-dot", r: active ? 4.6 : 3.4}));
      markers.push(marker);
      const name = countryName(id);
      const count = String(counts.get(id) || 0);
      const labelWidth = Math.min(width - 22, 31 + name.length * 6.2 + count.length * 7);
      const left = clamp(x - labelWidth / 2, 8, width - labelWidth - 8);
      const top = y < 37 ? y + 12 : y - 32;
      if (active || labelBoxes.every((box) => left > box.right + 5 || left + labelWidth < box.left - 5
        || top > box.bottom + 5 || top + 23 < box.top - 5)) {
        if (!active && left + labelWidth > width - 52 && top < 145) continue;
        labelBoxes.push({left, right: left + labelWidth, top, bottom: top + 23});
        const tag = svg("g", {class: active ? "country-tag selected-tag" : "country-tag",
          "data-country": id, transform: "translate(" + left + " " + top + ")"});
        tag.append(svg("rect", {width: labelWidth, height: 24, rx: 6}),
          svg("text", {x: 8, y: 15.5}, name),
          svg("text", {x: labelWidth - 8, y: 15.5, "text-anchor": "end", class: "tag-count"}, count));
        labels.push(tag);
      }
    }
    tags.replaceChildren(...markers, ...labels);
  }

  function redraw() {
    if (frame === undefined) frame = requestAnimationFrame(draw);
  }

  function clearHover() {
    hovered?.classList.remove("hovered-land");
    hovered = undefined;
    tooltip.hidden = true;
  }

  function setView(next: typeof view) {
    view = next;
    clearHover();
    zoomIn.disabled = view.zoom >= MAX_ZOOM;
    zoomOut.disabled = view.zoom <= MIN_ZOOM;
    redraw();
  }

  function rotate(lon: number, lat: number) {
    setView({...view, lon, lat: clamp(lat, -84, 84)});
  }

  function zoom(step: number) {
    setView({...view, zoom: clamp(Math.round((view.zoom + step) * 100) / 100, MIN_ZOOM, MAX_ZOOM)});
  }

  earth.addEventListener("pointerdown", (event) => {
    if (!event.isPrimary || event.button !== 0) return;
    drag = {id: event.pointerId, x: event.clientX, y: event.clientY, view,
      country: event.target instanceof Element ? event.target.closest<SVGElement>("[data-country]")?.dataset.country : undefined,
      moved: false};
    earth.setPointerCapture(event.pointerId);
    clearHover();
  });

  earth.addEventListener("pointermove", (event) => {
    if (drag?.id === event.pointerId) {
      const dx = event.clientX - drag.x;
      const dy = event.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) < 5) return;
      drag.moved = true;
      earth.classList.add("is-dragging");
      const step = .45 / drag.view.zoom;
      rotate(drag.view.lon - dx * step, drag.view.lat + dy * step);
      return;
    }
    if (event.pointerType === "touch") return;
    const hit = event.target instanceof Element ? event.target.closest<SVGElement>("[data-country]") : null;
    const id = hit?.dataset.country;
    if (!hit || !id) { clearHover(); return; }
    if (hovered !== hit) {
      clearHover();
      hovered = hit;
      if (hit.classList.contains("land")) hit.classList.add("hovered-land");
    }
    const count = counts.get(id) || 0;
    tooltip.textContent = countryName(id) + " · " + count + (count === 1 ? " matching update" : " matching updates");
    tooltip.hidden = false;
    const box = stage.getBoundingClientRect();
    const x = event.clientX - box.left;
    const y = event.clientY - box.top;
    tooltip.style.left = clamp(x + 12, 8, Math.max(8, box.width - tooltip.offsetWidth - 8)) + "px";
    tooltip.style.top = clamp(y + 13, 8, box.height - tooltip.offsetHeight - 8) + "px";
  });

  function finish(event: PointerEvent) {
    if (drag?.id !== event.pointerId) return;
    const action = drag;
    drag = undefined;
    earth.classList.remove("is-dragging");
    if (event.type === "pointerup" && !action.moved && action.country) selectCountry(action.country);
  }

  earth.addEventListener("pointerup", finish);
  earth.addEventListener("pointercancel", finish);
  earth.addEventListener("lostpointercapture", finish);
  earth.addEventListener("pointerleave", clearHover);
  earth.addEventListener("keydown", (event) => {
    const turns: Record<string, Point> = {ArrowLeft: [-12, 0], ArrowRight: [12, 0], ArrowUp: [0, 12], ArrowDown: [0, -12]};
    const turn = Object.hasOwn(turns, event.key) ? turns[event.key] : undefined;
    if (turn) {
      const [lon, lat] = turn;
      rotate(view.lon + lon, view.lat + lat);
    } else if (event.key === "+" || event.key === "=") zoom(.2);
    else if (event.key === "-") zoom(-.2);
    else if (event.key === "Home") setView({...DEFAULT_VIEW});
    else return;
    event.preventDefault();
  });

  zoomIn.addEventListener("click", () => zoom(.2));
  zoomOut.addEventListener("click", () => zoom(-.2));
  reset.addEventListener("click", () => setView({...DEFAULT_VIEW}));
  new ResizeObserver(redraw).observe(stage);
  setView(view);

  return {
    setCoverage(nextCounts: Map<string, number>, selection: string) {
      const sameCounts = counts.size === nextCounts.size && [...nextCounts].every(([id, count]) => counts.get(id) === count);
      if (sameCounts && selected === selection) return;
      clearHover();
      counts = nextCounts;
      selected = selection;
      ranked = [...counts.keys()].sort((a, b) => counts.get(b)! - counts.get(a)! || countryName(a).localeCompare(countryName(b)));
      for (const [feature, node] of shapes) {
        const fill = "land land-" + countryBin(counts.get(feature.id) || 0);
        node.setAttribute("class", fill + (feature.id === selected ? " selected-land" : ""));
      }
      redraw();
    },
    focus(id: string, region: string) {
      const point = points.get(id) || REGIONS[region];
      if (point) rotate(...point);
      else setView({...DEFAULT_VIEW});
    },
  };
}
