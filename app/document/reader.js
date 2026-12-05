const fs = require("node:fs/promises");
const JSZip = require("jszip");

async function openDocx(input) {
  return JSZip.loadAsync(Buffer.isBuffer(input) ? input : await fs.readFile(input));
}

async function readParagraphs(input) {
  const zip = await openDocx(input);
  const entry = zip.file("word/document.xml");
  if (!entry || entry._data.uncompressedSize > 8 * 1024 * 1024) throw new Error("Cannot read the DOCX body, or the document is too large.");
  for (const name of ["word/styles.xml", "word/numbering.xml"]) {
    if (zip.file(name)?._data.uncompressedSize > 4 * 1024 * 1024) throw new Error("DOCX styles are too large.");
  }
  const xml = await entry.async("string");
  return (xml.match(/<w:p\b[\s\S]*?<\/w:p>/g) || []).map(parseDocxParagraphMeta);
}

function decodeXmlText(text) {
  return text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, "\"")
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}


const DEFAULT_SECTION_LABELS = {
  projects: "PROJECTS",
  summary: "SUMMARY",
  education: "EDUCATION",
  experience: "EXPERIENCE",
  leadership: "LEADERSHIP",
  skills: "SKILLS & INTERESTS"
};

// A "style profile" describes the visual formatting of a resume: fonts, sizes,
// section ordering/labels, bullet glyph, margins, and name styling. The resume
// builder renders wiki-grounded content through one of these so the output can
// match an uploaded template or preserve the user's original resume format.
function getDefaultStyleProfile() {
  return {
    source: "default",
    bodyFont: "Times New Roman",
    bodySize: 20,
    entryTitleSize: 21,
    headingFont: "Times New Roman",
    headingSize: 21,
    headingBold: true,
    headingBorder: true,
    nameFont: "Times New Roman",
    nameSize: 28,
    nameCaps: true,
    nameCharSpacing: 40,
    bulletChar: "•",
    margins: { top: 500, right: 720, bottom: 500, left: 720 },
    sectionOrder: ["education", "experience", "leadership", "skills"],
    sectionLabels: { ...DEFAULT_SECTION_LABELS }
  };
}

function decodeBulletGlyph(value) {
  const dec = value.match(/^&#(\d+);$/);
  if (dec) return String.fromCharCode(Number(dec[1]));
  const hex = value.match(/^&#x([0-9a-fA-F]+);$/);
  if (hex) return String.fromCharCode(parseInt(hex[1], 16));
  return value || "•";
}

function isAllCapsHeading(text) {
  return text.length >= 3 && text.length <= 40 && /^[A-Z][A-Z\s&/.,'-]+$/.test(text) && text === text.toUpperCase();
}

function normalizeSectionKey(text) {
  const t = text.toUpperCase();
  if (/^PROJECTS?$|^项目经历$/.test(t)) return "projects";
  if (/SUMMARY|PROFILE|个人简介/.test(t)) return "summary";
  if (/EDUCATION|教育经历/.test(t)) return "education";
  if (/EXPERIENCE|EMPLOYMENT|\bWORK\b/.test(t)) return "experience";
  if (/^SKILLS?\b/.test(t)) return "skills";
  if (/LEADERSHIP|ACTIVITIES|VOLUNTEER|EXTRACURRICULAR|INVOLVEMENT/.test(t)) return "leadership";
  if (/SKILL|INTEREST|ADDITIONAL/.test(t)) return "skills";
  return null;
}

// Split a paragraph's text on tab stops, e.g. an "Org<tab>Dates" line becomes
// ["Org", "Dates"]. Used to recover the org/date columns of resume entries.
function paragraphTextSegments(paragraphXml) {
  const tokens = paragraphXml.match(/<w:t\b[^>]*>[\s\S]*?<\/w:t>|<w:tab\/>|<w:br\/>/g) || [];
  const segments = [""];
  for (const token of tokens) {
    if (token === "<w:tab/>") {
      segments.push("");
    } else if (token === "<w:br/>") {
      segments[segments.length - 1] += " ";
    } else {
      // A tab can be its own element (<w:tab/>) or a literal tab inside the run
      // text; split on both so "Org<tab>Dates" becomes two segments.
      const decoded = decodeXmlText(token.replace(/^<w:t\b[^>]*>/, "").replace(/<\/w:t>$/, ""));
      const parts = decoded.split("\t");
      segments[segments.length - 1] += parts[0];
      for (let part = 1; part < parts.length; part += 1) segments.push(parts[part]);
    }
  }
  return segments.map((segment) => segment.replace(/ +/g, " ").trim()).filter(Boolean);
}

function parseDocxParagraphMeta(paragraphXml) {
  const segments = paragraphTextSegments(paragraphXml);
  const text = segments.join(" ").replace(/^-\s+/, "").trim();
  const centered = /<w:jc\s+w:val="center"\s*\/>/.test(paragraphXml);
  const hasBottomBorder = /<w:pBdr>[\s\S]*?<w:bottom\b/.test(paragraphXml);
  const isBullet = /<w:numPr\b/.test(paragraphXml);
  const firstRunPr = (paragraphXml.match(/<w:r\b[^>]*>\s*<w:rPr>([\s\S]*?)<\/w:rPr>/) || [])[1] || "";
  const sizeMatch = firstRunPr.match(/<w:sz\s+w:val="(\d+)"/);
  const fontMatch = firstRunPr.match(/<w:rFonts[^>]*w:ascii="([^"]+)"/);
  const charSpacingMatch = firstRunPr.match(/<w:spacing\s+w:val="(-?\d+)"/);
  const bold = /<w:b\s*\/>|<w:b\s+w:val="(?:true|1)"\s*\/>/.test(firstRunPr);
  const italic = /<w:i\s*\/>|<w:i\s+w:val="(?:true|1)"\s*\/>/.test(firstRunPr);
  return {
    text,
    segments,
    centered,
    hasBottomBorder,
    isBullet,
    bold,
    italic,
    size: sizeMatch ? Number(sizeMatch[1]) : null,
    font: fontMatch ? fontMatch[1] : null,
    color: firstRunPr.match(/<w:color\s+w:val="([a-fA-F0-9]{6})"/)?.[1],
    charSpacing: charSpacingMatch ? Number(charSpacingMatch[1]) : null
  };
}

// Recognized resume section titles, broader than normalizeSectionKey's render
// buckets (which only map to education/experience/leadership/skills).
function looksLikeSectionTitle(text) {
  return /^(education|experience|work experience|employment|professional experience|leadership|leadership (?:&|and) activities|activities|involvement|volunteer|skills|technical skills|skills (?:&|and) interests|interests|projects|summary|objective|profile|awards|honors|certifications?|publications?|coursework)$/i
    .test(text.trim().replace(/[:.]$/, ""));
}

function isResumePreviewHeading(meta) {
  if (meta.isBullet || !meta.text) return false;
  if (meta.hasBottomBorder) return true;
  if (looksLikeSectionTitle(meta.text)) return true;
  return isAllCapsHeading(meta.text) && meta.text.length <= 30;
}

// Parse a resume DOCX into the same structured shape the generated-resume
// preview renders (name, contact, sections of entries), so uploaded resumes and
// templates can be previewed with the identical card layout.
async function parseResumeDocx(filePath) {
  try {
    const zip = await openDocx(filePath);
    const documentFile = zip.file("word/document.xml");
    if (!documentFile) return null;

    const documentXml = await documentFile.async("string");
    const paragraphs = documentXml.match(/<w:p\b[\s\S]*?<\/w:p>/g) || [];
    const metas = paragraphs.map(parseDocxParagraphMeta).filter((m) => m.text || m.isBullet);
    if (!metas.length) return null;

    // The first paragraph is the name; everything up to the first section
    // heading is contact info.
    const name = metas[0].text || "";
    let index = 1;
    const contactParts = [];
    while (index < metas.length && !isResumePreviewHeading(metas[index])) {
      if (metas[index].text && !metas[index].isBullet) contactParts.push(metas[index].text);
      index += 1;
    }
    const contact = contactParts.join(" ");

    const sections = [];
    let current = null;
    let entry = null;

    const flushEntry = () => {
      if (entry && current) current.entries.push(entry);
      entry = null;
    };
    const flushSection = () => {
      flushEntry();
      if (current) sections.push(current);
      current = null;
    };

    for (; index < metas.length; index += 1) {
      const meta = metas[index];

      if (isResumePreviewHeading(meta)) {
        flushSection();
        current = { title: meta.text, key: normalizeSectionKey(meta.text), entries: [], textLines: [] };
        continue;
      }
      if (!current) continue;

      if (meta.isBullet) {
        if (!entry) entry = { org: "", dates: "", subtitle: "", bullets: [] };
        if (meta.text) entry.bullets.push(meta.text);
        continue;
      }

      // Skills/interests sections are free text, not org/date entries.
      if (current.key === "skills") {
        if (meta.text) current.textLines.push(meta.text);
        continue;
      }

      // A tabbed line is an entry header: "Organization <tab> Dates".
      if (meta.segments.length > 1) {
        flushEntry();
        entry = { org: meta.segments[0], dates: meta.segments.slice(1).join(" "), subtitle: "", bullets: [] };
        continue;
      }

      // An italic line right after a header is the role/location subtitle.
      if (meta.italic && entry && !entry.subtitle && !entry.bullets.length) {
        entry.subtitle = meta.text;
        continue;
      }

      // A bold standalone line starts a new entry without a date column.
      if (meta.bold) {
        flushEntry();
        entry = { org: meta.text, dates: "", subtitle: "", bullets: [] };
        continue;
      }

      // Otherwise treat it as a pending subtitle, or its own entry line.
      if (entry && !entry.subtitle && !entry.bullets.length) {
        entry.subtitle = meta.text;
      } else {
        flushEntry();
        entry = { org: meta.text, dates: "", subtitle: "", bullets: [] };
      }
    }
    flushSection();

    for (const section of sections) {
      section.text = section.textLines.join(" • ");
      delete section.textLines;
    }

    // Drop sections that ended up with no content (e.g. a heading immediately
    // followed by another heading) so the preview stays clean.
    const populated = sections.filter((section) => section.entries.length || section.text);

    return { name, contact, sections: populated };
  } catch {
    return null;
  }
}

// Convert a parsed resume DOCX into the resume-values shape used by the resume
// preview/diff, so an uploaded original resume can serve as the diff baseline
// in "improve existing resume" mode. Only the fields the diff reads are mapped
// (name, per-section org names + bullets, and skills).
function resumeValuesFromParsedResume(parsed) {
  if (!parsed) return null;

  const values = {
    candidateName: parsed.name || "",
    phone: "",
    email: "",
    location: "",
    education: [],
    experience: [],
    leadership: [],
    skills: "",
    interests: ""
  };

  for (const section of parsed.sections || []) {
    const key = section.key || normalizeSectionKey(section.title);
    const entries = section.entries || [];

    if (key === "education") {
      values.education = entries.map((e) => ({
        schoolName: e.org || "",
        degree: e.subtitle || "",
        schoolLocation: "",
        dates: e.dates || "",
        bullets: e.bullets || []
      }));
    } else if (key === "experience") {
      values.experience = entries.map((e) => ({
        companyName: e.org || "",
        roleTitle: e.subtitle || "",
        location: "",
        dates: e.dates || "",
        bullets: e.bullets || []
      }));
    } else if (key === "leadership") {
      values.leadership = entries.map((e) => ({
        organizationName: e.org || "",
        role: e.subtitle || "",
        location: "",
        dates: e.dates || "",
        bullets: e.bullets || []
      }));
    } else if (key === "skills" && section.text) {
      values.skills = values.skills ? `${values.skills} ${section.text}` : section.text;
    }
  }

  return values;
}

// Read a DOCX (uploaded template or original resume) and derive a style profile
// from it, falling back to the default profile for anything not detected.
async function extractDocxStyleProfile(filePath, source = "template") {
  const profile = getDefaultStyleProfile();
  profile.source = source;

  try {
    const zip = await openDocx(filePath);
    const documentFile = zip.file("word/document.xml");
    if (!documentFile) return profile;

    const documentXml = await documentFile.async("string");
    const stylesXml = (await zip.file("word/styles.xml")?.async("string")) || "";
    const numberingXml = (await zip.file("word/numbering.xml")?.async("string")) || "";

    const docDefaults = (stylesXml.match(/<w:docDefaults>[\s\S]*?<\/w:docDefaults>/) || [""])[0];
    const defaultFont = docDefaults.match(/<w:rFonts[^>]*w:ascii="([^"]+)"/);
    const defaultSize = docDefaults.match(/<w:sz\s+w:val="(\d+)"/);
    if (defaultFont) {
      profile.bodyFont = defaultFont[1];
      profile.headingFont = defaultFont[1];
      profile.nameFont = defaultFont[1];
    }
    if (defaultSize) profile.bodySize = Number(defaultSize[1]);

    const marginMatch = documentXml.match(/<w:pgMar\b[^>]*\/>/);
    if (marginMatch) {
      const readMargin = (key) => {
        const m = marginMatch[0].match(new RegExp(`w:${key}="(-?\\d+)"`));
        return m ? Number(m[1]) : null;
      };
      profile.margins = {
        top: readMargin("top") ?? profile.margins.top,
        right: readMargin("right") ?? profile.margins.right,
        bottom: readMargin("bottom") ?? profile.margins.bottom,
        left: readMargin("left") ?? profile.margins.left
      };
    }

    const numId = documentXml.match(/<w:numPr>[\s\S]*?<w:numId w:val="(\d+)"/)?.[1];
    const abstractId = numId && numberingXml.match(new RegExp('<w:num w:numId="' + numId + '">\\s*<w:abstractNumId w:val="(\\d+)"'))?.[1];
    const definition = abstractId && numberingXml.match(new RegExp('<w:abstractNum w:abstractNumId="' + abstractId + '"[^>]*>[\\s\\S]*?</w:abstractNum>'))?.[0];
    const bulletMatch = (definition || numberingXml).match(/<w:numFmt w:val="bullet"\s*\/>[\s\S]*?<w:lvlText w:val="([^"]+)"/);
    if (bulletMatch) profile.bulletChar = decodeBulletGlyph(bulletMatch[1]);

    const paragraphs = documentXml.match(/<w:p\b[\s\S]*?<\/w:p>/g) || [];
    const metas = paragraphs.map(parseDocxParagraphMeta).filter((m) => m.text || m.hasBottomBorder);

    // The first text paragraph is the candidate's name, not a section heading.
    const nameIndex = metas.findIndex((m) => m.text);
    const firstTextMeta = nameIndex >= 0 ? metas[nameIndex] : null;
    if (firstTextMeta) {
      if (firstTextMeta.font) profile.nameFont = firstTextMeta.font;
      if (firstTextMeta.size) profile.nameSize = firstTextMeta.size;
      if (firstTextMeta.charSpacing != null) profile.nameCharSpacing = firstTextMeta.charSpacing;
      profile.nameCaps = firstTextMeta.text === firstTextMeta.text.toUpperCase();
    }

    const headings = metas.filter((m, i) => {
      if (i === nameIndex || !m.text || m.isBullet) return false;
      if (m.hasBottomBorder) return true;
      // A borderless heading must read like a real section title: a recognized
      // section keyword that is either all-caps or a bold short line. This keeps
      // stray all-caps lines (names, company names) from being treated as headings.
      const key = normalizeSectionKey(m.text);
      if (!key || /[:{}]/.test(m.text)) return false;
      return isAllCapsHeading(m.text) || (m.bold && m.text.length <= 40);
    });
    if (headings.length) {
      profile.headingBorder = headings.some((h) => h.hasBottomBorder);
      profile.headingBold = headings[0].bold;
      profile.headingColor = headings.find(h => h.color)?.color;
      const headingSize = headings.find((h) => h.size)?.size;
      if (headingSize) {
        profile.headingSize = headingSize;
        profile.entryTitleSize = headingSize;
      }
      const headingFont = headings.find((h) => h.font)?.font;
      if (headingFont) profile.headingFont = headingFont;

      const order = [];
      const labels = { ...DEFAULT_SECTION_LABELS };
      for (const heading of headings) {
        const key = normalizeSectionKey(heading.text);
        if (key && !order.includes(key)) {
          order.push(key);
          labels[key] = heading.text;
        }
      }
      if (order.length) {
        for (const key of ["education", "experience", "leadership", "skills"]) {
          if (!order.includes(key)) order.push(key);
        }
        profile.sectionOrder = order;
        profile.sectionLabels = labels;
      }
    }
  } catch {
    return getDefaultStyleProfile();
  }

  return profile;
}

module.exports = { readParagraphs, isResumePreviewHeading, normalizeSectionKey, getDefaultStyleProfile, extractDocxStyleProfile, parseResumeDocx, resumeValuesFromParsedResume };
