"use strict";
const $ = selector => document.querySelector(selector);
const escapeText = value => String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const groups = { identity: "Contact", summary: "Summary", experience: "Experience", projects: "Projects", education: "Education", skills: "Skills", leadership: "Leadership" };
const kinds = { note: "Material", original: "Original resume", template: "Style template" };
const views = {
  sources: { no: "01", title: "Materials", lede: "Import project notes, work logs or an existing resume. Every line of the final resume traces back to these files." },
  library: { no: "02", title: "Evidence", lede: "Tick what belongs in the resume. Click a citation to check the original line." },
  graph: { no: "03", title: "Map", lede: "Which file feeds which resume section. Drag nodes to rearrange, click to drill in." },
  draft: { no: "04", title: "Resume", lede: "Check the layout and every source, then export DOCX or PDF." }
};
let state, view = "sources", query = "", filter = "", busy = false, recommendations = [];
let graphFocus = null;
let graphPage = 0;
const graphPos = new Map();
const pad = n => String(n).padStart(2, "0");
const plural = (n, word) => n + " " + word + (n === 1 ? "" : "s");
const button = (action, label, primary = false, disabled = false) =>
  '<button data-action="' + action + '" class="' + (primary ? "primary" : "ghost") + '"' + (disabled ? " disabled" : "") + ">" + label + "</button>";
function notice(message = "", error = false) {
  $("#notice").textContent = message;
  $("#notice").classList.toggle("error", error);
}
async function request(url, options) {
  const res = await fetch(url, options);
  const data = await res.json();
  if (!res.ok) {
    if (res.status === 409) { state = await request("/api/workspace"); render(); }
    throw new Error(data.error || "Request failed.");
  }
  return data;
}
async function post(action, data = {}) {
  return request("/api/" + action, { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...data, revision: state.revision }) });
}
async function run(task, status) {
  if (busy) return;
  busy = true;
  document.body.setAttribute("aria-busy", "true");
  $("#panel").inert = true;
  $("nav").inert = true;
  $("#mode").disabled = true;
  notice(status || "Saving…");
  try { await task(); }
  catch (error) { notice(error.message, true); }
  finally { busy = false; document.body.removeAttribute("aria-busy"); $("#panel").inert = false; $("nav").inert = false; $("#mode").disabled = false; }
}
function upload(kind, large = false) {
  const formats = kind === "note" ? ".txt,.md,.docx,.csv,.tsv,.log,.json" : ".docx";
  const name = { note: "Choose materials", template: "Change template", original: "Choose original resume" }[kind];
  return '<label class="' + (large ? "drop" : "upload") + '">' +
    (large ? '<span class="drop-mark" aria-hidden="true">+</span><span class="drop-text"><strong>Drop files here or browse</strong><small>TXT · Markdown · CSV · JSON · DOCX — up to 4 MiB each</small></span>' : name) +
    '<input type="file" aria-label="' + name + '" data-upload="' + kind + '" accept="' + formats + '"' + (kind === "note" ? " multiple" : "") + "></label>";
}
function sourceRow(source, i) {
  const docx = source.name.toLowerCase().endsWith(".docx");
  return '<li class="file">' + (i === undefined ? "" : '<span class="idx">' + pad(i + 1) + '</span>') +
    '<div class="file-main"><button class="link filename" data-source="' + source.id + '">' + escapeText(source.name) + '</button><small>' + kinds[source.kind] + ' · ' + plural(source.rows.length, docx ? "paragraph" : "line") + '</small></div>' +
    '<button class="ghost small" data-remove="' + source.id + '" aria-label="Remove ' + escapeText(source.name) + '">Remove</button></li>';
}
function sourcesView() {
  const notes = state.sources.filter(s => s.kind === "note");
  const original = state.sources.find(s => s.kind === "original");
  const template = state.sources.find(s => s.kind === "template");
  const canIndex = state.mode === "improve" ? !!original : !!notes.length;
  const originalSlot = state.mode === "improve" ? '<section class="block"><div class="block-head"><h2>Original resume</h2><small>The Word resume to improve, cited by paragraph</small></div>' +
    (original ? '<ul class="files">' + sourceRow(original) + '</ul>' : '<div class="slot">' + upload("original") + '<small>DOCX only</small></div>') + '</section>' : "";
  const reference = template || (state.mode === "improve" && original);
  const previewUrl = state.draft ? "/preview?v=" + state.revision : reference ? "/source-preview?id=" + reference.id : "";
  const caption = state.draft ? "Current draft" : reference ? reference.name : "Built-in ATS · sample";
  const sheet = previewUrl ? '<iframe class="mini-frame" tabindex="-1" title="Document thumbnail" src="' + escapeText(previewUrl) + '"></iframe>' :
    '<article class="sample-sheet" aria-label="Fictional sample resume"><header><b>JORDAN LEE</b><p>Product Designer  |  jordan@example.invalid</p></header>' +
    '<h4>Experience</h4><strong>Product Designer</strong><em>City Services Design Studio</em><p>Led user research and interaction design for public online services, turning interview findings into testable designs.</p>' +
    '<h4>Projects</h4><strong>Archive Search Tool</strong><p>Indexed project archives and designed the search interface so the team could trace past design decisions.</p>' +
    '<h4>Education</h4><strong>B.A. Design</strong><p>Interaction design and information architecture</p><h4>Skills</h4><p>User research  ·  Prototyping  ·  Usability testing</p></article>';
  const next = state.facts.length ? button("library", "Review evidence →", true) : button("index", "Extract evidence →", true, !canIndex);
  return '<div class="split"><section class="col-main">' + originalSlot +
    '<section class="block"><div class="block-head"><h2>Materials</h2><small class="tally">' + plural(notes.length, "file") + '</small></div>' + upload("note", true) +
    (notes.length ? '<ul class="files">' + notes.map(sourceRow).join("") + '</ul>' : '<p class="quiet-note">Nothing imported yet. Imported files appear here, where you can read or remove them.</p>') + '</section>' +
    '<div class="next"><small>' + (canIndex ? "Ready to extract." : state.mode === "improve" ? "Import the original resume first." : "Import at least one file.") + '</small>' + next + '</div></section>' +
    '<aside class="stage" aria-label="Document preview"><div class="stage-head"><span class="kicker">Preview</span><span class="caption">' + escapeText(caption) + '</span></div>' +
    '<div class="mini-mat"><div class="mini-page">' + sheet + '</div></div>' +
    '<div class="stage-foot"><div><span class="kicker">Export style</span><p>' + escapeText(template?.name || (reference ? "Same as original resume" : "Built-in ATS · single column")) + '</p></div>' +
    (template ? '<button class="ghost small" data-remove="' + template.id + '" aria-label="Remove style template ' + escapeText(template.name) + '">Reset</button>' : "") + upload("template") + '</div>' +
    (state.draft ? '<div class="stage-cta">' + button("draft", "Open full draft →") + '</div>' : "") + '</aside></div>';
}
function citation(f) {
  const source = state.sources.find(s => s.id === f.sourceId);
  const docx = source.name.toLowerCase().endsWith(".docx");
  return '<button class="cite" data-cite="' + f.id + '"><span class="cite-name">' + escapeText(source.name) + '</span><span class="cite-loc">' + (docx ? "¶ " : "L") + f.line + (f.end === f.line ? "" : "–" + f.end) +
    '</span><span class="visually-hidden">, ' + (docx ? "paragraph " : "line ") + f.line + ', view source</span></button>';
}
function listFacts() {
  const selected = new Set(state.selected);
  const matches = state.facts.filter(f => (!filter || f.section === filter) && f.text.toLowerCase().includes(query.toLowerCase()));
  return matches.map(f => '<div class="fact' + (selected.has(f.id) ? " is-on" : "") + '"><input type="checkbox" aria-label="Use: ' + escapeText(f.text) + '" data-fact="' + f.id + '"' + (selected.has(f.id) ? " checked" : "") +
    '><small class="tag">' + escapeText(groups[f.section] || f.section) + (recommendations.includes(f.id) ? '<span class="badge">Recommended</span>' : "") + "</small><p>" + escapeText(f.text) + "</p>" + citation(f) + "</div>").join("") ||
    '<p class="quiet-note">No matches. Try another keyword or section.</p>';
}
function empty(title, hint, action, text) {
  return '<section class="empty-state"><span class="kicker">Nothing here yet</span><h2>' + title + '</h2><p>' + hint + '</p>' + button(action, text, true) + '</section>';
}
function reviewNote() {
  const selected = new Set(state.selected);
  const education = state.facts.filter(f => f.section === "education" && selected.has(f.id));
  if (new Set(education.map(f => f.sourceId)).size > 1) return '<p class="review"><strong>Please check</strong>Selected education entries come from more than one file. Check school, degree and dates, and untick duplicates or conflicts.</p>';
  return "";
}
function libraryView() {
  if (!state.facts.length) return empty("No evidence yet", "Import materials first, then extract the lines that can go into a resume.", "sources", "Open materials");
  return '<section class="ledger"><div class="ledger-bar"><p class="tally-big"><strong>' + state.selected.length + '</strong><span>of ' + state.facts.length + ' selected</span></p><div class="actions">' +
    button("graph", "View map") + button("compose", "Generate draft →", true, !state.selected.length) + '</div></div>' + reviewNote() +
    '<div class="filters"><label class="field grow"><span>Search</span><input class="search" id="search" type="search" placeholder="e.g. webhook, 38%" value="' + escapeText(query) + '"></label>' +
    '<label class="field"><span>Section</span><select id="filter"><option value="">All sections</option>' +
    Object.entries(groups).map(([k,v]) => '<option value="' + k + '"' + (filter === k ? " selected" : "") + ">" + v + "</option>").join("") +
    '</select></label></div><div class="assist"><p><span class="kicker">Optional AI</span>Recommend highlights sends achievement lines to your local Claude CLI, and falls back to offline rules when it is unavailable.</p>' +
    button("suggest", "Recommend highlights") + '</div><div class="fact-columns" aria-hidden="true"><span></span><span>Section</span><span>Evidence</span><span>Source</span></div><div id="facts">' + listFacts() + '</div></section>';
}
function draftView() {
  const d = state.draft;
  if (!d) return empty("No current draft", state.facts.length ? "Select evidence, then generate the resume." : "Build the evidence library from your materials first.", state.facts.length ? "library" : "sources", state.facts.length ? "Review evidence" : "Open materials");
  const facts = [d.name, ...d.contacts, ...d.sections.flatMap(s => s.rows)].filter(Boolean);
  function changeList(title, ids) {
    const changed = new Set(ids);
    return ids?.length ? '<details class="trail"><summary>' + title + '<span>' + ids.length + '</span></summary>' +
      state.facts.filter(f => changed.has(f.id)).map(f => '<div class="trail-item"><p>' + escapeText(f.text) + '</p>' + citation(f) + '</div>').join("") + '</details>' : "";
  }
  return '<div class="split draft"><section class="stage paper-stage" aria-label="Resume preview"><div class="paper"><iframe title="Resume preview" src="/preview?v=' + state.revision + '"></iframe></div></section>' +
    '<aside class="col-side"><section class="block"><div class="block-head"><h2>Export</h2><small>' +
    escapeText(({ original: "Original resume style", template: "Custom template", default: "Built-in ATS" })[d.style.source]) + ' · ' + escapeText(d.style.bodyFont) + '</small></div><div class="actions stack">' +
    button("docx", "Download DOCX", true) + button("pdf", "Download PDF") + '</div></section>' + reviewNote() +
    (d.changes ? '<section class="block"><div class="block-head"><h2>Compared with original</h2></div><dl class="figures"><div><dt>Kept</dt><dd>' + d.changes.retained + '</dd></div><div><dt>Added</dt><dd>' + d.changes.added +
      '</dd></div><div><dt>Left out</dt><dd>' + d.changes.omitted + '</dd></div></dl>' + changeList("Added lines", d.changes.addedIds) + changeList("Original lines left out", d.changes.omittedIds) + '</section>' : "") +
    '<section class="block"><div class="block-head"><h2>Sources</h2><small>' + plural(d.count, "line") + '</small></div><details class="trail"><summary>Where each line comes from</summary>' +
    facts.map(f => '<div class="trail-item"><p>' + escapeText(f.text) + '</p>' + citation(f) + '</div>').join("") + '</details></section>' +
    '<div class="back">' + button("library", "← Adjust selection") + '</div></aside></div>';
}
const pageFit = new ResizeObserver(entries => {
  for (const { target, contentRect } of entries) target.style.setProperty("--page-scale", contentRect.width / 816);
});
function render() {
  pageFit.disconnect();
  const meta = views[view];
  $("#view-index").textContent = meta.no + " / 04";
  $("#view-title").textContent = meta.title;
  $("#view-lede").textContent = meta.lede;
  document.title = meta.title + " · Resume Copilot";
  for (const input of document.querySelectorAll('input[name="mode"]')) input.checked = input.value === state.mode;
  $("#nSources").textContent = pad(state.sources.filter(s => s.kind !== "template" && (s.kind !== "original" || state.mode === "improve")).length);
  $("#nFacts").textContent = pad(state.facts.length);
  for (const item of document.querySelectorAll("[data-view]")) {
    if (item.dataset.view === view) item.setAttribute("aria-current", "step"); else item.removeAttribute("aria-current");
  }
  $("#panel").innerHTML = ({ sources: sourcesView, library: libraryView, graph: graphView, draft: draftView })[view]();
  if ($(".mini-page")) pageFit.observe($(".mini-page"));
}
function inspect(id, fact) {
  const source = state.sources.find(s => s.id === id);
  $("#dialogTitle").textContent = source.name;
  const visual = source.style ? '<details class="source-paper"><summary>Show DOCX style preview</summary><iframe title="Source style preview" loading="lazy" src="/source-preview?id=' + source.id + '"></iframe></details>' : "";
  $("#lines").innerHTML = visual + source.rows.map((row, i) => '<div class="line' + (fact && i+1 >= fact.line && i+1 <= fact.end ? " hit" : "") + '"><span>' + (i+1) + '</span><div>' + escapeText(row.raw) + '</div></div>').join("");
  $("#inspector").showModal();
  $("#lines .hit")?.scrollIntoView({ block: "center" });
}
$("#inspector").addEventListener("close", () => {
  if (!$("#inspector").open) $("#lines").replaceChildren();
});
$("#inspector").addEventListener("click", e => { if (e.target === $("#inspector")) $("#inspector").close(); });
async function importFiles(kind, list) {
  const files = await Promise.all([...list].map(file => new Promise((resolve, reject) => {
    if (file.size > 4194304) return reject(new Error("Each file can be at most 4 MiB."));
    const reader = new FileReader();
    reader.onload = () => resolve({ name: file.name, data: reader.result.split(",")[1] });
    reader.onerror = () => reject(new Error("Could not read the file."));
    reader.readAsDataURL(file);
  })));
  if (!files.length) return;
  state = await post("import", { kind, files });
  recommendations = [];
  render(); notice("Imported " + plural(files.length, "file") + ".");
}
function go(next) {
  view = next; render(); notice();
  window.scrollTo({ top: 0 });
  $("#view-title").focus({ preventScroll: true });
}
document.addEventListener("click", e => {
  const b = e.target.closest("button");
  if (!b || !state) return;
  const action = b.dataset.view || b.dataset.action;
  if (b.id === "close") return $("#inspector").close();
  if (b.dataset.source) return inspect(b.dataset.source);
  if (b.dataset.cite) { const fact = state.facts.find(f => f.id === b.dataset.cite); return inspect(fact.sourceId, fact); }
  if (["sources","library","graph","draft"].includes(action)) return go(action);
  if (b.dataset.remove) return run(async () => { state = await post("remove", { id: b.dataset.remove }); recommendations = []; render(); notice("Removed from the workspace."); });
  if (action === "index" || action === "compose") return run(async () => {
    state = await post(action); go(action === "index" ? "library" : "draft"); notice(action === "index" ? "Evidence extracted. Click any citation to check it." : "Draft generated.");
  });
  if (action === "suggest") return run(async () => {
    const result = await post("suggest"); recommendations = result.ids; render();
    notice((result.engine === "claude" ? "Claude" : "Offline rules") + " recommended " + plural(result.ids.length, "highlight") + ".");
  }, "Scoring achievements…");
  if (action === "docx" || action === "pdf") return run(async () => {
    const res = await fetch("/export/" + action + "?v=" + state.revision);
    if (!res.ok) throw new Error((await res.json()).error);
    const url = URL.createObjectURL(await res.blob());
    const link = document.createElement("a"); link.href = url; link.download = "resume." + action; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000); notice(action.toUpperCase() + " ready.");
  }, "Typesetting export…");
});
document.addEventListener("change", e => {
  const t = e.target;
  if (t.name === "mode") return run(async () => {
    try { state = await post("mode", { mode: t.value }); recommendations = []; view = "sources"; notice("Mode switched."); } finally { render(); }
  });
  if (t.dataset.upload && t.files.length) return run(() => importFiles(t.dataset.upload, t.files), "Reading files…");
  if (t.id === "filter") { filter = t.value; $("#facts").innerHTML = listFacts(); }
  if (t.dataset.fact) return run(async () => {
    const ids = new Set(state.selected);
    if (t.checked) ids.add(t.dataset.fact); else ids.delete(t.dataset.fact);
    try { state = await post("select", { ids: [...ids] }); notice("Selection saved."); } finally { render(); document.querySelector('[data-fact="' + t.dataset.fact + '"]')?.focus(); }
  });
});
document.addEventListener("input", e => { if (e.target.id === "search") { query = e.target.value; $("#facts").innerHTML = listFacts(); } });
// Drag-over feedback for the material drop zone.
for (const type of ["dragenter", "dragover"]) document.addEventListener(type, e => e.target.closest?.(".drop")?.classList.add("is-over"));
for (const type of ["dragleave", "drop"]) document.addEventListener(type, e => e.target.closest?.(".drop")?.classList.remove("is-over"));
request("/api/workspace").then(value => { state = value; view = location.hash === "#graph" ? "graph" : state.draft ? "draft" : state.facts.length ? "library" : "sources"; render(); }).catch(e => notice(e.message, true));
window.addEventListener("hashchange", () => {
  if (state && location.hash === "#graph") { view = "graph"; render(); notice(); }
});

/* ——— Map: materials ↔ sections, draggable nodes ——— */
let GRAPH_W = 960;
let graphH = 480;
let compact = false;
const clip = (text, n) => { const chars = [...text]; return chars.length > n ? chars.slice(0, n - 1).join("") + "…" : text; };
function curve(a, b) {
  const dx = (b.x - a.x) / 2;
  return "M" + a.x + " " + a.y + " C" + (a.x + dx) + " " + a.y + " " + (b.x - dx) + " " + b.y + " " + b.x + " " + b.y;
}
function graphView() {
  if (!state.facts.length) {
    const canIndex = state.sources.some(s => s.kind === (state.mode === "improve" ? "original" : "note"));
    return empty("Map", "After extracting evidence, this map shows how each file connects to resume sections. Click a node to see its evidence.",
      canIndex ? "graph-index" : "sources", canIndex ? "Extract evidence and open map" : "Open materials");
  }
  compact = ($("#panel")?.clientWidth || innerWidth) < 640;
  GRAPH_W = compact ? 640 : 960;
  const sourceNames = new Map(state.sources.map(s => [s.id, s.name]));
  const hubs = new Map();
  const edges = new Map();
  for (const fact of state.facts) {
    const a = fact.sourceId;
    const b = "section-" + fact.section;
    if (!hubs.has(a)) hubs.set(a, { id: a, type: "source", name: sourceNames.get(a), facts: [] });
    if (!hubs.has(b)) hubs.set(b, { id: b, type: "section", name: groups[fact.section] || fact.section, facts: [] });
    hubs.get(a).facts.push(fact);
    hubs.get(b).facts.push(fact);
    const key = a + "/" + b;
    edges.set(key, (edges.get(key) || 0) + 1);
  }
  const focus = hubs.get(graphFocus);
  const sources = [...hubs.values()].filter(h => h.type === "source");
  const sections = [...hubs.values()].filter(h => h.type === "section");
  const items = focus ? focus.facts : sources;
  const size = focus ? 12 : 10;
  const pageCount = Math.ceil(items.length / size);
  graphPage = Math.max(0, Math.min(graphPage, pageCount - 1));
  const shown = items.slice(graphPage * size, (graphPage + 1) * size);
  const scope = (focus ? focus.id : "all") + ":";
  const nodes = [];
  const place = (node, x, y) => {
    const saved = graphPos.get(scope + node.id);
    nodes.push({ node, x: saved ? saved.x : x, y: saved ? saved.y : y });
  };
  if (focus) {
    graphH = compact ? 620 : 520;
    place(focus, GRAPH_W / 2, graphH / 2);
    shown.forEach((f, i) => {
      const angle = -Math.PI / 2 + 2 * Math.PI * i / shown.length;
      place({ id: f.id, name: f.text, type: "fact", facts: [] }, GRAPH_W / 2 + (compact ? 105 : 250) * Math.cos(angle), graphH / 2 + (compact ? 240 : 195) * Math.sin(angle));
    });
  } else {
    const rows = Math.max(shown.length, sections.length);
    const gap = compact ? 76 : 64;
    graphH = Math.max(360, rows * gap + 80);
    const column = (list, x) => list.forEach((n, i) => place(n, x, graphH / 2 + (i - (list.length - 1) / 2) * Math.min(gap, (graphH - 80) / Math.max(1, list.length - 1))));
    column(shown, compact ? 255 : 300);
    column(sections, compact ? 405 : 660);
  }
  const at = new Map(nodes.map(n => [n.node.id, n]));
  const links = [];
  if (focus) for (const f of shown) links.push([focus.id, f.id, 1]);
  else for (const [key, count] of edges) { const [a, b] = key.split("/"); if (at.has(a) && at.has(b)) links.push([a, b, count]); }
  const paths = links.map(([a, b, count]) => '<path class="edge" data-a="' + escapeText(a) + '" data-b="' + escapeText(b) + '" d="' + curve(at.get(a), at.get(b)) +
    '" stroke-width="' + (focus ? 1.25 : Math.min(7, 1.25 + 1.6 * Math.log2(count + 1))) + '"><title>' + plural(count, "piece") + ' of evidence</title></path>').join("");
  function nodeSvg({ x, y, node }) {
    const isFact = node.type === "fact";
    const isHub = focus && node.id === focus.id;
    const r = isFact ? 6 : isHub ? 14 : Math.min(13, 6 + 1.6 * Math.log2(node.facts.length + 1));
    const shape = node.type === "section" ? '<rect x="' + -r + '" y="' + -r + '" width="' + 2 * r + '" height="' + 2 * r + '"/>' : '<circle r="' + r + '"/>';
    const right = isHub ? null : isFact ? x >= GRAPH_W / 2 : node.type === "section";
    const label = isHub ? '<text class="label hub-label" y="' + (r + 22) + '" text-anchor="middle">' + escapeText(clip(node.name, compact ? 20 : 32)) + '</text>' :
      '<text class="label" x="' + (right ? r + 12 : -(r + 12)) + '" y="4" text-anchor="' + (right ? "start" : "end") + '">' + escapeText(clip(node.name, compact ? (isFact ? 13 : 15) : isFact ? 24 : 26)) + '</text>' +
      (isFact ? "" : '<text class="count" x="' + (right ? r + 12 : -(r + 12)) + '" y="' + (compact ? 26 : 20) + '" text-anchor="' + (right ? "start" : "end") + '">' + plural(node.facts.length, "item") + '</text>');
    return '<g class="graph-node ' + node.type + (isHub ? " hub" : "") + '" data-node="' + escapeText(node.id) + '" transform="translate(' + x + ' ' + y +
      ')" tabindex="0" role="button" aria-label="' + escapeText(node.name) + '" ' + (isFact ? "data-graph-fact" : "data-graph-hub") + '="' + escapeText(node.id) +
      '"><title>' + escapeText(node.name) + '</title><circle class="hit" r="' + (r + 10) + '"/>' + shape + label + '</g>';
  }
  const pager = pageCount > 1 ? '<div class="graph-pager">' + button("graph-prev", "Previous", false, graphPage === 0) +
    '<small>Page ' + (graphPage + 1) + ' / ' + pageCount + '</small>' + button("graph-next", "Next", false, graphPage === pageCount - 1) + '</div>' : "";
  const details = focus ? shown.map(f => '<div class="trail-item"><p>' + escapeText(f.text) + '</p>' + citation(f) + '</div>').join("") :
    [...shown, ...sections].map(h => '<button class="graph-key" data-graph-hub="' + escapeText(h.id) + '"><span class="dot ' + h.type + '" aria-hidden="true"></span><span class="graph-key-name">' +
      escapeText(h.name) + '</span><small>' + pad(h.facts.length) + '</small></button>').join("");
  return '<div class="split graph"><section class="col-main"><div class="block-head graph-head"><h2>' + (focus ? escapeText(focus.name) : 'All files and sections') +
    '</h2>' + (focus ? button("graph-back", "← Back to full map") : '') + '</div>' +
    '<div class="graph-canvas"><svg id="network"' + (compact ? ' class="compact"' : '') + ' viewBox="0 0 ' + GRAPH_W + ' ' + graphH + '" role="group" aria-label="Map of files, resume sections and evidence">' +
    '<g class="edges">' + paths + '</g><g class="nodes">' + nodes.map(nodeSvg).join("") + '</g></svg>' +
    '<p class="graph-hint">' + (focus ? "Drag nodes to rearrange · click a dot to open its source line" : "Drag nodes to rearrange · drag the background to pan · click a node to drill in") + '</p></div>' +
    '<div class="graph-tools">' + (focus ? '' : '<p class="legend"><span><i class="dot source" aria-hidden="true"></i>File</span><span><i class="dot section" aria-hidden="true"></i>Resume section</span></p>') +
    button("graph-out", "−") + button("graph-in", "+") + button("graph-reset", "Reset") + '</div>' + pager +
    '</section><aside class="col-side"><div class="block-head"><h2>' + (focus ? 'Linked evidence' : 'Nodes') + '</h2><small>' + (focus ? plural(focus.facts.length, "item") : '') + '</small></div>' +
    '<div class="graph-items">' + details + '</div></aside></div>';
}

function graphCamera(action) {
  const svg = $("#network");
  const box = svg.viewBox.baseVal;
  if (action === "graph-reset") {
    for (const key of [...graphPos.keys()]) if (key.startsWith((graphFocus || "all") + ":")) graphPos.delete(key);
    render(); return;
  }
  const factor = action === "graph-in" ? 0.8 : 1.25;
  const width = Math.max(GRAPH_W / 5, Math.min(GRAPH_W * 2, box.width * factor));
  const height = width * graphH / GRAPH_W;
  svg.setAttribute("viewBox", [box.x + (box.width - width) / 2, box.y + (box.height - height) / 2, width, height].join(" "));
}
function highlight(id) {
  const svg = $("#network");
  if (!svg) return;
  svg.classList.toggle("is-tracing", !!id);
  for (const edge of svg.querySelectorAll(".edge")) edge.classList.toggle("is-hot", !!id && (edge.dataset.a === id || edge.dataset.b === id));
  for (const node of svg.querySelectorAll(".graph-node")) {
    const linked = !!id && (node.dataset.node === id || [...svg.querySelectorAll(".edge.is-hot")].some(e => e.dataset.a === node.dataset.node || e.dataset.b === node.dataset.node));
    node.classList.toggle("is-hot", linked);
  }
}
let suppressClick = false;
document.addEventListener("click", e => {
  if (view !== "graph") return;
  if (suppressClick) { suppressClick = false; if (e.target.closest(".graph-node")) return; }
  const target = e.target.closest("[data-graph-fact], [data-graph-hub], [data-action]");
  if (!target) return;
  const { graphFact, graphHub, action } = target.dataset;
  if (graphFact) {
    const f = state.facts.find(f => f.id === graphFact);
    if (f) inspect(f.sourceId, f);
  } else if (graphHub || action === "graph-back") {
    if (graphHub && graphFocus === graphHub) return;
    graphFocus = graphHub || null; graphPage = 0; render();
  } else if (action === "graph-next" || action === "graph-prev") {
    graphPage += action === "graph-next" ? 1 : -1; render();
  } else if (["graph-in","graph-out","graph-reset"].includes(action)) {
    graphCamera(action);
  } else if (action === "graph-index") {
    run(async () => { state = await post("index"); render(); notice("Evidence extracted."); });
  }
});
document.addEventListener("keydown", e => {
  if (e.target.matches("#network [role=button]") && ["Enter", " "].includes(e.key)) {
    e.preventDefault(); e.target.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  }
});
document.addEventListener("pointerover", e => { const n = e.target.closest?.("#network .graph-node"); if (n) highlight(n.dataset.node); });
document.addEventListener("pointerout", e => { if (e.target.closest?.("#network .graph-node") && !e.relatedTarget?.closest?.("#network .graph-node")) highlight(null); });
document.addEventListener("focusin", e => { if (e.target.matches?.("#network .graph-node")) highlight(e.target.dataset.node); });
document.addEventListener("focusout", e => { if (e.target.matches?.("#network .graph-node")) highlight(null); });
document.addEventListener("pointerdown", e => {
  const svg = e.target.closest("#network");
  if (!svg || e.button !== 0) return;
  const node = e.target.closest(".graph-node");
  const box = svg.viewBox.baseVal;
  const scale = svg.getScreenCTM().a;
  const startX = e.clientX, startY = e.clientY;
  let moved = false;
  const grip = node || svg;
  grip.setPointerCapture(e.pointerId);
  let move;
  if (node) {
    const id = node.dataset.node;
    const [x0, y0] = node.getAttribute("transform").match(/-?[\d.]+/g).map(Number);
    const edges = [...svg.querySelectorAll(".edge")].filter(p => p.dataset.a === id || p.dataset.b === id);
    const pos = id => { const g = svg.querySelector('.graph-node[data-node="' + CSS.escape(id) + '"]'); const [x, y] = g.getAttribute("transform").match(/-?[\d.]+/g).map(Number); return { x, y }; };
    move = evt => {
      if (evt.pointerId !== e.pointerId) return;
      const dx = (evt.clientX - startX) / scale, dy = (evt.clientY - startY) / scale;
      if (!moved && Math.hypot(dx, dy) < 4 / scale) return;
      moved = true; node.classList.add("is-dragging");
      const x = x0 + dx, y = y0 + dy;
      node.setAttribute("transform", "translate(" + x + " " + y + ")");
      graphPos.set((graphFocus || "all") + ":" + id, { x, y });
      for (const p of edges) p.setAttribute("d", curve(pos(p.dataset.a), pos(p.dataset.b)));
    };
  } else {
    const x = box.x, y = box.y;
    move = evt => {
      if (evt.pointerId !== e.pointerId) return;
      moved = true;
      box.x = x - (evt.clientX - startX) / scale;
      box.y = y - (evt.clientY - startY) / scale;
    };
  }
  grip.addEventListener("pointermove", move);
  grip.addEventListener("lostpointercapture", () => {
    grip.removeEventListener("pointermove", move);
    node?.classList.remove("is-dragging");
    if (moved && node) suppressClick = true;
  }, { once: true });
});
