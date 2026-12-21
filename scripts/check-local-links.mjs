import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SKIP_DIRECTORIES = new Set([
  ".cache",
  ".git",
  ".kittify",
  "node_modules",
  "playwright-report",
  "test-results",
]);
const LINK_PATTERN = /!?\[[^\]]*\]\(\s*(?:<([^>]+)>|([^\s)]+))(?:\s+["'][^"']*["'])?\s*\)/g;
const EXTERNAL_PATTERN = /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i;

function markdownFiles(directory) {
  const files = [];

  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIP_DIRECTORIES.has(entry.name)) {
        files.push(...markdownFiles(path.join(directory, entry.name)));
      }
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith(".md")) {
      files.push(path.join(directory, entry.name));
    }
  }

  return files;
}

function linksOutsideCode(markdown) {
  let inFence = false;
  const links = [];

  for (const line of markdown.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;

    const withoutInlineCode = line.replace(/`[^`]*`/g, (match) =>
      " ".repeat(match.length),
    );

    for (const match of withoutInlineCode.matchAll(LINK_PATTERN)) {
      links.push(match[1] || match[2]);
    }
  }

  return links;
}

let checked = 0;
const failures = [];

for (const file of markdownFiles(ROOT)) {
  const markdown = readFileSync(file, "utf8");

  for (const rawTarget of linksOutsideCode(markdown)) {
    if (EXTERNAL_PATTERN.test(rawTarget)) continue;

    const target = decodeURIComponent(rawTarget.split(/[?#]/, 1)[0]);
    if (!target || target.includes("{{")) continue;

    const resolved = target.startsWith("/")
      ? path.join(ROOT, target.slice(1))
      : path.resolve(path.dirname(file), target);

    checked += 1;

    try {
      statSync(resolved);
    } catch {
      failures.push(`${path.relative(ROOT, file)} -> ${rawTarget}`);
    }
  }
}

if (failures.length > 0) {
  console.error(`Broken local Markdown links (${failures.length}):`);
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

console.log(`Local Markdown links checked: ${checked}; broken: 0`);
