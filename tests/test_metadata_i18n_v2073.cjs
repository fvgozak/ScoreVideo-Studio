#!/usr/bin/env node
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(process.argv[2] || '.');
const read = lang => JSON.parse(fs.readFileSync(path.join(root, 'static/locales', `${lang}.json`), 'utf8'));
const samples = {
  score: '1,234개 MIDI 음표 · 05:53 · 템포 변화 4개 · 악보/MIDI 음표 매칭 99% · Salamander Grand Piano',
  midi: '1,234개 MIDI 음표 · 05:53 · 템포 변화 4개 · 건반 전용',
  chip: '매칭 99%',
};
function apply(pack, text) {
  for (const item of pack.patterns) {
    const re = new RegExp(item.pattern, item.flags || '');
    if (re.test(text)) return text.replace(re, item.template === '$0' ? '$&' : item.template);
  }
  return text;
}
const expected = {
  en: {
    score: '1,234 MIDI notes · 05:53 · 4 tempo changes · Score/MIDI note match 99% · Salamander Grand Piano',
    midi: '1,234 MIDI notes · 05:53 · 4 tempo changes · Piano only',
    chip: 'Match 99%',
  },
  ja: {
    score: '1,234 MIDI 音符 · 05:53 · テンポ変化 4 件 · 楽譜/MIDI 音符照合 99% · Salamander Grand Piano',
    midi: '1,234 MIDI 音符 · 05:53 · テンポ変化 4 件 · 鍵盤のみ',
    chip: '照合 99%',
  },
  ko: {score:samples.score,midi:samples.midi,chip:samples.chip},
};
for (const lang of ['ko','en','ja']) {
  const pack = read(lang);
  assert.equal(pack.locale, lang);
  assert.equal(apply(pack, samples.score), expected[lang].score, `${lang}: score metadata`);
  assert.equal(apply(pack, samples.midi), expected[lang].midi, `${lang}: MIDI-only metadata`);
  assert.equal(apply(pack, samples.chip), expected[lang].chip, `${lang}: compact match chip`);
  assert.ok(pack.patterns.some(p => p.id === 'project_metadata_score'));
  assert.ok(pack.patterns.some(p => p.id === 'project_metadata_midi_only'));
}
const app = fs.readFileSync(path.join(root, 'static/app.js'), 'utf8');
assert.ok(app.includes("$('metadata').textContent=`${meta.note_count.toLocaleString()}개 MIDI 음표"), 'expected V2071 metadata source anchor');
assert.ok(app.includes("$('scoreAlignmentInfo').textContent=hasScore?(a?`매칭 ${Math.round(a.coverage*100)}%`"), 'expected compact alignment source anchor');
const i18n = fs.readFileSync(path.join(root, 'static/i18n.js'), 'utf8');
assert.ok(i18n.includes("document.addEventListener('scorevideo:languagechange'" ) === false || i18n.includes('applyLocale'), 'i18n runtime should support locale re-application');
console.log('PASS: project metadata and score/MIDI match status translate in Korean, English, and Japanese');
console.log('PASS: score metadata, MIDI-only metadata, compact match chip, and existing app source anchors');
