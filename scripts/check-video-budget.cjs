const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const root = path.resolve(__dirname, "..");
const MAX_FILE = 26 * 1024 * 1024;
const MAX_TOTAL = 120 * 1024 * 1024;
const MAX_AUTOPLAY = 1.25 * 1024 * 1024;
const AUTOPLAY_SRC = "/video/venture-preview.mp4";
const CLICK_GATE = /if\s*\(\s*!playing\s*\)|isVideoPopupOpen\s*&&|showPopup\s*&&/;

function walk(dir, pattern, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, pattern, out);
    else if (pattern.test(entry.name)) out.push(full);
  }
  return out;
}

function fail(messages) {
  console.error("\nVideo budget check failed:");
  for (const message of messages) console.error(`- ${message}`);
  console.error(
    "\nKeep each clip under 26 MB and the library under 120 MB. Only /video/venture-preview.mp4 may autoplay, and it must stay under 1.25 MB. Other videos load after a click.\n"
  );
  process.exit(1);
}

const errors = [];
const videos = walk(path.join(root, "public"), /\.(mp4|webm|mov)$/i);
let total = 0;
const hashes = new Map();

for (const file of videos) {
  const buf = fs.readFileSync(file);
  total += buf.length;
  const rel = path.relative(root, file).replaceAll("\\", "/");
  if (buf.length > MAX_FILE) {
    errors.push(
      `${rel} is ${(buf.length / 1024 / 1024).toFixed(2)} MB. Re-encode it under 26 MB before committing.`
    );
  }
  const hash = crypto.createHash("sha256").update(buf).digest("hex");
  if (hashes.has(hash)) {
    errors.push(`${rel} duplicates ${hashes.get(hash)}. One file was being downloaded twice.`);
  } else {
    hashes.set(hash, rel);
  }
}

if (total > MAX_TOTAL) {
  errors.push(`Video library is ${(total / 1024 / 1024).toFixed(2)} MB. Keep it under 120 MB.`);
}

for (const file of walk(path.join(root, "src"), /\.(tsx|ts|jsx|js)$/)) {
  const text = fs.readFileSync(file, "utf8");
  const rel = path.relative(root, file).replaceAll("\\", "/");
  if (/querySelector(All)?\(\s*['"]video['"]\s*\)/.test(text)) {
    errors.push(
      `${rel} selects video elements on the page. That downloaded every clip on load. Open one video after a click.`
    );
  }

  const lines = text.split(/\r?\n/);
  lines.forEach((line, index) => {
    if (!/\bautoPlay\b/.test(line)) return;
    const behind = lines.slice(Math.max(0, index - 80), index + 1).join("\n");
    if (CLICK_GATE.test(behind)) return;

    const around = lines.slice(Math.max(0, index - 8), Math.min(lines.length, index + 25)).join("\n");
    if (!/\bmuted\b/.test(around)) {
      errors.push(`${rel}:${index + 1} autoplays with sound. Mute the looping preview.`);
    }

    const sources = [...around.matchAll(/["'`](\/[^"'`]+\.mp4)["'`]/g)].map((match) => match[1]);
    if (sources.length !== 1 || sources[0] !== AUTOPLAY_SRC) {
      errors.push(
        `${rel}:${index + 1} autoplays something other than ${AUTOPLAY_SRC}. Other clips must wait for a click.`
      );
      return;
    }

    const preview = path.join(root, "public", "video", "venture-preview.mp4");
    const previewSize = fs.existsSync(preview) ? fs.statSync(preview).size : Infinity;
    if (previewSize > MAX_AUTOPLAY) {
      const label = previewSize === Infinity ? "missing" : `${(previewSize / 1024 / 1024).toFixed(2)} MB`;
      errors.push(`public/video/venture-preview.mp4 is ${label}. Keep the autoplay preview under 1.25 MB.`);
    }
  });
}

if (errors.length) fail(errors);

console.log(
  `Video budget ok: ${videos.length} files, ${(total / 1024 / 1024).toFixed(2)} MB`
);
