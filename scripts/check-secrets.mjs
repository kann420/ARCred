import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const root = process.cwd();
const ignored = new Set(["node_modules", ".next", "dist", "out", "cache", "broadcast", ".git", "output"]);
const filePatterns = [/\.env$/i];
const secretPatterns = [
  {
    name: "private key assignment",
    pattern: /(PRIVATE_KEY|MNEMONIC|API_KEY|KIT_KEY|SECRET)\s*=\s*["']?(?!$|0x0{64}|<|your-|replace-|placeholder)/i,
  },
  {
    name: "raw private key",
    pattern: /0x[a-fA-F0-9]{64}/,
    allow: /0x0{64}|a11ce|b0b|arcred-risk-signer|privateKey/,
  },
];

const findings = [];

walk(root);

for (const finding of findings) {
  console.error(`${finding.file}: ${finding.reason}`);
}

if (findings.length > 0) {
  process.exit(1);
}

console.log("No obvious committed secret patterns found.");

function walk(dir) {
  for (const entry of readdirSync(dir)) {
    if (ignored.has(entry)) {
      continue;
    }

    const path = join(dir, entry);
    const stat = statSync(path);

    if (stat.isDirectory()) {
      walk(path);
      continue;
    }

    if (!isTextCandidate(path)) {
      continue;
    }

    const rel = relative(root, path);
    if (rel.endsWith(".env.example")) {
      continue;
    }

    const content = readFileSync(path, "utf8");

    for (const pattern of filePatterns) {
      if (pattern.test(path) && !path.endsWith(".env.example")) {
        findings.push({ file: rel, reason: "env file should not be committed" });
      }
    }

    for (const { name, pattern, allow } of secretPatterns) {
      if (name === "raw private key" && rel.endsWith(".sol")) {
        continue;
      }
      if (pattern.test(content) && !(allow && allow.test(content))) {
        findings.push({ file: rel, reason: name });
      }
    }
  }
}

function isTextCandidate(path) {
  return /\.(cjs|css|html|js|json|md|mjs|sol|toml|ts|tsx|txt|yaml|yml|example)$/i.test(path);
}
