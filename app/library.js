const { createHash } = require("node:crypto");
const path = require("node:path");
const { readParagraphs, extractDocxStyleProfile, isResumePreviewHeading, normalizeSectionKey } = require("./document/reader");

const categories = {
  identity: "Contact", summary: "Summary", experience: "Experience", projects: "Projects",
  education: "Education", skills: "Skills", leadership: "Leadership"
};

function fingerprint(value) {
  return createHash("sha256").update(value).digest("hex").slice(0, 24);
}

async function importSource(kind, name, buffer) {
  if (!["note", "original", "template"].includes(kind)) throw new Error("Invalid material type.");
  const extension = path.extname(name).toLowerCase();
  if (kind !== "note" && extension !== ".docx") throw new Error("The original resume and style templates must be DOCX files.");
  let rows;
  let style = null;
  if (extension === ".docx") {
    const paragraphs = await readParagraphs(buffer);
    rows = paragraphs.map(p => ({
      raw: p.segments.join("\t"), bullet: p.isBullet, bold: p.bold, italic: p.italic,
      heading: isResumePreviewHeading(p)
    }));
    if (kind !== "note") style = await extractDocxStyleProfile(buffer, kind);
  } else {
    if (![".md", ".txt", ".json", ".csv", ".tsv", ".log"].includes(extension)) throw new Error("Choose a text, Markdown or DOCX file.");
    const text = new TextDecoder("utf-8", { fatal: true }).decode(buffer);
    rows = text.split(/\r\n?|\n/).map(raw => ({ raw }));
  }
  if (!rows.some(r => r.raw.trim())) throw new Error("No readable text found in this file.");
  return { id: fingerprint(kind + "\0" + name + "\0" + fingerprint(buffer)), kind, name, rows, style };
}

function category(text) {
  if (/教育|学历/.test(text)) return "education";
  if (/项目/.test(text)) return "projects";
  if (/工作|实习/.test(text)) return "experience";
  if (/技能/.test(text)) return "skills";
  if (/简介|summary/i.test(text)) return "summary";
  return normalizeSectionKey(text);
}

const fields = new Map(Object.entries({
  name: "name", "full name": "name", 姓名: "name", 名字: "name",
  phone: "contact", email: "contact", linkedin: "contact", github: "contact",
  电话: "contact", 邮箱: "contact", location: "location", 地点: "location",
  company: "title", organization: "title", 公司: "title", project: "project",
  项目: "project", role: "subtitle", 职位: "subtitle", dates: "dates", 时间: "dates",
  skills: "skills", 技能: "skills"
}));

function extractFacts(source) {
  const facts = [];
  const original = source.kind === "original";
  const hasTitleField = source.rows.some(r => /^\s*\**(?:company|organization|project|公司|项目)\**[:：]/i.test(r.raw));
  const profile = source.rows.some(r => /^\s*\**(?:full name|name|姓名|名字)\**[:：]/i.test(r.raw));
  let section = original || profile ? "identity" : "experience";
  let first = true;
  let previousLine = 0;

  function add(line, text, role, group = section) {
    if (!text) return;
    facts.push({ id: source.id + "-" + line, sourceId: source.id, line, end: line, text, role, section: group });
  }

  for (const [index, row] of source.rows.entries()) {
    const line = index + 1;
    const raw = row.raw.trim();
    if (!raw) continue;
    const clean = raw.replace(/^#{1,6}\s+/, "").replace(/\*\*/g, "").trim();
    const field = clean.match(/^([^:：]{1,24})[:：]\s*(.+)$/);
    const key = field && fields.get(field[1].trim().toLowerCase());
    if (original && first) {
      add(line, clean, "name", "identity");
    } else if (key) {
      if (key === "project") section = "projects";
      if (key === "title" && section === "identity") section = "experience";
      const isIdentity = ["name", "contact"].includes(key) || (key === "location" && section === "identity");
      const role = isIdentity ? (key === "name" ? "name" : "contact") :
        ({ project: "title", dates: "detail", location: "detail", skills: "body" }[key] || key);
      add(line, field[2].trim(), role, isIdentity ? "identity" : key === "skills" ? "skills" : section);
    } else if ((row.heading || /^#/.test(raw) || /^(education|skills|experience|教育经历|技能|项目经历|工作经历)[:：]?$/i.test(clean)) && category(clean) &&
      (row.heading || clean.length < 24 || /^##/.test(raw))) {
      section = category(clean);
    } else if (first && /^#\s/.test(raw) && (hasTitleField || profile)) {
      // The labelled lines below supply the actual name and organization.
    } else if (section === "identity" && original) {
      // DOCX headers often put several contact fields in one paragraph.
      for (const [part, value] of clean.split(/\s*[|｜]\s*/).entries()) {
        if (!value) continue;
        add(line, value, "contact");
        facts.at(-1).id += "-c" + part;
      }
    } else {
      const bullet = row.bullet || /^[-*•]\s+/.test(raw);
      const role = bullet ? "bullet" : row.bold || /^#/.test(raw) || /^\*\*[^*]+\*\*/.test(raw)
        ? "title" : row.italic ? "subtitle" : "body";
      const previous = facts.at(-1);
      const continuation = !source.name.toLowerCase().endsWith(".docx") && role === "body" && previousLine === line - 1
        && previous?.section === section && (previous.role === "body" && !/[.!?。！？:]$/.test(previous.text) && !field || previous.role === "bullet" && /^\s{2,}/.test(row.raw));
      if (continuation) {
        previous.text += " " + clean;
        previous.end = line;
      } else {
        add(line, clean.replace(/^[-*•]\s+/, ""), role, section === "identity" ? "summary" : section);
      }
    }
    first = false;
    previousLine = line;
  }
  return facts;
}

function buildLibrary(sources, mode) {
  const active = sources.filter(s => s.kind === "note" || (mode === "improve" && s.kind === "original"));
  if (mode === "improve" && !active.some(s => s.kind === "original")) throw new Error("Import the original resume you want to improve first.");
  const ordered = [...active.filter(s => s.kind === "original"), ...active.filter(s => s.kind === "note")];
  const facts = ordered.flatMap(extractFacts);
  if (!facts.length) throw new Error("Import a file with readable content first.");
  return facts;
}

module.exports = { importSource, buildLibrary, categories };
