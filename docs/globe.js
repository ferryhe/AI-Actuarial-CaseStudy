const RAD = Math.PI / 180;
const locations = {
  "North America": [-96, 42],
  "South America": [-58, -15],
  "Europe": [13, 48],
  "Africa": [19, 5],
  "Asia": [99, 40],
  "Asia-Pacific": [134, -22],
  "Oceania": [145, -27],
};
const initialView = {longitude: -34, latitude: 21};

function clamp(value, minimum, maximum) {
  return Math.max(minimum, Math.min(maximum, value));
}

export async function setupGlobe(canvas, reset, counts, selectRegion) {
  const response = await fetch("data/land-points.json");
  if (!response.ok) throw new Error("Globe geometry is unavailable.");
  const land = await response.json();
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const view = {...initialView};
  let visible = [];
  let drag;
  let frame;

  function draw() {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height) return;
    const scale = devicePixelRatio || 1;
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    ctx.scale(scale, scale);
    const radius = Math.min(height * .464, width * .42);
    const cx = width / 2;
    const cy = height / 2;
    const latitude = view.latitude * RAD;
    const sin = Math.sin(latitude);
    const cos = Math.cos(latitude);
    const project = ([lon, lat]) => {
      const phi = lat * RAD;
      const delta = (lon - view.longitude) * RAD;
      const front = sin * Math.sin(phi) + cos * Math.cos(phi) * Math.cos(delta);
      return [cx + radius * Math.cos(phi) * Math.sin(delta),
        cy - radius * (cos * Math.sin(phi) - sin * Math.cos(phi) * Math.cos(delta)), front];
    };

    const fill = ctx.createRadialGradient(cx - 28, cy - 37, 5, cx, cy, radius);
    fill.addColorStop(0, "#246053");
    fill.addColorStop(1, "#153e37");
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, 2 * Math.PI);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = "#7aad9b";
    ctx.lineWidth = .65;
    ctx.stroke();

    ctx.strokeStyle = "#75ae993c";
    ctx.lineWidth = .6;
    function gridLine(points) {
      ctx.beginPath();
      let previous = false;
      for (const point of points) {
        const [x, y, front] = project(point);
        if (front >= 0) {
          if (previous) ctx.lineTo(x, y);
          else ctx.moveTo(x, y);
        }
        previous = front >= 0;
      }
      ctx.stroke();
    }
    for (let lat = -60; lat <= 60; lat += 30) {
      gridLine(Array.from({length: 181}, (_, i) => [i * 2 - 180, lat]));
    }
    for (let lon = -180; lon < 180; lon += 30) {
      gridLine(Array.from({length: 91}, (_, i) => [lon, i * 2 - 90]));
    }

    ctx.beginPath();
    for (const point of land) {
      const [x, y, front] = project(point);
      if (front < 0) continue;
      const dot = .64 + front * .23;
      ctx.moveTo(x + dot, y);
      ctx.arc(x, y, dot, 0, 2 * Math.PI);
    }
    ctx.fillStyle = "#abccae9c";
    ctx.fill();

    visible = [];
    for (const [region, coordinates] of Object.entries(locations)) {
      if (!counts.has(region)) continue;
      const [x, y, front] = project(coordinates);
      if (front < .04) continue;
      visible.push({region, x, y});
      ctx.beginPath();
      ctx.arc(x, y, 9, 0, 2 * Math.PI);
      ctx.fillStyle = "#d7efa53e";
      ctx.fill();
      ctx.beginPath();
      ctx.arc(x, y, 4.2, 0, 2 * Math.PI);
      ctx.fillStyle = "#ebf2ac";
      ctx.fill();
    }
  }

  function refresh() {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(draw);
  }

  new ResizeObserver(refresh).observe(canvas);
  canvas.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    drag = {x: event.clientX, y: event.clientY, ...view};
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener("pointermove", (event) => {
    if (!drag) return;
    view.longitude = drag.longitude - (event.clientX - drag.x) * .55;
    view.latitude = clamp(drag.latitude + (event.clientY - drag.y) * .45, -75, 75);
    refresh();
  });
  canvas.addEventListener("pointerup", (event) => {
    if (!drag) return;
    const distance = Math.hypot(event.clientX - drag.x, event.clientY - drag.y);
    if (distance < 5) {
      const box = canvas.getBoundingClientRect();
      const marker = visible.find(({x, y}) => Math.hypot(x - event.clientX + box.left, y - event.clientY + box.top) < 13);
      if (marker) selectRegion(marker.region);
    }
    drag = null;
  });
  canvas.addEventListener("pointercancel", () => { drag = null; });
  canvas.addEventListener("keydown", (event) => {
    const direction = {ArrowLeft: [-12, 0], ArrowRight: [12, 0], ArrowUp: [0, 9], ArrowDown: [0, -9]}[event.key];
    if (!direction) return;
    event.preventDefault();
    view.longitude += direction[0];
    view.latitude = clamp(view.latitude + direction[1], -75, 75);
    refresh();
  });
  reset.addEventListener("click", () => { Object.assign(view, initialView); refresh(); });
  refresh();
  return (region) => {
    if (locations[region]) [view.longitude, view.latitude] = locations[region];
    else Object.assign(view, initialView);
    refresh();
  };
}
