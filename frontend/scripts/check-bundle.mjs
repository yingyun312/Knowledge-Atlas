import { readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const MAX_JS_BYTES = 500 * 1024;
const FRONTEND_DIR = resolve(fileURLToPath(new URL('..', import.meta.url)));
const DIST_DIR = join(FRONTEND_DIR, 'dist');

const FORBIDDEN_PATTERNS = [
  { name: 'ZHIHU_ACCESS_SECRET identifier', regex: /\bZHIHU_ACCESS_SECRET\b/ },
  { name: 'LLM_API_KEY identifier', regex: /\bLLM_API_KEY\b/ },
  { name: 'PEM private key header', regex: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
  { name: 'OpenAI-style sk- secret token', regex: /\bsk-(?:proj-)?[A-Za-z0-9_-]{20,}\b/ },
];

function collectFiles(dir) {
  const results = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFiles(full));
    } else if (entry.isFile()) {
      results.push(full);
    }
  }
  return results;
}

let files;
try {
  files = collectFiles(DIST_DIR);
} catch (err) {
  console.error(`[check-bundle] ERROR: dist/ not found at ${DIST_DIR}. Run "npm run build" first.`);
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
}

const indexPath = join(DIST_DIR, 'index.html');
let indexHtml;
try {
  indexHtml = readFileSync(indexPath, 'utf8');
} catch {
  console.error(`[check-bundle] ERROR: missing ${indexPath}`);
  process.exit(1);
}

if (!indexHtml.includes('data:image/svg+xml')) {
  console.error('[check-bundle] ERROR: dist/index.html is missing the inline SVG favicon.');
  process.exit(1);
}

let maxJsBytes = 0;
let maxJsName = '';
let textFilesScanned = 0;
const failures = [];

for (const file of files) {
  const ext = extname(file).toLowerCase();
  const rel = file.slice(DIST_DIR.length + 1).replace(/\\/g, '/');
  const size = statSync(file).size;

  if (ext === '.js') {
    if (size > maxJsBytes) {
      maxJsBytes = size;
      maxJsName = rel;
    }
    if (size > MAX_JS_BYTES) {
      failures.push(`JS chunk "${rel}" exceeds 500 KiB (${(size / 1024).toFixed(2)} KiB)`);
    }
  }

  if (ext === '.js' || ext === '.css' || ext === '.html') {
    textFilesScanned += 1;
    const content = readFileSync(file, 'utf8');
    for (const rule of FORBIDDEN_PATTERNS) {
      if (rule.regex.test(content)) {
        failures.push(`Potential secret pattern (${rule.name}) found in "${rel}"`);
      }
    }
  }
}

if (failures.length > 0) {
  for (const msg of failures) {
    console.error(`[check-bundle] FAIL: ${msg}`);
  }
  process.exit(1);
}

console.log(
  `[check-bundle] PASS: scanned ${textFilesScanned} built files (total ${files.length}), ` +
    `largest JS chunk "${maxJsName}" = ${(maxJsBytes / 1024).toFixed(2)} KiB (<= 500 KiB), ` +
    'inline SVG favicon present, 0 forbidden secret markers.',
);
