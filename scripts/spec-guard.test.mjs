import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { changedFiles, checkAssociation } from "./spec-guard-lib.mjs";

function fixture(t) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "spec-guard-"));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  const write = (f, value) => {
    fs.mkdirSync(path.dirname(path.join(cwd, f)), { recursive: true });
    fs.writeFileSync(path.join(cwd, f), value);
  };
  return { cwd, write };
}
const business = "backend-node/app/service/scene.ts";
function change(write, archived = false) {
  const dir = `openspec/changes/${archived ? "archive/2026-11-05-" : ""}example`;
  for (const file of ["proposal.md", "design.md", "validation.md"])
    write(`${dir}/${file}`, "Evidence");
  write(`${dir}/tasks.md`, "- [x] Verified");
  write(`${dir}/specs/video/spec.md`, "delta");
  write("openspec/specs/video/spec.md", "current");
  const impact = `${dir}/impact.json`;
  write(
    impact,
    JSON.stringify({ files: [business], capabilities: ["video"], reason: "Video behavior" }),
  );
  return impact;
}
test("unrelated spec updates do not cover business changes", (t) => {
  const { cwd } = fixture(t);
  assert.equal(checkAssociation(cwd, [business, "openspec/specs/unrelated/spec.md"]).length, 1);
});
test("active and archived changes cover exact changed paths", (t) => {
  const { cwd, write } = fixture(t);
  for (const archived of [false, true])
    assert.deepEqual(checkAssociation(cwd, [business, change(write, archived)]), []);
});
test("archive rejects incomplete tasks and missing evidence", (t) => {
  const { cwd, write } = fixture(t);
  const impact = change(write, true);
  write(`${path.dirname(impact)}/tasks.md`, "- [ ] pending");
  assert.match(checkAssociation(cwd, [business, impact]).join(), /complete/);
  write(`${path.dirname(impact)}/tasks.md`, "- [x] done");
  fs.unlinkSync(path.join(cwd, path.dirname(impact), "validation.md"));
  assert.equal(checkAssociation(cwd, [business, impact]).length, 2);
});
test("exemptions require category, reason and exact paths", (t) => {
  const { cwd, write } = fixture(t);
  const f = "openspec/exemptions/layout.json";
  write(
    f,
    JSON.stringify({
      files: [business],
      category: "refactor",
      reason: "Extract helper, preserve behavior",
    }),
  );
  assert.deepEqual(checkAssociation(cwd, [business, f]), []);
  write(f, JSON.stringify({ files: [business], category: "refactor", reason: "" }));
  assert.equal(checkAssociation(cwd, [business, f]).length, 2);
});
test("working tree includes staged, unstaged, untracked, deletions and rename sides", (t) => {
  const { cwd, write } = fixture(t);
  const git = (...args) => execFileSync("git", args, { cwd, encoding: "utf8" });
  git("init", "-q");
  git("config", "user.email", "test@example.com");
  git("config", "user.name", "Test");
  for (const f of ["staged", "unstaged", "deleted", "old"]) write(f, "original");
  git("add", ".");
  git("commit", "-qm", "baseline");
  write("staged", "new");
  git("add", "staged");
  write("unstaged", "new");
  write("untracked", "new");
  fs.unlinkSync(path.join(cwd, "deleted"));
  git("mv", "old", "renamed");
  assert.deepEqual(changedFiles(cwd, ["--working-tree"]).sort(), [
    "deleted",
    "old",
    "renamed",
    "staged",
    "unstaged",
    "untracked",
  ]);
  assert.deepEqual(changedFiles(cwd, []).sort(), ["old", "renamed", "staged"]);
  git("add", ".");
  git("commit", "-qm", "changes");
  assert.deepEqual(changedFiles(cwd, ["--base", "HEAD~1"]).sort(), [
    "deleted",
    "old",
    "renamed",
    "staged",
    "unstaged",
    "untracked",
  ]);
});

test("deleted association does not invalidate a newly archived replacement", (t) => {
  const { cwd, write } = fixture(t);
  const impact = change(write, true);
  assert.deepEqual(
    checkAssociation(cwd, [business, "openspec/changes/example/impact.json", impact]),
    [],
  );
});
test("missing capability delta and malformed JSON fail", (t) => {
  const { cwd, write } = fixture(t);
  const impact = change(write);
  fs.unlinkSync(path.join(cwd, path.dirname(impact), "specs/video/spec.md"));
  assert.match(checkAssociation(cwd, [business, impact]).join(), /missing delta/);
  write(impact, "{");
  assert.equal(checkAssociation(cwd, [business, impact]).length, 2);
});
test("initial CI tree base is supported", (t) => {
  const { cwd, write } = fixture(t);
  const git = (...args) => execFileSync("git", args, { cwd, encoding: "utf8" });
  git("init", "-q");
  git("config", "user.email", "test@example.com");
  git("config", "user.name", "Test");
  write("first", "new");
  git("add", ".");
  git("commit", "-qm", "first");
  const emptyTree = execFileSync("git", ["hash-object", "-t", "tree", "--stdin"], {
    cwd,
    input: "",
    encoding: "utf8",
  }).trim();
  assert.deepEqual(changedFiles(cwd, ["--base", emptyTree]), ["first"]);
});

test("CLI returns failure for uncovered code and success for a reasoned exemption", (t) => {
  const { cwd, write } = fixture(t);
  const root = process.cwd();
  fs.symlinkSync(path.join(root, "node_modules"), path.join(cwd, "node_modules"), "dir");
  write(".gitignore", "node_modules/\n");
  write(
    "openspec/specs/example/spec.md",
    "# Example\n\n## Purpose\n\nThis capability verifies that repository change associations fail and succeed through the real command line entry point.\n\n## Requirements\n\n### Requirement: Example\n\nThe system SHALL check associations.\n\n#### Scenario: Example\n\n- **WHEN** code changes\n- **THEN** require association\n",
  );
  const git = (...args) => execFileSync("git", args, { cwd, encoding: "utf8" });
  git("init", "-q");
  git("config", "user.email", "test@example.com");
  git("config", "user.name", "Test");
  git("add", ".");
  git("commit", "-qm", "baseline");
  write(business, "changed");
  const run = () =>
    execFileSync(
      process.execPath,
      [path.join(root, "scripts/check-spec-guard.mjs"), "--working-tree"],
      { cwd, encoding: "utf8", stdio: "pipe" },
    );
  assert.throws(run, (error) => error.status === 1 && error.stderr.includes("No change"));
  write(
    "openspec/exemptions/example.json",
    JSON.stringify({ files: [business], category: "refactor", reason: "No behavior change" }),
  );
  assert.match(run(), /associations passed/);
});
