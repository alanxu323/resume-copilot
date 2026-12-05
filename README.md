# Resume Copilot

**A local-only resume workbench where every line of your resume traces back to its source.**

Import project notes, work logs or an existing resume. Resume Copilot turns them into an evidence library with citations. Tick what belongs, click any citation to check the original line, then generate a typeset resume and export DOCX or PDF. Everything runs offline; your files never leave your computer.

![Materials: import on the left, dark preview panel on the right](docs/01-materials.png)

| Evidence | Map | Resume |
| --- | --- | --- |
| ![Evidence library](docs/02-evidence.png) | ![Map of files and sections](docs/03-graph.png) | ![Resume preview and export](docs/04-resume.png) |

## Quick start

Requires Node.js 20 or newer.

```sh
npm ci
npm start
```

Open `http://127.0.0.1:3000`. The server only listens on the loopback address.

| Variable | Purpose |
| --- | --- |
| `PORT` | Port, default `3000` |
| `RESUME_DATA_DIR` | Personal workspace folder, default `.resume-workspace/`. Keep it outside the project; one folder per running server |
| `RESUME_BROWSER` | Chrome / Edge / Chromium executable used to print PDFs |
| `RESUME_CLAUDE` | Claude CLI executable for the optional AI recommendations |

Want to try it first? [test/README.md](test/README.md) has synthetic materials and acceptance steps.

## Four steps

The header holds numbered steps — **01 Materials → 02 Evidence → 03 Map → 04 Resume** — and a mode switch: **From scratch** (work notes only) or **Improve a resume** (import a DOCX resume first, then add recent notes).

1. **Materials** — drop or choose files: UTF-8 TXT, Markdown, CSV, TSV, JSON, LOG and DOCX, up to 4 MiB each. The dark preview panel shows the current export style, and you can swap in a DOCX style template there. Click **Extract evidence**.
2. **Evidence** — every item shows its section and citation (`L12` is line 12, `¶ 3` is Word paragraph 3). Filter by text or section, tick what goes into the resume, and click a citation to see the highlighted source line. Files whose content and name did not change keep your previous choices when you re-extract.
3. **Map** — circles are files, squares are resume sections, and thicker curves mean more evidence. Hover to trace connections, drag nodes to rearrange, drag the background to pan, and click a node to drill into its evidence.
4. **Resume** — preview the typeset resume and check where each line comes from. In improve mode you also see what was kept, added and left out. Download **DOCX** or **PDF**. Regenerate the draft after changing materials, selection or style.

Labelled fields are recognised, and free paragraphs and bullets are kept. This is a valid Markdown material:

```markdown
Name: Jordan Lee
Email: jordan@example.invalid

## Projects
Project: Archive Search Tool
Role: Developer
- Indexed 30 public manuals into a searchable local archive.
```

## Design

The interface follows the minimal, gallery-like direction of [pu—ente](https://minimal.gallery/pu-ente/) on [minimal.gallery](https://minimal.gallery): generous whitespace, a restrained palette and hierarchy built from type.

- **Palette** taken from pu-ente itself: greige ground `#D9D5D5`, ink `#1B1B1B`, charcoal panel `#323232`, white paper. A single vermilion accent `#B83A1F` (seen on other minimal.gallery picks such as Shapes by Hydro) marks only the current step, recommendations, source highlights, traced map edges and focus rings. Body text meets WCAG AA.
- **Type** uses system fonts only, so nothing loads from the network: Segoe UI / SF for text, a monospace face for numbers, citations and counts.
- **Layout**: one compact header row (wordmark · steps · mode), a short page title, and the work surface right below it — one primary action per page. The dark preview panel holding a white sheet echoes pu-ente's black-and-white split card.
- **Accessibility**: skip link, visible focus rings, 44px touch targets, `prefers-reduced-motion`, keyboard-operable map nodes, and shape (circle / square) as well as colour to tell node types apart. No horizontal scrolling at 375px.

## Templates, preview and export

Styles come from, in order: an uploaded DOCX template, the original resume in improve mode, or the built-in ATS profile. The workbench extracts fonts, sizes, heading colour, margins, bullets and recognisable section order; template body text is only used for preview. Output is re-typeset with those styles and suits single-column, paragraph-based resumes. Complex tables, text boxes, images and multi-column layouts need adjusting in Word.

DOCX is written with `docx`. PDF is printed by a local Chrome, Edge or Chromium from the same HTML as the preview, on US Letter pages. Page count depends on selection, font size and installed fonts; the workbench never silently drops achievements to fit one page.

## Optional AI

**Recommend highlights** on the Evidence page sends achievement IDs and text to your locally configured Claude CLI (which may reach the model service through your account). Only existing IDs are accepted, at most six, and the final choice stays with you. If the CLI is missing, fails, times out or returns unknown IDs, an offline ranking is used that favours quantified achievements.

## Data and privacy

The default workspace lives in `.resume-workspace/workspace.json` (git-ignored) and stores extracted text, styles, evidence, selections and the current draft. Writes are serialised, revision-checked and atomically replaced; stale edits from another tab get a refresh prompt.

`test/raw/`, `test/original-resume/` and `test/template/` hold only synthetic fixtures shipped with the project. Keep real materials in your own workspace folder, not in the fixtures.

## Project layout

| Path | Responsibility |
| --- | --- |
| `app/server.js` | Local HTTP server, API and export routes |
| `app/library.js` | Read files in segments, recognise fields, map evidence to source positions |
| `app/workspace.js` | Modes, imports, selection state, invalidation and persistence |
| `app/draft.js` | Build sections from selected evidence and diff against the original resume |
| `app/document/` | DOCX parsing, style extraction, Word output and browser PDF printing |
| `app/renderer/` | Front end: step navigation, materials, evidence, map, resume preview |
| `app/agent.js` | Optional highlight recommendations with offline fallback |

```sh
npm test
```

Tests cover style round-trips, DOCX parsing, template precedence, citation positions, selection state, reopening a workspace, rollback on failure and AI ID validation.

## Credits

The personal knowledge base idea is inspired by [Andrej Karpathy](https://karpathy.ai/)'s LLM Wiki. Thanks to [docx](https://github.com/dolanmiu/docx) and [JSZip](https://github.com/Stuk/jszip) for DOCX writing and Office archive reading.
