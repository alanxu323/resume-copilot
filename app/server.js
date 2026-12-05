const http = require("node:http");
const path = require("node:path");
const fs = require("node:fs/promises");
const { createWorkspace } = require("./workspace");
const { renderPaper } = require("./renderer/paper");
const { toDocx, printPdf } = require("./document/export");
const { suggest } = require("./agent");
const { buildLibrary } = require("./library");
const { compose } = require("./draft");

const assets = new Map([["/", ["index.html", "text/html; charset=utf-8"]], ["/styles.css", ["styles.css", "text/css"]],
  ["/renderer.js", ["renderer.js", "text/javascript"]]]);
async function readJson(req) {
  if (!req.headers["content-type"]?.startsWith("application/json")) throw new Error("Expected a JSON body.");
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 16 * 1024 * 1024) throw Object.assign(new Error("This import is too large. Upload files in smaller batches."), { status: 413 });
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function createServer(directory, recommend = suggest) {
  const workspace = createWorkspace(directory);
  return http.createServer(async (req, res) => {
    const send = (type, body, status = 200) => {
      res.writeHead(status, { "Content-Type": type, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'self'; object-src 'none'; base-uri 'none'" });
      res.end(body);
    };
    const json = (value, status) => send("application/json; charset=utf-8", JSON.stringify(value), status);
    try {
      const host = req.headers.host || "";
      if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host) || (req.headers.origin && req.headers.origin !== "http://" + host))
        return json({ error: "Only local workbench requests are accepted." }, 403);
      const url = new URL(req.url, "http://" + host);
      const route = url.pathname;
      if (req.method === "GET") {
        if (assets.has(route)) {
          const [name, type] = assets.get(route);
          return send(type, await fs.readFile(path.join(__dirname, "renderer", name)));
        }
        const state = await workspace.read();
        if (route === "/api/workspace") return json(state);
        if (route === "/source-preview") {
          const source = state.sources.find(s => s.id === url.searchParams.get("id") && s.style);
          if (!source) return json({ error: "DOCX style preview not found." }, 404);
          const isolated = [{ ...source, kind: "original" }];
          const facts = buildLibrary(isolated, "improve");
          const sample = compose(facts, facts.map(f => f.id), source.style, isolated);
          return send("text/html; charset=utf-8", renderPaper(sample));
        }
        if (["/preview", "/export/docx", "/export/pdf"].includes(route)) {
          if (!state.draft || (url.searchParams.has("v") && String(state.revision) !== url.searchParams.get("v")))
            return json({ error: "Generate the current draft first." }, 409);
          if (route === "/preview") return send("text/html; charset=utf-8", renderPaper(state.draft));
          const pdf = route === "/export/pdf";
          const buffer = pdf ? await printPdf(state.draft) : await toDocx(state.draft);
          res.setHeader("Content-Disposition", 'attachment; filename="resume.' + (pdf ? "pdf" : "docx") + '"');
          return send(pdf ? "application/pdf" : "application/vnd.openxmlformats-officedocument.wordprocessingml.document", buffer);
        }
      } else if (req.method === "POST" && route.startsWith("/api/")) {
        const data = await readJson(req);
        if (route === "/api/suggest") {
          const state = await workspace.read();
          if (data.revision !== state.revision) return json({ error: "The workspace has changed. Refresh and try again." }, 409);
          return json(await recommend(state.facts));
        }
        return json(await workspace.apply(route.slice(5), data));
      }
      json({ error: "Not found." }, 404);
    } catch (error) {
      json({ error: error.message || "Something went wrong." }, error.status || 400);
    }
  });
}

if (require.main === module) {
  const root = process.env.RESUME_DATA_DIR || path.join(__dirname, "..", ".resume-workspace");
  const server = createServer(root);
  server.listen(Number(process.env.PORT ?? 3000), "127.0.0.1", () => {
    console.log("Resume Copilot · http://127.0.0.1:" + server.address().port);
  });
}
module.exports = { createServer };
