import { readdirSync, readFileSync } from "node:fs";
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
const SELF = fileURLToPath(import.meta.url);

const SECRET_PATTERNS = [
  {
    label: "hardcoded credential assignment",
    pattern:
      /(?:api[_-]?key|apikey|api[_-]?secret|password|passwd|pwd|token|secret[_-]?key|private[_-]?key|auth[_-]?token|access[_-]?token)\s*[:=]\s*['"][^'"]{8,}/i,
  },
  { label: "AWS access key pattern", pattern: /AKIA[0-9A-Z]{16}/ },
  {
    label: "long hardcoded token pattern",
    pattern: /(?:Bearer|token|key)\s*[:=]\s*['"][A-Za-z0-9+/]{40,}={0,2}['"]/i,
  },
];

function sourceFiles(directory) {
  const files = [];

  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIP_DIRECTORIES.has(entry.name)) {
        files.push(...sourceFiles(path.join(directory, entry.name)));
      }
    } else if (
      entry.isFile() &&
      (entry.name.endsWith(".html") ||
        entry.name.endsWith(".js") ||
        entry.name.endsWith(".mjs") ||
        entry.name.endsWith(".cjs") ||
        entry.name.endsWith(".yml") ||
        entry.name.endsWith(".yaml"))
    ) {
      files.push(path.join(directory, entry.name));
    }
  }

  return files;
}

const files = sourceFiles(ROOT);
const errors = [];
const warnings = [];

for (const file of files) {
  if (file === SELF) continue;

  const relative = path.relative(ROOT, file);
  const lines = readFileSync(file, "utf8").split(/\r?\n/);

  lines.forEach((line, index) => {
    const location = `${relative}:${index + 1}`;

    for (const { label, pattern } of SECRET_PATTERNS) {
      if (pattern.test(line)) errors.push(`${location} ${label}`);
    }

    if (/\beval\s*\(/.test(line)) {
      warnings.push(`${location} eval() requires review`);
    }
    if (/\bdocument\.write\s*\(/.test(line)) {
      warnings.push(`${location} document.write() requires review`);
    }
    if (/\.innerHTML\s*=/.test(line)) {
      warnings.push(`${location} innerHTML assignment requires sanitization review`);
    }
    if (/<a[^>]+href\s*=\s*["']https?:\/\//i.test(line) && !/\brel\s*=/.test(line)) {
      warnings.push(`${location} external anchor has no rel attribute`);
    }
    if (/(?:src|href)\s*=\s*["']http:\/\//i.test(line)) {
      warnings.push(`${location} non-HTTPS resource`);
    }
  });
}

for (const warning of warnings) console.warn(`warning: ${warning}`);

if (errors.length > 0) {
  for (const error of errors) console.error(`error: ${error}`);
  console.error(`Security scan failed with ${errors.length} potential secret(s).`);
  process.exit(1);
}

console.log(
  `Security scan passed: ${files.length} source files checked; ${warnings.length} warning(s) for review.`,
);
