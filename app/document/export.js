const { AlignmentType, BorderStyle, Document, LevelFormat, Packer, Paragraph, TabStopType, TextRun } = require("docx");
const { spawn } = require("node:child_process");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const { renderPaper } = require("../renderer/paper");

function documentFor(draft) {
  const { style } = draft;
  const children = [];
  function paragraph(text, run, options = {}) {
    children.push(new Paragraph({ ...options, children: [new TextRun({ text, ...run })] }));
  }
  if (draft.name) paragraph(style.nameCaps ? draft.name.text.toUpperCase() : draft.name.text,
    { bold: true, size: style.nameSize, font: style.nameFont, characterSpacing: style.nameCharSpacing },
    { alignment: AlignmentType.CENTER });
  if (draft.contacts.length) paragraph(draft.contacts.map(r => r.text).join(" | "), {}, { alignment: AlignmentType.CENTER });
  for (const section of draft.sections) {
    paragraph(section.label, { font: style.headingFont, bold: style.headingBold, size: style.headingSize, color: style.headingColor },
      { keepNext: true, spacing: { before: 140, after: 45 },
        border: style.headingBorder ? { bottom: { color: style.headingColor || "222222", style: BorderStyle.SINGLE, size: 5 } } : undefined });
    for (const row of section.rows) {
      const title = row.role === "title";
      paragraph(row.text, { bold: title, italics: row.role === "subtitle", size: title ? style.entryTitleSize : style.bodySize },
        { keepNext: title, spacing: { before: title ? 55 : 0, after: 20 },
          tabStops: [{ type: TabStopType.RIGHT, position: 12240 - style.margins.left - style.margins.right }],
          numbering: row.role === "bullet" ? { reference: "evidence", level: 0 } : undefined });
    }
  }
  return new Document({
    numbering: { config: [{ reference: "evidence", levels: [{ level: 0, format: LevelFormat.BULLET,
      text: style.bulletChar, style: { paragraph: { indent: { left: 330, hanging: 165 } },
        run: { font: style.bodyFont, size: style.bodySize } } }] }] },
    styles: { default: { document: { run: { font: style.bodyFont, size: style.bodySize },
      paragraph: { spacing: { after: 20, line: 240 } } } } },
    sections: [{ properties: { page: { size: { width: 12240, height: 15840 }, margin: style.margins } }, children }]
  });
}

async function printPdf(draft) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "resume-print-"));
  const html = path.join(dir, "preview.html");
  const pdf = path.join(dir, "resume.pdf");
  const programs = [process.env.RESUME_BROWSER, "chromium", "google-chrome", "microsoft-edge",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    ...[process.env.ProgramFiles, process.env["ProgramFiles(x86)"], process.env.LOCALAPPDATA].filter(Boolean)
      .flatMap(root => [path.join(root, "Google/Chrome/Application/chrome.exe"), path.join(root, "Microsoft/Edge/Application/msedge.exe")])].filter(Boolean);
  try {
    await fs.writeFile(html, renderPaper(draft));
    for (const program of programs) {
      try {
        await new Promise((resolve, reject) => {
          const child = spawn(program, ["--headless", "--disable-gpu", "--disable-extensions", "--no-first-run",
            "--no-pdf-header-footer", "--user-data-dir=" + path.join(dir, "profile"), "--print-to-pdf=" + pdf, html],
            { windowsHide: true, stdio: "ignore" });
          const timer = setTimeout(() => { child.kill(); reject(new Error("PDF printing timed out")); }, 30000);
          child.on("error", e => { clearTimeout(timer); reject(e); });
          child.on("close", code => { clearTimeout(timer); code === 0 ? resolve() : reject(new Error("PDF printing failed")); });
        });
        const bytes = await fs.readFile(pdf);
        if (bytes.subarray(0, 5).toString() === "%PDF-") return bytes;
      } catch { /* Try another installed Chromium browser. */ }
    }
    throw new Error("PDF export needs Chrome, Edge or Chromium. Set RESUME_BROWSER to its path.");
  } finally {
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 4, retryDelay: 150 });
  }
}

module.exports = { documentFor, toDocx: draft => Packer.toBuffer(documentFor(draft)), printPdf };
