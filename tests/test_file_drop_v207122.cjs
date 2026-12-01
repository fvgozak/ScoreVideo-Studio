const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=process.argv[2]||'.';
require(path.resolve(root,'static/file-drop-v207122.js'));
const D=globalThis.ScoreFileDropV207122;
const file=(name,type='',bytes=1)=>new File([new Uint8Array(bytes)],name,{type});
for(const [role,exts] of Object.entries({score:['xml','musicxml','mxl'],midi:['mid','midi'],audio:['wav','mp3','m4a','aac','flac','ogg'],background:['png','jpg','jpeg','webp'],palette_source:['png','jpg','jpeg','webp'],archive:['scoremotion'],preset:['json']})){
 for(const ext of exts){const f=file('Track.'+ext.toUpperCase());assert(D.inspect(role,[f]).file,role+ext);assert(D.accept(role).includes('.'+ext));}
 assert.equal(D.inspect(role,[file('bad.exe')]).error,'unsupported');
 assert.equal(D.inspect(role,[]).error,'single');
 assert.equal(D.inspect(role,[file('x.'+exts[0]),file('y.'+exts[0])]).error,'single');
 assert.equal(D.inspect(role,[file('x.'+exts[0],'',0)]).error,'empty');
}
assert.equal(D.inspect('midi',[{name:'big.mid',size:20*1024*1024+1}]).error,'size');
assert.equal(D.inspect('score',[{name:'big.mxl',size:50*1024*1024+1}]).error,'size');
assert.equal(D.inspect('audio',[{name:'big.wav',size:250*1024*1024+1}]).error,'size');
assert.equal(D.inspect('archive',[{name:'big.scoremotion',size:1025*1024*1024+1}]).error,'size');
assert.equal(D.inspect('preset',[{name:'big.json',size:65537}]).error,'size');
assert.equal(D.inspect('background',[file('x.png','image/jpeg')]).error,'unsupported');
assert.equal(D.inspect('background',[file('x.png','')]).file.type,'image/png');
assert.equal(D.inspect('palette_source',[file('x.jpg','application/octet-stream')]).file.type,'image/jpeg');
assert.equal(D.inspect('archive',[file('x.zip','application/zip')]).error,'unsupported');
assert.equal(D.inspect('audio',[file('x.mp4','video/mp4')]).error,'unsupported');
const html=fs.readFileSync(path.resolve(root,'static/index.html'),'utf8');
const ids=[...html.matchAll(/<input\b[^>]*>/g)].map(m=>m[0]).filter(s=>/type="file"/.test(s)).map(s=>s.match(/id="([^"]+)"/)[1]);
assert.equal(ids.length,9);assert(ids.includes('batchFiles20713'));for(const id of ids.filter(id=>id!=='batchFiles20713'))assert(html.includes('data-file-drop="'+id+'"'),'unmapped input '+id);
assert(html.indexOf('file-drop-v207122.js')<html.indexOf('/static/app.js?'));
console.log('PASS: all 8 editor file inputs plus batch input, extension/size/MIME/multiple-file checks, native handler routing');
