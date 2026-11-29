/* ScoreMotion V2.0.5.3 — isolated, read-only melody comparison lab. */
(function(root){'use strict';
const VERSION='2.0.5.3', engines=['v1','v2a','v2b','v2c','v2d'], names=['V1 · Heuristic','V2-A · Perceptual','V2-B · Entropy','V2-C · Path','V2-D · Voices'];
const finite=Number.isFinite,clamp=(x,a,b)=>Math.max(a,Math.min(b,x)),clock=()=>root.performance?.now?.()??Date.now();
function fixture(type='alberti'){
 const notes=[],add=(beat,pitch,dur,vel,group,voice,truth)=>{const audio=beat*.5;notes.push({scoreKey:`fixture-${notes.length}`,beat,audio,endAudio:audio+dur,midi:audio,midiEnd:audio+dur,pitch,velocity:vel,groupKey:group,voiceId:voice,measure:Math.floor(beat/4)+1,truth});};
 const tune=[0,2,4,5,3,2,0,-2,1,3,6,4,2,1,-1,0];
 for(let i=0;i<32;i++){
  if(type==='solo'){add(i,60+tune[i%16],.46,82,'LH',1,'melody');continue;}
  if(type==='inner'){add(i,62+tune[i%16],.46,100,'Piano',1,'melody');add(i,48+i%3,.42,65,'Piano',1,'other');add(i,80+i%3,.09,45,'Piano',1,'other');continue;}
  if(type==='counterpoint'){add(i,72+tune[i%16],.46,86,'RH',1,'melody');add(i+.5,52+tune[(i+5)%16],.43,83,'LH',1,'melody');continue;}
  const left=type==='left'||(type==='relay'&&i>=16), melody=left?'LH':'RH',back=left?'RH':'LH';
  add(i,(left?48:72)+tune[i%16],.46,88,melody,1,'melody');
  for(let j=0;j<2;j++)add(i+j*.5,(left?72:48)+[0,7,4,7][(i*2+j)%4],.21,80,back,1,'other');
 }
 return notes.sort((a,b)=>a.audio-b.audio||a.pitch-b.pitch);
}
function analyze(input,{source='snapshot',useTruth=false}={}){
 const engine=root.ScoreMelodyHighlight;if(!engine?.analyze)throw Error('ScoreMelodyHighlight is not loaded');
 if(!Array.isArray(input)||!input.length||input.length>20000)throw Error('1–20,000 mapped notes required');
 const started=clock(), rows=[], seen=new Set();let invalid=0,duplicateKeys=0,missingEnd=0;
 for(const n of input){if(!n||!finite(n.audio)||!finite(n.pitch)||n.pitch<0||n.pitch>127){invalid++;continue;}
  const key=typeof n.scoreKey==='string'?n.scoreKey:null;if(key&&seen.has(key))duplicateKeys++;if(key)seen.add(key);
  const end=finite(n.endAudio)&&n.endAudio>=n.audio?n.endAudio:n.audio+.12;if(end!==n.endAudio)missingEnd++;
  const row={id:`n${rows.length}`,sourceKey:key,audio:n.audio,endAudio:end,pitch:n.pitch,groupKey:String(n.groupKey||`${n.hand||'staff'}:${finite(n.staffId)?n.staffId:'unknown'}`),voiceId:n.voiceId==null?null:String(n.voiceId),measure:n.measure??null,truth:useTruth&&['melody','other'].includes(n.truth)?n.truth:null,scores:{}};
  for(const k of ['beat','midi','midiEnd','velocity'])if(finite(n[k]))row[k]=n[k];rows.push(row);
 }
 if(!rows.length)throw Error('No valid mapped notes');
 const timings={};for(const algorithm of engines){const t=clock();const clones=rows.map(n=>({scoreKey:n.id,audio:n.audio,endAudio:n.endAudio,pitch:n.pitch,groupKey:n.groupKey,voiceId:n.voiceId,beat:n.beat,midi:n.midi,midiEnd:n.midiEnd,velocity:n.velocity}));
  const result=engine.analyze(clones,{enabled:true,algorithm,sensitivity:65,overrides:{}});
  if(result.total!==rows.length)throw Error(`Incomplete analysis: ${algorithm}`);
  for(const row of rows){const v=result.byKey[row.id]?.confidence;if(!finite(v)||v<0||v>1)throw Error(`Invalid score: ${algorithm}/${row.id}`);row.scores[algorithm]=v;}
  timings[algorithm]=clock()-t;
 }
 rows.sort((a,b)=>a.audio-b.audio);
 return {version:VERSION,source,coverage:{input:input.length,valid:rows.length,invalid,duplicateKeys,missingEnd},elapsedMs:clock()-started,timings,rows};
}
function summarize(model,threshold=65){threshold=clamp(finite(Number(threshold))?Number(threshold):65,30,95);const {rows}=model, metrics={},groups=new Map();let disputed=0, unanimousMelody=0,unanimousOther=0;
 const labeled=rows.filter(n=>n.truth==='melody'||n.truth==='other');
 for(const a of engines){let selected=0,tp=0,fp=0,fn=0,tn=0;for(const n of rows){const p=n.scores[a]*100>=threshold;if(p)selected++;if(n.truth==='melody'){if(p)tp++;else fn++;}else if(n.truth==='other'){if(p)fp++;else tn++;}}
  metrics[a]={selected,selectedRatio:selected/rows.length,elapsedMs:model.timings[a],evaluation:labeled.length?{tp,fp,fn,tn,precision:tp+fp?tp/(tp+fp):null,recall:tp+fn?tp/(tp+fn):null,f1:tp+fn&&2*tp+fp+fn?2*tp/(2*tp+fp+fn):null}:null};
 }
 for(const n of rows){const votes=engines.filter(a=>n.scores[a]*100>=threshold).length;if(votes===5)unanimousMelody++;else if(votes===0)unanimousOther++;else disputed++;
  const key=JSON.stringify([n.groupKey,n.voiceId]);if(!groups.has(key))groups.set(key,{groupKey:n.groupKey,voiceId:n.voiceId,notes:0,selected:Object.fromEntries(engines.map(a=>[a,0]))});const g=groups.get(key);g.notes++;for(const a of engines)if(n.scores[a]*100>=threshold)g.selected[a]++;
 }
 return {version:VERSION,source:model.source,coverage:model.coverage,threshold,elapsedMs:model.elapsedMs,labels:{total:labeled.length,melody:labeled.filter(n=>n.truth==='melody').length,other:labeled.filter(n=>n.truth==='other').length},agreement:{disputed,unanimousMelody,unanimousOther},metrics,groups:[...groups.values()]};
}
let current=null,threshold=65,host=null;
function report(){if(!current)throw Error('Analyze first');return {...summarize(current,threshold),rows:current.rows.map(n=>({...n,scores:{...n.scores}})),notes:['Uncalibrated heuristic salience, not probabilities.','Evaluation uses only explicitly labeled notes; agreement is not accuracy.','V1 uses audio time; advanced engines prefer MIDI time.','Mapped attacks only; tie continuations and unmapped written notes are not included.']};}
function save(){const b=new Blob([JSON.stringify(report(),null,2)],{type:'application/json'}),url=URL.createObjectURL(b),a=document.createElement('a');a.href=url;a.download='scoremotion-melody-v2053-report.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
function live(){const f=root.__scoreVideoDebug?.getStage?.()?.follower;if(!f?.noteTriggers?.length)throw Error('Load MusicXML and MIDI in ScoreMotion first');return f.noteTriggers;}
function open({source='live'}={}){
 if(!root.document)throw Error('Browser required');if(host)host.remove();host=document.createElement('div');host.style.cssText='position:fixed;inset:0;z-index:2147483646;background:#0009;display:grid;place-items:center;';document.body.append(host);const sh=host.attachShadow({mode:'open'});
 sh.innerHTML=`<style>:host{color-scheme:dark;font:14px system-ui;color:#e6eaf1}*{box-sizing:border-box}main{background:#171e29;border:1px solid #394556;border-radius:14px;width:min(1120px,96vw);max-height:94vh;overflow:auto;padding:20px}h2{font-size:20px;margin:0}header,.row{display:flex;gap:10px;align-items:center;flex-wrap:wrap}header{justify-content:space-between;margin-bottom:14px}p{color:#b2c0d0;font-size:12px;line-height:1.5}button,select,input{font:inherit;color:inherit;background:#273344;border:1px solid #46556a;border-radius:6px;padding:7px}button{cursor:pointer}button:hover{background:#39546b}input[type=range]{padding:0;accent-color:#6ad6ba}canvas{width:100%;height:460px;display:block;background:#101721;border-radius:8px;cursor:crosshair}table{width:100%;border-collapse:collapse;font-size:12px}th,td{padding:5px 8px;text-align:right;border-bottom:1px solid #364252}th:first-child,td:first-child{text-align:left}label{display:flex;gap:6px;align-items:center}#status{color:#9ee4d3;min-height:20px}#detail{font-size:12px;white-space:pre-wrap}#note{max-width:100%;min-width:180px}#seek{flex:1;min-width:100px}</style><main role="dialog" aria-label="Melody Analyzer Lab"><header><h2>Melody Analyzer Lab · ${VERSION}</h2><button id="close">닫기</button></header><div class="row"><select id="source"><option value="live">현재 ScoreMotion 악보</option><option value="alberti">오른손 + 분산화음</option><option value="left">왼손 선율</option><option value="inner">내성 (동일 성부)</option><option value="relay">선율 교대</option><option value="solo">독립 반복 선율</option><option value="counterpoint">두 선율 (대위법)</option></select><button id="run">5개 엔진 비교</button><button id="save">JSON 저장</button><label>기준 <input id="th" type="range" min="30" max="95" value="65"><span id="thv">65%</span></label></div><p>초록: 멜로디 후보 · 회색: 기타 · 노란 테두리: 정답 멜로디 · 보라 테두리: 정답 기타. 실제 곡은 정답 미지정으로 시작합니다. 원본 악보와 효과는 변경하지 않습니다.</p><div id="status" role="status"></div><div class="row"><button id="prev">− 12초</button><input id="seek" type="range" min="0" max="0" step=".1" value="0"><button id="next">+ 12초</button><span id="time"></span></div><canvas id="plot" width="1080" height="460"></canvas><div class="row"><select id="note" aria-label="음표 선택"></select><button id="melody">정답: 선율</button><button id="other">정답: 기타</button><button id="unknown">미지정</button></div><p id="detail"></p><table><thead><tr><th>Engine</th><th>선택 수</th><th>Precision</th><th>Recall</th><th>F1</th><th>ms</th></tr></thead><tbody id="stats"></tbody></table><p>정답이 있는 음표만 정확도 계산에 사용합니다. 합의율이나 후보 수만으로 최적 엔진을 결정하지 않습니다. 정답 수정은 이 Lab의 스냅샷에만 저장됩니다. 다시 분석하거나 Lab을 열면 이전 라벨이 초기화되므로 먼저 JSON을 저장하세요.</p></main>`;
 const $=id=>sh.getElementById(id), canvas=$('plot'),ctx=canvas.getContext('2d'),span=12, left=170,right=1067;let selected=null,hits=[];
 $('source').value=source==='live'&&!root.__scoreVideoDebug?'alberti':source; if(!$('source').value)$('source').value='alberti';$('source').querySelector('[value=live]').disabled=!root.__scoreVideoDebug;
 const pct=x=>x==null?'—':(x*100).toFixed(1)+'%';
 function detail(){const n=current?.rows.find(n=>n.id===selected);$('detail').textContent=n?`${n.id} | ${n.audio.toFixed(3)}s | pitch ${n.pitch} | ${n.groupKey} / voice ${n.voiceId??'?' } | 정답: ${n.truth??'미지정'}\n${engines.map(a=>`${a}: ${n.scores[a].toFixed(3)}`).join('  ')}`:'음표를 클릭하거나 목록에서 선택하세요.';}
 function draw(){if(!current)return;const start=Number($('seek').value),end=start+span,visible=current.rows.filter(n=>n.audio<end&&n.endAudio>=start);let lo=127,hi=0;for(const n of visible){lo=Math.min(lo,n.pitch);hi=Math.max(hi,n.pitch);}if(!visible.length){lo=48;hi=84;}const range=Math.max(12,hi-lo+2);ctx.clearRect(0,0,1080,460);hits=[];
  for(let i=0;i<5;i++){const top=i*90+10;ctx.fillStyle=i%2?'#192332':'#15202d';ctx.fillRect(0,top,1080,86);ctx.fillStyle='#dae4ee';ctx.font='13px system-ui';ctx.fillText(names[i],9,top+20);for(let j=0;j<=12;j+=2){const x=left+(right-left)*j/span;ctx.strokeStyle='#324154';ctx.beginPath();ctx.moveTo(x,top);ctx.lineTo(x,top+86);ctx.stroke();if(i===4){ctx.fillStyle='#a9b7c8';ctx.font='10px system-ui';ctx.fillText((start+j).toFixed(1),x,top+83);}}
   for(const n of visible){const x=left+clamp((n.audio-start)/span,0,1)*(right-left),x2=left+clamp((n.endAudio-start)/span,0,1)*(right-left),y=top+68-(n.pitch-lo)/range*60,w=Math.max(3,x2-x),h=4;ctx.fillStyle=n.scores[engines[i]]*100>=threshold?'#62d5b0':'#778498';ctx.fillRect(x,y,w,h);if(n.truth||selected===n.id){ctx.strokeStyle=selected===n.id?'#ffffff':n.truth==='melody'?'#f2ce69':'#bd91e8';ctx.strokeRect(x-1,y-1,w+2,h+2);}hits.push({id:n.id,x,y,w,h});}
  }$('time').textContent=`${start.toFixed(1)}–${end.toFixed(1)}s`;if(!visible.some(n=>n.id===selected))selected=null;const select=$('note');select.replaceChildren(new Option('음표 선택',''));for(const n of visible)select.add(new Option(`${n.id} · ${n.audio.toFixed(2)}s · ${n.pitch} · ${n.groupKey}/${n.voiceId??'?'}`,n.id));select.value=selected||'';detail();
 }
 function stats(){if(!current)return;const s=summarize(current,threshold);$('status').textContent=`${s.coverage.valid}개 분석 · 불일치 ${s.agreement.disputed}개 · 정답 ${s.labels.total}개 · ${s.elapsedMs.toFixed(1)}ms`;const tb=$('stats');tb.replaceChildren();for(const a of engines){const m=s.metrics[a],e=m.evaluation,tr=document.createElement('tr');for(const v of [a,m.selected,pct(e?.precision),pct(e?.recall),pct(e?.f1),m.elapsedMs.toFixed(1)]){const td=document.createElement('td');td.textContent=v;tr.append(td);}tb.append(tr);}}
 function run(){try{const type=$('source').value;current=analyze(type==='live'?live():fixture(type),{source:type,useTruth:type!=='live'});selected=null;const times=current.rows;const min=Math.min(0,times[0].audio),max=Math.max(min,...times.map(n=>n.endAudio-span));$('seek').min=min;$('seek').max=max;$('seek').value=min;stats();draw();}catch(e){current=null;selected=null;ctx.clearRect(0,0,1080,460);$('stats').replaceChildren();$('note').replaceChildren();$('detail').textContent='';$('status').textContent=e.message;}}
 $('close').onclick=()=>{host?.remove();host=null;};$('run').onclick=run;$('save').onclick=()=>{if(current)save();};$('th').value=threshold;$('thv').textContent=threshold+'%';$('th').oninput=()=>{threshold=Number($('th').value);$('thv').textContent=threshold+'%';stats();draw();};$('seek').oninput=draw;for(const [id,d] of [['prev',-12],['next',12]])$(id).onclick=()=>{$('seek').value=clamp(Number($('seek').value)+d,Number($('seek').min),Number($('seek').max));draw();};
 canvas.onclick=e=>{const r=canvas.getBoundingClientRect(),x=(e.clientX-r.left)*1080/r.width,y=(e.clientY-r.top)*460/r.height;const hit=hits.filter(h=>x>=h.x-3&&x<=h.x+h.w+3&&Math.abs(y-h.y-2)<=6).sort((a,b)=>Math.abs(y-a.y-2)-Math.abs(y-b.y-2))[0];if(hit){selected=hit.id;draw();}};$('note').onchange=()=>{selected=$('note').value;draw();};for(const [id,truth] of [['melody','melody'],['other','other'],['unknown',null]])$(id).onclick=()=>{const n=current?.rows.find(n=>n.id===selected);if(n){n.truth=truth;stats();draw();}};
 // Keep editor keyboard shortcuts from firing on controls in this overlay.
 for(const event of ['keydown','keyup','keypress'])sh.addEventListener(event,e=>e.stopPropagation());run();return host;
}
root.ScoreMelodyLabV2053={version:VERSION,engines:engines.slice(),fixture,analyze,summarize,open,report,save,compareLive(){host?.remove();host=null;current=analyze(live(),{source:'live'});return report();},close(){host?.remove();host=null;}};
})(typeof window!=='undefined'?window:globalThis);
