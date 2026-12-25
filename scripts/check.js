import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { format } from "prettier";

const files = ["app", "lib", "scripts", "tests"].flatMap((directory) =>
  readdirSync(directory, { recursive: true }).map((name) =>
    join(directory, name),
  ),
);
files.push("next.config.mjs", "postcss.config.mjs");

let checked = 0;
for (const file of files) {
  if (file.endsWith(".jsx")) {
    await format(readFileSync(file, "utf8"), {
      parser: "babel",
      filepath: file,
    });
  } else if (/\.m?js$/.test(file)) {
    execFileSync(process.execPath, ["--check", file], { stdio: "inherit" });
  } else {
    continue;
  }
  checked++;
}
console.log(`Checked ${checked} JavaScript and JSX files.`);
