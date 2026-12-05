// Shared by the HTTP preview and the PDF print job.
function escapeMarkup(value) {
  return String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function renderPaper(draft) {
  const s = draft.style;
  const font = value => '"' + value.replace(/[^\p{L}\p{N} ._-]/gu, "") + '"';
  const margins = ["top", "right", "bottom", "left"].map(k => (s.margins[k] / 20) + "pt").join(" ");
  const css = [
    "@page{size:letter;margin:" + margins + "}",
    "*{box-sizing:border-box}body{margin:0;color:#161616;background:white;font-family:" + font(s.bodyFont) + ",serif;font-size:" + s.bodySize / 2 + "pt;line-height:1.2;overflow-wrap:anywhere}",
    "h1,p,h2{margin:0}header{text-align:center;margin-bottom:5pt}h1{font-family:" + font(s.nameFont) + ";font-size:" + s.nameSize / 2 + "pt;letter-spacing:" + s.nameCharSpacing / 20 + "pt}",
    "h2{margin:8pt 0 2pt;break-after:avoid;font-family:" + font(s.headingFont) + ";font-size:" + s.headingSize / 2 + "pt;font-weight:" + (s.headingBold ? 700 : 400) + ";color:#" + (s.headingColor || "222222") + ";border-bottom:" + (s.headingBorder ? "0.6pt solid" : "none") + "}",
    "p{margin-bottom:1pt;white-space:pre-wrap}.title{font-weight:700;break-after:avoid;margin-top:3pt;font-size:" + s.entryTitleSize / 2 + "pt}.subtitle{font-style:italic}.bullet{display:flex;gap:6pt;padding-left:8pt}.bullet span{flex:none}",
    ".columns{display:flex;justify-content:space-between;gap:1em}@media screen{body{padding:" + margins + ";min-height:100vh}}"
  ].join("\n");
  const heading = draft.name?.text || "";
  const title = s.nameCaps ? heading.toUpperCase() : heading;
  const parts = ['<!doctype html><html><head><meta charset="utf-8"><title>Resume</title><style>', css,
    '</style></head><body><header><h1>', escapeMarkup(title), '</h1><p>', escapeMarkup(draft.contacts.map(r => r.text).join(" | ")), '</p></header>'];
  for (const section of draft.sections) {
    parts.push("<section><h2>", escapeMarkup(section.label), "</h2>");
    for (const item of section.rows) {
      const columns = item.text.split("\t").map(escapeMarkup);
      const bullet = item.role === "bullet" ? "<span>" + escapeMarkup(s.bulletChar) + "</span>" : "";
      parts.push('<p class="' + escapeMarkup(item.role) + (columns.length > 1 ? " columns" : "") + '">',
        bullet, columns.length === 1 ? columns[0] : columns.map(c => "<span>" + c + "</span>").join(""), "</p>");
    }
    parts.push("</section>");
  }
  return parts.join("") + "</body></html>";
}

module.exports = { renderPaper };
