const fs = require("node:fs/promises");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { buildLibrary, importSource } = require("./library");
const { resolveStyle, compose } = require("./draft");

function createWorkspace(directory) {
  const file = path.join(directory, "workspace.json");
  let pending = Promise.resolve();
  async function read() {
    try { return JSON.parse(await fs.readFile(file, "utf8")); }
    catch (error) {
      if (error.code !== "ENOENT") throw error;
      return { revision: 0, mode: "scratch", exclusions: {}, sources: [], facts: [], selected: [], draft: null };
    }
  }
  function change(revision, update) {
    const job = pending.then(async () => {
      const state = await read();
      if (revision !== state.revision) throw Object.assign(new Error("The workspace has changed. Refresh and try again."), { status: 409 });
      await update(state);
      state.revision++;
      await fs.mkdir(directory, { recursive: true });
      const tmp = file + "." + randomUUID() + ".tmp";
      try {
        await fs.writeFile(tmp, JSON.stringify(state), { flag: "wx" });
        await fs.rename(tmp, file);
      } finally { await fs.rm(tmp, { force: true }); }
      return state;
    });
    pending = job.catch(() => {});
    return job;
  }
  function invalidate(state, kind) {
    if (kind === "original" && state.mode === "scratch") return;
    state.draft = null;
    if (kind !== "template") { state.facts = []; state.selected = []; }
  }
  const actions = {
    async import(state, body) {
      if (!Array.isArray(body.files) || !body.files.length) throw new Error("Choose a file.");
      if (body.kind !== "note" && body.files.length !== 1) throw new Error("Choose one template or original resume at a time.");
      const incoming = [];
      for (const item of body.files) {
        if (typeof item.name !== "string" || !item.name.trim() || /[\\/\x00-\x1f]/.test(item.name)) throw new Error("Invalid file name.");
        if (typeof item.data !== "string") throw new Error("File content is missing.");
        const bytes = Buffer.from(item.data, "base64");
        if (bytes.length > 4 * 1024 * 1024) throw new Error("Each file can be at most 4 MiB.");
        incoming.push(await importSource(body.kind, item.name, bytes));
      }
      for (const source of incoming) {
        state.sources = state.sources.filter(s => s.kind !== source.kind || (s.kind === "note" && s.name !== source.name));
        state.sources.push(source);
      }
      invalidate(state, body.kind);
    },
    remove(state, { id }) {
      const item = state.sources.find(s => s.id === id);
      if (!item) throw new Error("Material not found.");
      state.sources = state.sources.filter(s => s.id !== id);
      invalidate(state, item.kind);
    },
    mode(state, { mode }) {
      if (!["scratch", "improve"].includes(mode)) throw new Error("Invalid mode.");
      if (state.mode !== mode) { state.mode = mode; invalidate(state); }
    },
    index(state) {
      state.facts = buildLibrary(state.sources, state.mode);
      const excluded = new Set(state.exclusions?.[state.mode] || []);
      state.selected = state.facts.filter(f => !excluded.has(f.id)).map(f => f.id);
      state.draft = null;
    },
    select(state, { ids }) {
      const allowed = new Set(state.facts.map(f => f.id));
      if (!Array.isArray(ids) || ids.some(id => !allowed.has(id))) throw new Error("The selection includes evidence that no longer exists.");
      const selected = new Set(ids);
      state.selected = [...selected];
      state.exclusions ||= {};
      const known = new Set(state.facts.map(f => f.id));
      state.exclusions[state.mode] = [...(state.exclusions[state.mode] || []).filter(id => !known.has(id)),
        ...state.facts.filter(f => !selected.has(f.id)).map(f => f.id)];
      state.draft = null;
    },
    compose(state) {
      state.draft = compose(state.facts, state.selected, resolveStyle(state.sources, state.mode), state.sources);
    }
  };
  return { read, apply(action, data) {
    if (!Object.hasOwn(actions, action)) throw Object.assign(new Error("Unknown action."), { status: 404 });
    return change(data.revision, state => actions[action](state, data));
  } };
}
module.exports = { createWorkspace };
