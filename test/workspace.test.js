const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const { createWorkspace } = require("../app/workspace");
const { suggest } = require("../app/agent");
const { renderPaper } = require("../app/renderer/paper");
const { importSource, buildLibrary } = require("../app/library");
const { toDocx } = require("../app/document/export");
const { readParagraphs } = require("../app/document/reader");

const file = (name, text) => ({ name, data: Buffer.from(text).toString("base64") });
async function fixture(t) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "copilot-test-"));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  return { directory, workspace: createWorkspace(directory) };
}
const note = file("work.md", "# Release notes\nCompany: Example Lab\nRole: Intern\n- Fixed 12 regressions.\n- Measured latency.\n");
const profile = file("profile.md", "姓名：陈星\n邮箱：cx@example.invalid\n");

test("选用条目保留出处，预览和 DOCX 使用同一份选稿", async t => {
  const { directory, workspace } = await fixture(t);
  let s = await workspace.apply("import", { revision: 0, kind: "note", files: [profile, note] });
  s = await workspace.apply("index", s);
  const picked = s.facts.find(f => f.text === "Fixed 12 regressions.");
  assert.equal(picked.line, 4);
  const omitted = s.facts.find(f => f.text === "Measured latency.");
  s = await workspace.apply("select", { revision: s.revision, ids: s.selected.filter(id => id !== omitted.id) });
  s = await workspace.apply("compose", s);
  assert.equal(s.draft.name.text, "陈星");
  assert.equal(s.draft.sections[0].rows.find(f => f.id === picked.id).sourceId, picked.sourceId);
  const preview = renderPaper(s.draft);
  const text = (await readParagraphs(await toDocx(s.draft))).map(p => p.text).join("\n");
  for (const output of [text, preview]) { assert.match(output, /Fixed 12 regressions/); assert.doesNotMatch(output, /Measured latency/); }
  const reopened = await createWorkspace(directory).read();
  assert.deepEqual(reopened.draft, s.draft);
  s = await workspace.apply("import", { revision: s.revision, kind: "note", files: [file("new.txt", "- Tested release builds.")] });
  assert.equal(s.draft, null);
  s = await workspace.apply("index", s);
  assert.ok(!s.selected.includes(omitted.id));
});

test("原简历只参与改进模式，模板文字不能进入证据库", async t => {
  const { workspace } = await fixture(t);
  let s = await workspace.apply("mode", { revision: 0, mode: "improve" });
  await assert.rejects(workspace.apply("index", s), /original resume/);
  for (const [kind, name] of [["original","original-resume/alex-carter-resume.docx"], ["template","template/modern-template.docx"]]) {
    const bytes = await fs.readFile(path.join(__dirname, name));
    s = await workspace.apply("import", { revision: s.revision, kind, files: [file(path.basename(name), bytes)] });
  }
  s = await workspace.apply("import", { revision: s.revision, kind: "note", files: [note] });
  s = await workspace.apply("index", s);
  assert.ok(s.facts.every(f => f.sourceId !== s.sources.find(s => s.kind === "template").id));
  s = await workspace.apply("compose", s);
  assert.equal(s.draft.name.text, "ALEX CARTER");
  assert.equal(s.draft.style.bodyFont, "Arial");
  assert.ok(s.draft.changes.retained > 0 && s.draft.changes.added > 0);
  s = await workspace.apply("remove", { revision: s.revision, id: s.sources.find(s => s.kind === "template").id });
  s = await workspace.apply("compose", s);
  assert.equal(s.draft.style.bodyFont, "Cambria");
  s = await workspace.apply("mode", { revision: s.revision, mode: "scratch" });
  s = await workspace.apply("index", s);
  assert.ok(s.facts.every(f => f.sourceId === s.sources.find(s => s.kind === "note").id));
});
test("失败的批量导入和过期写入不会覆盖工作区", async t => {
  const { workspace } = await fixture(t);
  await assert.rejects(workspace.apply("import", { revision: 0, kind: "note", files: [note, file("bad.docx", "bad")] }));
  assert.deepEqual((await workspace.read()).sources, []);
  const data = { revision: 0, kind: "note", files: [note] };
  const jobs = await Promise.allSettled([workspace.apply("import", data), workspace.apply("import", data)]);
  assert.deepEqual(jobs.map(j => j.status), ["fulfilled","rejected"]);
  assert.equal(jobs[1].reason.status, 409);
  assert.equal((await workspace.read()).sources.length, 1);
});
test("AI 只能推荐现有成果编号，失败时使用离线排序", async () => {
  const facts = [{ id: "a", text: "Research assistant", role: "title" },
    { id: "b", text: "Ran tests.", role: "bullet" }, { id: "c", text: "Fixed 12 issues.", role: "bullet" }];
  assert.deepEqual(await suggest(facts, async () => ["b","b"]), { engine: "claude", ids: ["b"] });
  for (const ask of [async () => ["fabricated"], async () => { throw new Error("offline"); }]) {
    assert.deepEqual(await suggest(facts, ask), { engine: "offline", ids: ["c","b"] });
  }
});
test("续行保留起止位置并正确分组", async () => {
  const s = await importSource("note", "project.md", Buffer.from("Project: Sample\n- Built a pipeline\n  with nightly checks.\n\nSkills: SQL"));
  const facts = buildLibrary([s], "scratch");
  const bullet = facts.find(f => f.role === "bullet");
  assert.deepEqual([bullet.section,bullet.line,bullet.end,bullet.text], ["projects",2,3,"Built a pipeline with nightly checks."]);
  assert.equal(facts.at(-1).section, "skills");
});
