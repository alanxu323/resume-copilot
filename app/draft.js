const { getDefaultStyleProfile } = require("./document/reader");
const { categories } = require("./library");

function resolveStyle(sources, mode) {
  const template = sources.find(s => s.kind === "template");
  const original = mode === "improve" && sources.find(s => s.kind === "original");
  return (template || original)?.style || getDefaultStyleProfile();
}

function compose(facts, selected, style, sources) {
  const included = new Set(selected);
  const seen = new Set();
  const rows = facts.filter(fact => {
    if (!included.has(fact.id)) return false;
    const key = [fact.section, fact.role, fact.text.toLowerCase(), fact.section === "identity" ? "" : fact.sourceId].join("\0");
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  if (!rows.length) throw new Error("Select at least one piece of evidence.");
  const name = rows.find(f => f.role === "name") || null;
  const contacts = rows.filter(f => f.role === "contact");
  const preferred = style.sectionOrder.includes("summary") ? style.sectionOrder : ["summary", ...style.sectionOrder];
  const order = [...new Set([...preferred, ...rows.map(r => r.section)])];
  const sections = order.filter(key => key !== "identity").map(key => ({
    key, label: style.sectionLabels[key] || categories[key] || key,
    rows: rows.filter(f => f.section === key)
  })).filter(s => s.rows.length);
  const printed = [name, ...contacts, ...sections.flatMap(s => s.rows)].filter(Boolean);
  const original = sources.find(s => s.kind === "original");
  const printedIds = new Set(printed.map(f => f.id));
  const retained = printed.filter(r => r.sourceId === original?.id).length;
  const originalCount = facts.filter(r => r.sourceId === original?.id).length;
  return { name, contacts, sections, style, count: printed.length,
    changes: originalCount ? { retained, omitted: originalCount - retained, added: printed.length - retained,
      omittedIds: facts.filter(f => f.sourceId === original.id && !printedIds.has(f.id)).map(f => f.id),
      addedIds: printed.filter(f => f.sourceId !== original.id).map(f => f.id) } : null };
}

module.exports = { resolveStyle, compose };
