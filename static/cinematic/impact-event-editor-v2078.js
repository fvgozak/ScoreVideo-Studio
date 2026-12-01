/* Editor-only view. Saved event data uses the shared impact engine in preview/export. */
(function(root){'use strict';
 const $=id=>document.getElementById(id),PAGE=80,LIMIT=5000;
 let sync=()=>{};
 const pitchName=p=>['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'][p%12]+(Math.floor(p/12)-1);
 const time=t=>Math.floor(t/60)+':'+(t%60).toFixed(2).padStart(5,'0');
 function mount(opts){
  const host=$('impactEventEditorV2078'),panel=$('impactEventPanelV2078'),store=$('impactEventsV2078');if(!host||!store)return;
  const engine=root.ScoreImpactShakeV20531;
  const tr=(k,v={})=>root.ScoreI18n?.t('impact2078.'+k,v)||k;
  let selected='',page=0,owner=null,near=[],candidate='',signature='',jumpToSelected=false;
  const read=()=>engine.normalizeEdits(store.value);
  const label=e=>tr('event',{measure:e.measure??'—',note:pitchName(e.pitch)});
  function node(tag,text,cls,parent=host){const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;parent.append(n);return n;}
  function button(parent,text,fn,disabled=false,cls='secondary-button'){const n=node('button',text,cls,parent);n.type='button';n.disabled=disabled;n.addEventListener('click',()=>{if(!opts.blocked())fn();});return n;}
  function row(parent=host){return node('div',null,'impact2078-row',parent);}
  function input(parent,title,value,min,max,step,onChange){const wrap=node('label',null,'impact2078-input',parent);node('span',title,null,wrap);const field=node('input',null,null,wrap);field.type='number';field.min=min;field.max=max;field.step=step;field.value=String(value);field.addEventListener('change',()=>{if(opts.blocked()||field.value==='')return;const n=Number(field.value);if(Number.isFinite(n))onChange(Math.max(min,Math.min(max,n)));});return field;}
  function select(parent,title,options,value,onChange){const wrap=node('label',null,'impact2078-input',parent);node('span',title,null,wrap);const field=node('select',null,null,wrap);for(const [v,l] of options){const o=node('option',l,null,field);o.value=v;}field.value=value;field.addEventListener('change',()=>{if(!opts.blocked())onChange(field.value);});return field;}
  function ready(){const stage=opts.getStage();return !opts.blocked()&&stage?.settings?.autoImpact===true&&$('cameraAutoImpactV20531').checked&&(stage.settings.impactSettings?.eventEdits||'')===store.value;}
  function save(data){if(!ready())return;if(Object.keys(data.edits).length>LIMIT||Object.keys(data.manual).length>LIMIT){signature='';node('small',tr('limit'),'impact2078-status');return;}store.value=JSON.stringify(data);signature='';opts.commit();sync();}
  function patch(id,source,values){const d=read(),kind=source==='added'?'manual':'edits';const e={...d[kind][id],...values};for(const k of Object.keys(e))if(e[k]===undefined||e[k]===false)delete e[k];if(Object.keys(e).length||kind==='manual')d[kind][id]=e;else delete d[kind][id];save(d);}
  function choose(e){selected=e.id;near=[];candidate='';opts.pause();opts.seek(e.baseTime??e.time);signature='';sync();}
  function render(){
   const stage=opts.getStage();if(owner!==stage){owner=stage;selected='';page=0;near=[];candidate='';signature='';}
   if(!panel.open){signature='';return;}
   const enabled=Boolean(stage?.settings?.autoImpact&&$('cameraAutoImpactV20531').checked),ok=ready();
   const data=enabled?engine.editor(stage):{events:[],editCount:0,unmatched:0};
   const items=data.events;const pages=Math.max(1,Math.ceil(items.length/PAGE));page=Math.max(0,Math.min(page,pages-1));
   const active=items.find(e=>e.id===selected);if(!active&&ok)selected='';if(active&&jumpToSelected&&ok){page=Math.floor(items.indexOf(active)/PAGE);jumpToSelected=false;}
   const lang=root.ScoreI18n?.locale||'ko';const next=JSON.stringify([lang,enabled,ok,store.value,stage?.settings?.impactSettings?.style,page,selected,items,near,candidate]);if(signature===next)return;signature=next;
   host.replaceChildren();
   if(!enabled){node('small',tr('off'));return;}
   if(!ok){node('small',tr('pending'));return;}
   const activeCount=items.filter(e=>!e.disabled&&!e.suppressed&&e.strength>0).length;
   node('small',tr('count',{active:activeCount,total:items.length}));
   if(data.unmatched)node('small',tr('unmatched',{count:data.unmatched}));
   if(!items.length)node('small',tr('empty'));
   const chips=node('div',null,'camera-point-list impact2078-chips');
   for(const e of items.slice(page*PAGE,(page+1)*PAGE)){
    const b=button(chips,(e.source==='added'?'+ ':'✦ ')+label(e),()=>choose(e),false,'camera-point-item'+(e.id===selected?' selected':'')+(e.disabled||e.suppressed||!e.strength?' impact2078-excluded':''));
    b.title=time(e.baseTime)+' · Velocity '+e.velocity+(e.disabled?' · '+tr('excluded'):e.suppressed?' · '+tr('suppressed'):'');b.setAttribute('aria-pressed',String(e.id===selected));
   }
   if(pages>1){const nav=row();button(nav,'‹',()=>{page--;signature='';sync();},page===0);node('small',`${page+1} / ${pages}`,null,nav);button(nav,'›',()=>{page++;signature='';sync();},page+1>=pages);}
   button(host,tr('nearby'),()=>{opts.pause();near=engine.nearby(stage,opts.getTime());candidate=near[0]?.id||'none';signature='';sync();});
   if(near.length){const wrap=row();const pick=node('select',null,null,wrap);for(const n of near){const o=node('option',label(n)+' · '+time(n.time),null,pick);o.value=n.id;}pick.value=candidate;pick.addEventListener('change',()=>{candidate=pick.value;});button(wrap,tr('add'),()=>{const n=near.find(n=>n.id===candidate);if(!n)return;const existing=items.find(e=>e.id===n.id);near=[];candidate='';selected=n.id;if(existing){page=Math.floor(items.indexOf(existing)/PAGE);if(existing.disabled)patch(existing.id,existing.source,{disabled:undefined});else choose(existing);return;}const d=read();delete d.edits[n.id];d.manual[n.id]={strength:1};jumpToSelected=true;save(d);});}
   else if(candidate==='none')node('small',tr('noNearby'));
   if(active){
    const detail=node('div',null,'impact2078-detail');node('strong',label(active),null,detail);node('small',time(active.baseTime)+' · Velocity '+active.velocity,null,detail);
    if(active.suppressed)node('small',tr('suppressed'),null,detail);
    const action=row(detail);button(action,tr(active.disabled?'enable':'remove'),()=>patch(active.id,active.source,{disabled:active.disabled?undefined:true}));
    if(active.source==='added')button(action,tr('deleteAdded'),()=>{const d=read();delete d.manual[active.id];delete d.edits[active.id];selected='';save(d);});
    if(!active.disabled){
     const style=active.style||stage.settings.impactSettings?.style||'heavy';
     const styles=[['',tr('inherit')],...['soft','heavy','earthquake'].map(v=>[v,v[0].toUpperCase()+v.slice(1)])];
     select(detail,tr('style'),styles,active.style||'',v=>patch(active.id,active.source,{style:v||undefined}));
     input(detail,tr('strength'),Math.round(active.strength*100),0,100,1,v=>patch(active.id,active.source,{strength:v/100}));
     input(detail,tr('duration'),active.duration??engine.styles[style].duration,.1,2.5,.05,v=>patch(active.id,active.source,{duration:v}));
     input(detail,tr('offset'),Math.round((active.time-active.baseTime)*1000),-250,250,10,v=>patch(active.id,active.source,{offset:v/1000}));
    }
    button(detail,tr('reset'),()=>{const d=read();delete d.edits[active.id];if(active.source==='added')d.manual[active.id]={};save(d);});
   }
   if(data.editCount)button(host,tr('clear'),()=>{if(root.confirm(tr('confirmClear'))){selected='';near=[];candidate='';save({version:1,edits:{},manual:{}});}});
  }
  sync=render;panel.addEventListener('toggle',render);document.addEventListener('scorevideo:languagechange',()=>{signature='';render();});render();
 }
 root.ScoreImpactEventEditorV2078={mount,sync:()=>sync()};
})(typeof window==='undefined'?globalThis:window);
