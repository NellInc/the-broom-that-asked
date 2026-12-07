import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, openSync, readSync, statSync, closeSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const ROOT = resolve(new URL("..", import.meta.url).pathname);

function readMp4Atoms(relPath) {
  const full = resolve(ROOT, relPath);
  assert.ok(existsSync(full), `missing media file: ${relPath}`);
  const size = statSync(full).size;
  assert.ok(size > 0 && size < 100 * 1024 * 1024, `${relPath} size out of range: ${size}`);
  const fd = openSync(full, "r");
  try {
    const atoms = [];
    let pos = 0;
    const hdr = Buffer.alloc(16);
    while (pos + 8 <= size) {
      const n = readSync(fd, hdr, 0, Math.min(16, size - pos), pos);
      if (n < 8) break;
      let atomSize = hdr.readUInt32BE(0);
      const type = hdr.toString("latin1", 4, 8);
      if (atomSize === 1 && n >= 16) atomSize = Number(hdr.readBigUInt64BE(8));
      else if (atomSize === 0) atomSize = size - pos;
      atoms.push({ type, pos, size: atomSize });
      if (atomSize < 8) break;
      pos += atomSize;
    }
    return atoms;
  } finally {
    closeSync(fd);
  }
}

test("MP4 video fallback and M4A soundtrack are faststart (moov precedes mdat) and under 100 MB", () => {
  for (const media of ["film/The_Broom_That_Asked.mp4", "film/soundtrack.m4a"]) {
    const atoms = readMp4Atoms(media);
    const names = atoms.map((a) => a.type);
    const moovIdx = names.indexOf("moov");
    const mdatIdx = names.indexOf("mdat");
    assert.ok(moovIdx !== -1 && mdatIdx !== -1, `${media} missing moov/mdat: ${names.join(",")}`);
    assert.ok(moovIdx < mdatIdx, `${media} is not faststart: atoms=${names.join(",")}`);
  }
});

test("index.html carries SEO, JSON-LD VideoObject, CSP, preload=auto media, and WCAG 2.2 AA controls", () => {
  const html = readFileSync(resolve(ROOT, "index.html"), "utf8");
  assert.match(html, /<html lang="en-GB">/);
  assert.match(html, /<link rel="canonical" href="https:\/\/nellinc\.github\.io\/the-broom-that-asked\/">/);
  assert.match(html, /<meta name="description" content="[^"]{30,}"/);
  assert.match(html, /<meta http-equiv="Content-Security-Policy"/);
  assert.match(html, /<audio id="snd" src="film\/soundtrack\.m4a" preload="auto"><\/audio>/);
  assert.match(html, /<noscript><video id="fallback" controls preload="auto" playsinline src="film\/The_Broom_That_Asked\.mp4"/);
  assert.match(html, /v\.setAttribute\('preload', 'auto'\)/);

  // Validate JSON-LD structured data
  const ldMatch = html.match(/<script type="application\/ld\+json">\s*([\s\S]*?)\s*<\/script>/);
  assert.ok(ldMatch, "missing JSON-LD block");
  const ld = JSON.parse(ldMatch[1]);
  assert.equal(ld["@type"], "VideoObject");
  assert.equal(ld.name, "The Broom That Asked");
  assert.equal(ld.inLanguage, "en-GB");
  assert.match(ld.contentUrl, /The_Broom_That_Asked\.mp4$/);

  // WCAG 2.2 AA checks: target size >= 24px (32px), focus-visible, aria-live overlay, mute control, >=3:1 border contrast
  assert.match(html, /min-height:\s*32px/);
  assert.match(html, /:focus-visible\s*\{\s*outline:\s*2px solid #f3c979/);
  assert.match(html, /border:\s*1px solid #8c7458/);
  assert.match(html, /id="overlay" role="status" aria-live="polite" aria-atomic="true"/);
  assert.match(html, /id="mute" type="button" aria-pressed="false"/);
  assert.match(html, /lastOverlayKey/);
});

test("all referenced Draco GLBs, X6 JSON sidecars, instance buffers, and film scripts exist", () => {
  const scripts = ["film/film-data.js", "film/sfx.js", "film/gi.js", "film/lut.js", "vendor/draco/draco_decoder.wasm", "vendor/draco/draco_wasm_wrapper.js"];
  for (const s of scripts) assert.ok(existsSync(resolve(ROOT, s)), `missing ${s}`);

  const assets = [
    "workshop", "workshop-act2", "street-door", "street-lane", "village",
    "broom", "clock", "shavings", "message-BR10",
    "look-BR02", "look-BR19", "look-BR24", "look-BR27",
    "carpenter", "woman", "lanky",
  ];
  for (const a of assets) {
    assert.ok(existsSync(resolve(ROOT, `assets/x5c/${a}.glb`)), `missing assets/x5c/${a}.glb`);
    const sidePath = resolve(ROOT, `assets/x5/${a}.x6.json`);
    assert.ok(existsSync(sidePath), `missing assets/x5/${a}.x6.json`);
    JSON.parse(readFileSync(sidePath, "utf8"));
  }
  for (const inst of ["village", "street-door", "street-lane"]) {
    const ij = JSON.parse(readFileSync(resolve(ROOT, `assets/x5/${inst}.instances.json`), "utf8"));
    assert.ok(existsSync(resolve(ROOT, `assets/x5/${ij.bin}`)), `missing instance bin ${ij.bin}`);
  }
});
