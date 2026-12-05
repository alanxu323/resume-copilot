# Synthetic fixtures and acceptance checks

The candidate, roles and achievements in this folder are synthetic test fixtures from the original project. Import them into a running workbench to try it out. Point `RESUME_DATA_DIR` at a fresh temporary folder to keep testing separate from your own resume.

| Scenario | Steps | Expected result |
| --- | --- | --- |
| From scratch | Import `raw/candidate-profile.md` and `raw/backend-internship.md`, then extract evidence | Searching "webhook" finds the 38% achievement. Clicking its citation highlights the source line |
| Adjust the draft | Untick one achievement, generate the draft, download DOCX and PDF | Both exports keep the selected achievements and drop the unticked one. Default font is Times New Roman |
| Improve a resume | Switch mode, import `original-resume/alex-carter-resume.docx`, keep the internship notes | The original resume is cited by paragraph. After reviewing overlapping education, the draft shows added and left-out lines. Cambria is kept by default |
| Style template | On **01 Materials**, use *Change template* in the preview panel to load `template/modern-template.docx`, then regenerate and download | Font switches to Arial; headings and bullets follow the template. Template placeholder text never enters the resume |
| Offline | After installing dependencies, run the flows above without network | Extraction, filtering, drafting, preview and DOCX download all work. PDF also needs a local Chromium-based browser |

`npm test` checks the pipeline in a temporary folder. To regenerate the two synthetic Word fixtures, run `node test/generate-mock-files.js`.
