import { once } from "node:events";
import { readFile, realpath, stat } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, sep } from "node:path";

const types: Record<string, string> = {
  ".html": "text/html", ".css": "text/css", ".js": "text/javascript",
  ".json": "application/json", ".md": "text/markdown",
};

export async function serveDocs(docs: string, prefix = "/", port = 0) {
  const root = await realpath(docs);
  const server = createServer(async (request, response) => {
    if (request.method !== "GET" && request.method !== "HEAD") {
      response.writeHead(405, { Allow: "GET, HEAD" }).end();
      return;
    }
    try {
      const url = new URL(request.url ?? "/", "http://localhost");
      if (!url.pathname.startsWith(prefix)) return response.writeHead(404).end();
      const name = decodeURIComponent(url.pathname.slice(prefix.length));
      const file = await realpath(join(root, name, url.pathname.endsWith("/") ? "index.html" : ""));
      if (!file.startsWith(root + sep)) return response.writeHead(404).end();
      const info = await stat(file);
      if (info.isDirectory()) {
        return response.writeHead(301, { Location: url.pathname + "/" + url.search }).end();
      }
      const modified = info.mtime.toUTCString();
      response.setHeader("Last-Modified", modified);
      if (request.headers["if-modified-since"] === modified) return response.writeHead(304).end();
      const body = request.method === "HEAD" ? undefined : await readFile(file);
      response.writeHead(200, {
        "Content-Type": (types[extname(file)] ?? "text/plain") + "; charset=utf-8",
        "Content-Length": info.size,
      }).end(body);
    } catch {
      response.writeHead(404).end();
    }
  });
  server.listen(port, "127.0.0.1");
  await once(server, "listening");
  return server;
}

if (import.meta.main) {
  const port = Number(process.argv[2] ?? 8765);
  const server = await serveDocs(join(import.meta.dirname, "..", "docs"), "/", port);
  const address = server.address();
  if (address && typeof address !== "string") console.log(`Preview at http://127.0.0.1:${address.port}/`);
}
