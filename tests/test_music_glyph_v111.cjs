const assert=require('node:assert/strict'),path=require('node:path');
const api=require(path.resolve(process.argv[2]||'static/music-glyph-v11.js'));
const glyphs=t=>api.tokenize(t).filter(p=>p.glyph).map(p=>p.glyph);
const text='Andante fluido (\ueca5\uecb7\u00a0= 68)';
assert.deepEqual(api.tokenize(text),[{text:'Andante fluido ('},{glyph:'quarter'},{glyph:'dot'},{text:'\u00a0= 68)'}]);
assert.deepEqual(glyphs('\ueca2\ueca3\ueca5\ueca7\ueca9\uecab\uecad\uecaf = 60'),['whole','half','quarter','eighth','16th','32nd','64th','128th']);
assert.deepEqual(glyphs('\ueca5\uecb7\uecb7 = 68'),['quarter','dot','dot']);
assert.deepEqual(glyphs('♩· = 68'),['quarter','dot']);
assert.deepEqual(glyphs('\ue1d5\ue1e7 = 68'),['quarter','dot']);
assert.deepEqual(glyphs('□□ = 68'),[]);
assert.deepEqual(glyphs('\ueca6 = 68'),[]); // down stems intentionally not substituted
assert.equal(api.report().version,'1.1.1');
console.log('PASS: SMuFL metronome aliases, exact reported label, legacy glyphs, no tofu substitution');
