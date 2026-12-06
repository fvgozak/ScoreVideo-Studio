const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=process.argv[2]||'.',read=f=>fs.readFileSync(path.join(root,f),'utf8');
const source=read('static/pixi-fx.js'),vendor=read('static/vendor/pixi-8.23.0.min.mjs');
assert(!/\buColor\b/.test(source),'glow must not use reserved Mesh uColor');
assert.match(vendor,/uColor:\{value:new Float32Array\(\[1,1,1,1\]\),type:"vec4<f32>"\}/);
assert.match(vendor,/i\.groups\[101\]=t\.localUniformsBindGroup/);
// Evaluate the real shader factory with a mock Shader.from to inspect resource wiring.
const ctx={};vm.createContext(ctx);vm.runInContext(source.replace('root.ScorePixiFx={Layer,','root.ScorePixiFx={makeShader,Layer,'),ctx);
const shader=ctx.ScorePixiFx.makeShader({Shader:{from:x=>x}});
const rgb=shader.resources.glowUniforms.uScoreMotionGlowRGB;
assert.equal(rgb.type,'vec3<f32>');assert.equal(rgb.value.length,3);
assert.match(shader.gl.fragment,/uniform vec3 uScoreMotionGlowRGB;/);
assert.equal((shader.gl.fragment.match(/\buScoreMotionGlowRGB\b/g)||[]).length,5);
assert.match(source,/u\.uScoreMotionGlowRGB=\[1,1,1\]/);assert.match(source,/u\.uScoreMotionGlowRGB=\[\(\(rgb>>16\)/);
for(const name of ['index','render'])assert.equal((read(`static/${name}.html`).match(/\/static\/pixi-fx\.js\?v=scoreparticles1-uniformfix1"/g)||[]).length,1);
console.log('PASS: Pixi reserved vec4 uColor isolated from glow vec3 RGB; GLSL/resource/update wiring; preview/export cache revision');
