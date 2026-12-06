import assert from 'node:assert/strict';
import fs from 'node:fs';import path from 'node:path';import {pathToFileURL} from 'node:url';
const root=path.resolve(process.argv[2]||'.');const read=p=>fs.readFileSync(path.join(root,p),'utf8');
const m=await import(pathToFileURL(path.join(root,'static/encoder-benchmark-v207162.mjs')));
const o=m.optionsFor();assert.equal(o.width,2560);assert.equal(o.frames,120);assert.equal(o.bitrate,31000000);assert.equal(o.backlogLimit,48);assert.throws(()=>m.optionsFor({frames:100000}));assert.throws(()=>m.optionsFor({mbps:NaN}));
assert.equal(m.cases().length,8);assert.equal(m.cases(true).length,11);assert.equal(new Set(m.cases(true).map(x=>x.id)).size,11);assert.deepEqual(m.cases(true).slice(-3).map(x=>x.queueLimit),[4,8,16]);assert.equal(m.configFor(o,'prefer-software').hardwareAcceleration,'prefer-software');
let frames=0,closedFrames=0,closedEncoders=0,contexts=0;const ctx={fillRect(){},createLinearGradient(){return{addColorStop(){}}}};
globalThis.document={visibilityState:'visible',createElement(){return {width:0,height:0,getContext(){contexts++;return ctx;}}}};
globalThis.VideoFrame=class{constructor(){frames++;}close(){closedFrames++;}};
globalThis.VideoEncoder=class{static async isConfigSupported(config){return{supported:config.hardwareAcceleration!=='prefer-software',config};}constructor({output}){this.output=output;this.state='unconfigured';this.encodeQueueSize=0;}configure(){this.state='configured';}encode(){this.output({byteLength:100});}async flush(){}close(){this.state='closed';closedEncoders++;}};
const raw=m.cases()[0],r=await m.runCase(raw,o);assert.equal(r.status,'ok');assert.equal(r.submitted,120);assert.equal(r.packets,120);assert.equal(r.bytes,12000);assert.equal(frames,closedFrames);assert.equal(closedEncoders,1);assert(r.throughputFps>0);
const unsupported=await m.runCase(m.cases()[2],o);assert.equal(unsupported.status,'unsupported');assert.equal(unsupported.probe.supported,false);assert.equal(closedEncoders,1);
const aborted=new AbortController();aborted.abort();assert.equal((await m.runCase(raw,o,{signal:aborted.signal})).status,'cancelled');
const cancel=new AbortController();const cancelled=await m.runCase(raw,o,{signal:cancel.signal,progress:()=>cancel.abort()});assert.equal(cancelled.status,'cancelled');assert.equal(frames,closedFrames);assert.equal(closedEncoders,2);
const previous=VideoEncoder.isConfigSupported;VideoEncoder.isConfigSupported=()=>new Promise(()=>{});assert.equal((await m.runCase(raw,o,{timeoutMs:15})).status,'timeout');VideoEncoder.isConfigSupported=previous;
const row=(id,throughputFps)=>({id,throughputFps,status:'ok'});assert.deepEqual(m.recommendations([row('raw-flat-hw',10),row('raw-flat-default',20),row('raw-flat-sw',30),row('raw-image-hw',50),row('raw-webgl-hw',20),row('canvas-image',10),row('direct-image',20),row('raw-webgl-q8',40)],60),['encoderFloor','defaultFaster','softwareFaster','gpuTransfer','directFaster','queueCandidate']);assert(m.recommendations([row('canvas-image',10),row('direct-image',10.1)],60).includes('similar'));
const html=read('static/index.html');assert.equal(html.split('/static/encoder-benchmark-v207162.html').length,2);assert(html.includes('encoderBench207162=1'));const batch=read('static/batch-render-v20713.js');assert(batch.includes("'Engine: '+j.metrics.videoEngine"));assert(batch.includes("m.videoEngine==='direct'?'encoderSlowDirect':'encoderSlow'"));
for(const lang of ['ko','en','ja']){const l=JSON.parse(read(`static/locales/${lang}.json`)).messages;assert(l['batch20713.encoderBenchmarkLink']);assert(l['batch20713.encoderSlowDirect']);}
console.log('PASS: benchmark cases/config validation, raw mocked encoding, packet/frame accounting, cleanup, unsupported/cancel/timeout, recommendations, UI integration and locales');
