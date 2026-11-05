import { execFileSync } from "node:child_process";
import path from "node:path";
import { changedFiles, checkAssociation } from "./spec-guard-lib.mjs";

try {
  const args = process.argv.slice(2);
  if (args.includes("--allow-no-spec"))
    throw new Error(
      "Use a tracked openspec/exemptions/<name>.json with category, reason and exact files instead.",
    );
  execFileSync(
    process.execPath,
    [
      path.resolve("node_modules/@fission-ai/openspec/bin/openspec.js"),
      "validate",
      "--all",
      "--strict",
      "--no-interactive",
    ],
    { stdio: "inherit", env: { ...process.env, OPENSPEC_TELEMETRY: "0" } },
  );
  const errors = checkAssociation(process.cwd(), changedFiles(process.cwd(), args));
  if (errors.length) throw new Error(errors.join("\n"));
  process.stdout.write("spec-guard: OpenSpec validation and change associations passed.\n");
} catch (error) {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
}
