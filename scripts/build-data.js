#!/usr/bin/env node
// Reads race100-videos.xlsx + data/pairs.json and writes data.js for the site.
// Usage:  npm run build      (or: node scripts/build-data.js)
'use strict';
const fs = require('fs');
const path = require('path');
const { ROOT, readVideos, clean } = require('./lib');

const PAIRS_FILE = path.join(ROOT, 'data', 'pairs.json');
const OUT_FILE = path.join(ROOT, 'data.js');
// Hero background photo: put it at assets/hero/hero.jpg (older location assets/hero.jpg still works).
const HERO_CANDIDATES = ['assets/hero/hero.jpg', 'assets/hero/hero.webp', 'assets/hero.jpg', 'assets/hero.jpeg', 'assets/hero.png', 'assets/hero.webp'];

const exists = rel => fs.existsSync(path.join(ROOT, rel));

// Thumbnail priority: path from the Excel column (relative to assets/), then assets/thumbs/NN.jpg.
function findThumb(v) {
  const candidates = [];
  if (v.thumbHint) {
    const hint = v.thumbHint.replace(/\\/g, '/').replace(/^\.?\//, '');
    candidates.push(hint.startsWith('assets/') ? hint : `assets/${hint}`);
  }
  for (const ext of ['jpg', 'jpeg', 'png', 'webp']) candidates.push(`assets/thumbs/${v.key}.${ext}`);
  return candidates.find(exists) || null;
}

function readPairs() {
  if (!fs.existsSync(PAIRS_FILE)) return [];
  let list;
  try {
    list = JSON.parse(fs.readFileSync(PAIRS_FILE, 'utf8'));
  } catch (e) {
    throw new Error(`שגיאה בקובץ data/pairs.json (JSON לא תקין): ${e.message}`);
  }
  return list
    .filter(p => p && clean(p.team))
    .map((p, i) => ({
      num: i + 1,
      team: clean(p.team),
      members: Array.isArray(p.members) ? p.members.map(clean).filter(Boolean) : [],
      youtubeId: clean(p.youtubeId),
    }));
}

// Gallery parts: data/gallery-parts.json lists photo numbers per part, e.g.
//   { "אודישנים": ["1-5"], "חלק א'": ["6-60", 72], "חלק ב'": ["61-100"] }
// Numbers are the photo file numbers (001.jpg = 1). A photo with no part appears only under "הכול".
const GALLERY_PARTS_FILE = path.join(ROOT, 'data', 'gallery-parts.json');
function readGalleryParts(warnings) {
  if (!fs.existsSync(GALLERY_PARTS_FILE)) return {};
  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(GALLERY_PARTS_FILE, 'utf8'));
  } catch (e) {
    throw new Error(`שגיאה בקובץ data/gallery-parts.json (JSON לא תקין): ${e.message}`);
  }
  const byNum = {};
  for (const [label, list] of Object.entries(raw)) {
    if (label.startsWith('_')) continue; // comment keys
    const part = /אודיש/.test(label) ? 'auditions' : /ב['׳]?\s*$/.test(label) ? 'B' : /א['׳]?\s*$/.test(label) ? 'A' : '';
    if (!part) { warnings.push(`gallery-parts.json: לא זוהה החלק "${label}"`); continue; }
    for (const entry of Array.isArray(list) ? list : []) {
      const m = String(entry).trim().match(/^(\d+)\s*(?:-\s*(\d+))?$/);
      if (!m) { warnings.push(`gallery-parts.json: ערך לא מובן "${entry}" תחת "${label}"`); continue; }
      const from = +m[1], to = m[2] ? +m[2] : from;
      for (let n = Math.min(from, to); n <= Math.max(from, to); n++) byNum[n] = part;
    }
  }
  return byNum;
}

// Gallery: every assets/gallery/thumbs/NNN.jpg that also has assets/gallery/full/NNN.jpg, in name order.
function readGallery(warnings) {
  const dir = path.join(ROOT, 'assets', 'gallery', 'thumbs');
  if (!fs.existsSync(dir)) return [];
  const parts = readGalleryParts(warnings);
  return fs.readdirSync(dir)
    .filter(f => /\.(jpe?g|png|webp)$/i.test(f) && exists(path.join('assets', 'gallery', 'full', f)))
    .sort()
    .map(f => {
      const num = parseInt(f, 10);
      return { thumb: 'assets/gallery/thumbs/' + f, full: 'assets/gallery/full/' + f, part: parts[num] || null };
    });
}

function main() {
  const videos = readVideos();
  const out = { A: [], B: [], auditions: [] };
  const warnings = [];

  for (const v of videos) {
    const item = {
      num: v.num,
      title: v.title,
      meta: v.meta,
      desc: v.desc,
      history: v.history || '',
      duration: v.duration,
      driveId: v.driveId || null,
      youtubeId: v.youtubeId || null,
      thumb: findThumb(v),
    };
    if (!v.part) warnings.push(`סרטון ${v.num}: עמודת "חלק" ריקה או לא מזוהה, שויך לחלק א'`);
    out[v.part || 'A'].push(item);
  }

  const hero = HERO_CANDIDATES.find(exists) || null;
  const pairs = readPairs();
  const gallery = readGallery(warnings);

  const data = {
    generatedAt: new Date().toISOString(),
    hero,
    partA: out.A,
    partB: out.B,
    auditions: out.auditions,
    pairs,
    gallery,
  };

  const js =
    '// קובץ זה נוצר אוטומטית על ידי scripts/build-data.js. אל תערכו אותו ידנית.\n' +
    '// לעדכון: ערכו את race100-videos.xlsx או data/pairs.json והריצו: npm run update\n' +
    'window.RACE_DATA = ' + JSON.stringify(data, null, 2) + ';\n';
  fs.writeFileSync(OUT_FILE, js, 'utf8');

  const all = [...out.A, ...out.B, ...out.auditions];
  const withId = all.filter(v => v.driveId || v.youtubeId).length;
  const withYt = all.filter(v => v.youtubeId).length;
  const withThumb = all.filter(v => v.thumb).length;
  console.log(`נכתב data.js:`);
  console.log(`  חלק א': ${out.A.length} סרטונים · חלק ב': ${out.B.length} · אודישנים: ${out.auditions.length}`);
  console.log(`  עם קישור לצפייה: ${withId}/${all.length} (מתוכם יוטיוב: ${withYt}) · עם תמונה ממוזערת: ${withThumb}/${all.length}`);
  const gp = k => gallery.filter(g => g.part === k).length;
  console.log(`  גלריה: ${gallery.length} תמונות (חלק א': ${gp('A')} · חלק ב': ${gp('B')} · אודישנים: ${gp('auditions')} · בלי שיוך: ${gp(null)})`);
  console.log(`  זוגות: ${pairs.length} · תמונת רקע: ${hero || 'אין (ישמש גרדיאנט). להוספה: assets/hero/hero.jpg'}`);
  for (const w of warnings) console.warn('  אזהרה: ' + w);
}

try {
  main();
} catch (e) {
  console.error('שגיאה: ' + e.message);
  process.exit(1);
}
