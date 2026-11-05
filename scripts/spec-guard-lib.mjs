import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

export function changedFiles(cwd, args) {
  const baseIndex = args.indexOf("--base");
  if (baseIndex >= 0 && !args[baseIndex + 1]) throw new Error("--base requires a revision");
  const diff =
    baseIndex >= 0
      ? [
          "diff",
          "--name-only",
          "--no-renames",
          "-z",
          ...(execFileSync("git", ["cat-file", "-t", args[baseIndex + 1]], {
            cwd,
            encoding: "utf8",
          }).trim() === "tree"
            ? [args[baseIndex + 1], "HEAD"]
            : [`${args[baseIndex + 1]}...HEAD`]),
        ]
      : args.includes("--working-tree")
        ? ["diff", "HEAD", "--name-only", "--no-renames", "-z"]
        : ["diff", "--cached", "--name-only", "--no-renames", "-z"];
  const git = (a) => execFileSync("git", a, { cwd, encoding: "utf8" }).split("\0").filter(Boolean);
  return [
    ...new Set([
      ...git(diff),
      ...(args.includes("--working-tree")
        ? git(["ls-files", "--others", "--exclude-standard", "-z"])
        : []),
    ]),
  ];
}

export function isBusiness(file) {
  return (
    /^(storyboard-app\/src\/|backend-node\/(app|config)\/)/.test(file) &&
    !/\.(test|spec)\.[^/]+$/.test(file)
  );
}

export function checkAssociation(cwd, changed) {
  const needed = changed.filter(isBusiness);
  const covered = new Set();
  const errors = [];
  for (const file of changed.filter(
    (f) =>
      /^openspec\/changes\/(?:archive\/[^/]+|[^/]+)\/impact\.json$/.test(f) ||
      /^openspec\/exemptions\/[^/]+\.json$/.test(f),
  )) {
    if (!fs.existsSync(path.join(cwd, file))) continue;
    try {
      const record = JSON.parse(fs.readFileSync(path.join(cwd, file), "utf8"));
      if (
        !Array.isArray(record.files) ||
        !record.files.length ||
        record.files.some(
          (f) =>
            typeof f !== "string" || f.includes("*") || f.includes("..") || !changed.includes(f),
        )
      )
        throw new Error("files must list exact paths in this diff, without globs");
      if (!record.reason?.trim()) throw new Error("reason is required");
      if (file.includes("/exemptions/")) {
        if (!["style", "copy", "tests", "refactor"].includes(record.category))
          throw new Error("invalid exemption category");
      } else {
        const dir = path.dirname(path.join(cwd, file));
        for (const artifact of ["proposal.md", "design.md", "tasks.md"]) {
          if (!fs.readFileSync(path.join(dir, artifact), "utf8").trim())
            throw new Error(`missing ${artifact}`);
        }
        if (!Array.isArray(record.capabilities) || !record.capabilities.length)
          throw new Error("capabilities are required");
        for (const cap of record.capabilities) {
          if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(cap)) throw new Error("invalid capability name");
          const delta = path.join(dir, "specs", cap, "spec.md");
          if (!fs.existsSync(delta)) throw new Error(`missing delta for ${cap}`);
          if (
            file.includes("/archive/") &&
            !fs.existsSync(path.join(cwd, "openspec/specs", cap, "spec.md"))
          )
            throw new Error(`missing synchronized spec ${cap}`);
        }
        if (file.includes("/archive/")) {
          const tasks = fs.readFileSync(path.join(dir, "tasks.md"), "utf8");
          if (!/- \[x\]/i.test(tasks) || /- \[ \]/.test(tasks))
            throw new Error("archived tasks must all be complete");
          if (!fs.readFileSync(path.join(dir, "validation.md"), "utf8").trim())
            throw new Error("validation evidence required");
        }
      }
      record.files.forEach((f) => covered.add(f));
    } catch (error) {
      errors.push(`${file}: ${error.message}`);
    }
  }
  needed
    .filter((f) => !covered.has(f))
    .forEach((f) => errors.push(`No change or reasoned exemption covers ${f}`));
  return errors;
}
