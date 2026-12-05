const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs/promises");
const os = require("os");
const path = require("path");
const core = require("./document/reader");
const { toDocx } = require("./document/export");
const { resolveStyle } = require("./draft");

function fixtureDraft(style) {
  return { name: { text: "Jane Doe" }, contacts: [{ text: "jane@example.com" }], style,
    sections: style.sectionOrder.map(key => ({ key, label: style.sectionLabels[key],
      rows: [{ role: "title", text: "Example" }, { role: "bullet", text: "Grounded achievement" }] })) };
}

async function roundTripProfile(profile) {
  const buffer = await toDocx(fixtureDraft(profile));
  const tmpPath = path.join(os.tmpdir(), `resume-roundtrip-${process.pid}-${profile.bodyFont}.docx`);
  await fs.writeFile(tmpPath, buffer);
  try {
    return await core.extractDocxStyleProfile(tmpPath, "template");
  } finally {
    await fs.rm(tmpPath, { force: true });
  }
}

test("getDefaultStyleProfile has the expected baseline shape", () => {
  const p = core.getDefaultStyleProfile();
  assert.equal(p.source, "default");
  assert.equal(p.bodyFont, "Times New Roman");
  assert.equal(p.bodySize, 20);
  assert.deepEqual(p.sectionOrder, ["education", "experience", "leadership", "skills"]);
  assert.equal(p.margins.left, 720);
});

test("extractDocxStyleProfile reads the default ATS template's fonts and margins", async () => {
  const p = await core.extractDocxStyleProfile(path.join(__dirname, "../assets/default-ats.docx"), "template");
  assert.equal(p.source, "template");
  assert.equal(p.bodyFont, "Times New Roman");
  assert.equal(p.bodySize, 20);
  assert.equal(p.margins.left, 720);
  // Whether or not headings are detected, all four sections must be representable.
  for (const key of ["education", "experience", "leadership", "skills"]) {
    assert.ok(p.sectionOrder.includes(key), `sectionOrder should include ${key}`);
  }
});

test("a custom style profile survives a build → extract round trip", async () => {
  const custom = {
    ...core.getDefaultStyleProfile(),
    source: "original",
    bodyFont: "Arial",
    bodySize: 22,
    entryTitleSize: 24,
    headingFont: "Arial",
    headingSize: 24,
    headingBorder: false,
    nameFont: "Arial",
    nameSize: 30,
    nameCaps: false,
    nameCharSpacing: 0,
    bulletChar: "-",
    margins: { top: 1000, right: 1000, bottom: 1000, left: 1000 }
  };

  const result = await roundTripProfile(custom);

  assert.equal(result.bodyFont, "Arial", "body font should be preserved");
  assert.equal(result.bodySize, 22, "body size should be preserved");
  assert.equal(result.margins.left, 1000, "left margin should be preserved");
  assert.equal(result.margins.top, 1000, "top margin should be preserved");
  assert.equal(result.nameCaps, false, "name casing should be preserved (Jane Doe is not all-caps)");
  // Section headings ("EDUCATION", etc.) are emitted as all-caps text, so order is recoverable.
  assert.deepEqual(result.sectionOrder, ["education", "experience", "leadership", "skills"]);
});

test("template overrides original, which only applies in improve mode", async () => {
  const original = { kind: "original", style: await core.extractDocxStyleProfile(path.join(__dirname, "../test/original-resume/alex-carter-resume.docx"), "original") };
  const template = { kind: "template", style: await core.extractDocxStyleProfile(path.join(__dirname, "../test/template/modern-template.docx"), "template") };
  assert.equal(resolveStyle([], "scratch").source, "default");
  assert.equal(resolveStyle([original], "scratch").source, "default");
  assert.equal(resolveStyle([original], "improve").bodyFont, "Cambria");
  for (const mode of ["improve", "scratch"]) {
    const result = resolveStyle([original, template], mode);
    assert.equal(result.bodyFont, "Arial");
    assert.equal(result.bulletChar, "▪");
  }
});

test("parseResumeDocx extracts structured sections, entries, and bullets", async () => {
  const parsed = await core.parseResumeDocx(path.join(__dirname, "..", "test", "original-resume", "alex-carter-resume.docx"));
  assert.ok(parsed, "parser should return a structured object");
  assert.equal(parsed.name, "ALEX CARTER");
  assert.match(parsed.contact, /alex\.carter@berkeley\.edu/);

  const titles = parsed.sections.map((s) => s.title);
  assert.deepEqual(titles, ["EDUCATION", "EXPERIENCE", "SKILLS"]);

  const edu = parsed.sections.find((s) => s.title === "EDUCATION");
  assert.equal(edu.entries[0].org, "University of California, Berkeley");
  assert.equal(edu.entries[0].dates, "Expected May 2026");
  assert.match(edu.entries[0].subtitle, /Computer Science/);
  assert.equal(edu.entries[0].bullets.length, 2);

  const exp = parsed.sections.find((s) => s.title === "EXPERIENCE");
  assert.equal(exp.entries.length, 2);
  assert.equal(exp.entries[0].org, "Campus Tech Collective");
  assert.equal(exp.entries[0].dates, "2024");

  const skills = parsed.sections.find((s) => s.title === "SKILLS");
  assert.equal(skills.entries.length, 0);
  assert.match(skills.text, /Java, Python/);
});

test("parseResumeDocx handles a template with a Projects section", async () => {
  const parsed = await core.parseResumeDocx(path.join(__dirname, "..", "test", "template", "modern-template.docx"));
  assert.ok(parsed);
  const titles = parsed.sections.map((s) => s.title);
  assert.deepEqual(titles, ["Education", "Experience", "Projects", "Skills"]);
  const projects = parsed.sections.find((s) => s.title === "Projects");
  assert.equal(projects.entries[0].org, "Project Name");
  assert.equal(projects.entries[0].dates, "Year");
});

test("resumeValuesFromParsedResume maps a parsed resume into diff-baseline shape", async () => {
  const parsed = await core.parseResumeDocx(path.join(__dirname, "..", "test", "original-resume", "alex-carter-resume.docx"));
  const values = core.resumeValuesFromParsedResume(parsed);

  assert.equal(values.candidateName, "ALEX CARTER");
  assert.equal(values.education[0].schoolName, "University of California, Berkeley");
  assert.equal(values.experience.length, 2);
  assert.equal(values.experience[0].companyName, "Campus Tech Collective");
  assert.ok(values.experience[0].bullets.length > 0, "experience entries carry their bullets for diffing");
  assert.match(values.skills, /Java/);
  // The original resume has no leadership section.
  assert.deepEqual(values.leadership, []);
});

test("resumeValuesFromParsedResume returns null for null input", () => {
  assert.equal(core.resumeValuesFromParsedResume(null), null);
});

test("custom section ordering is honored by the builder", async () => {
  const reordered = {
    ...core.getDefaultStyleProfile(),
    sectionOrder: ["experience", "education", "skills", "leadership"]
  };
  const result = await roundTripProfile(reordered);
  // experience heading should appear before education in the rebuilt document
  assert.ok(
    result.sectionOrder.indexOf("experience") < result.sectionOrder.indexOf("education"),
    "experience should precede education when the profile says so"
  );
});
