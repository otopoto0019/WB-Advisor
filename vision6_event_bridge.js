/* Stage6 Rev5. Convert observed differences into REVIEW candidates only.
   The displayed card is not proof of play; disappearance is not destruction. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.WBEventBridge=api})(globalThis,()=>{
'use strict';
const cp=x=>structuredClone(x), int=x=>Number.isInteger(x), id=x=>int(x)&&x>0;
const opts={enter:['summon','played_entry'],leave:['destroy','banish','bounce','transform'],popup:['play','fuse'],gap:['gap']};
function candidates(eventLog,history){
 if(eventLog?.format!=='wb-event-candidates-v1'||history?.format!=='wb-opponent-history-evidence-v1')throw Error('観測記録の形式不正');
 const t=history.turns?.at(-1);
 if(!t||!Number.isFinite(t.start)||!Number.isFinite(t.end)||t.end<=t.start||!t.endsObserved)throw Error('終了を観測した相手ターンが必要です');
 const out=[],add=(source,type,side,card,from,to,detail)=>out.push({key:`v6-${t.key}-${source}`,type,side,id:card,from,to,detail,options:opts[type].slice()});
 for(const r of eventLog.records||[]){
  if(!Number.isFinite(r.from)||!Number.isFinite(r.to)||r.to<=r.from||r.to<t.start||r.from>t.end)continue;
  if(r.from<t.start||r.to>t.end||r.gap){add(`${r.id}-gap`,'gap',null,null,Math.max(t.start,r.from),Math.min(t.end,r.to),'境界・観測欠落。順序や原因は不明');continue}
  if(r.values?.side!=='opp')continue;
  // board_change is the sole source. Other event labels describe the same change.
  for(const [j,e] of (r.events||[]).entries()){
   if(e.kind!=='board_change'||!['own','opp'].includes(e.zone))continue;
   for(const [k,list] of [['leave',e.removed],['enter',e.added]]){
    if(!Array.isArray(list))continue;
    list.forEach((card,i)=>{if(id(card))add(`${r.id}-${j}-${k}-${i}`,k,e.zone==='own'?0:1,card,r.from,r.to,'盤面差分。個体・原因・順序を確認')});
   }
  }
 }
 for(const [i,e] of (t.events||[]).entries()){
  if(!id(e.id)||e.interrupted){add(`popup-${i}-gap`,'gap',null,null,e.start,e.end,'カード表示不明／中断');continue}
  add(`popup-${i}`,'popup',1,e.id,e.start,e.end,`カード表示のみ。PP差 ${e.netPP??'不明'}（支払額ではない）`);
 }
 for(const [i,g] of (t.gaps||[]).entries())add(`history-gap-${i}`,'gap',null,null,g.at,g.at,`History欠落：${g.reason}`);
 // Null-time gaps cannot be assigned to a turn; conservatively flag review.
 for(const [i,g] of (eventLog.gaps||[]).entries()){
  if(g.at==null||g.at>=t.start&&g.at<=t.end)add(`event-gap-${i}`,'gap',null,null,g.at,g.at,`盤面観測欠落：${g.reason}`);
 }
 if(!t.startsObserved)add('start-gap','gap',null,null,t.start,t.start,'相手ターン開始未観測');
 out.sort((a,b)=>(a.from??t.start)-(b.from??t.start)||String(a.key).localeCompare(b.key));
 if(out.length>500||new Set(out.map(x=>x.key)).size!==out.length)throw Error('候補が多すぎるか重複しています');
 return {turn:t.key,start:t.start,end:t.end,candidates:out,complete:false,warning:'候補の順序は観測時刻順であり、行動順序ではありません。'};
}
function append(j,c,choice,index){
 if(!j||!Array.isArray(j.events)||!Array.isArray(j.complete_fields)||j.events.length>=500)throw Error('イベント記録形式不正');
 if(!c||!opts[c.type]?.includes(choice.kind)||choice.reviewed!==true)throw Error('候補の実際の原因を確認してください');
 if(!int(index)||index<0||index>j.events.length)throw Error('挿入位置不正');
 if(j.events.some(e=>e.event_id===c.key))throw Error('この観測候補は転記済みです');
 const e={seq:0,event_id:c.key,kind:choice.kind};
 if(c.type!=='gap'){
  if(!id(c.id)||![0,1].includes(c.side))throw Error('カードID・側が不正');
  e.confirmed=true;e.side=c.side;e.id=c.id;
 }
 if(['enter','leave'].includes(c.type)){
  if(typeof choice.instance!=='string'||!choice.instance.trim()||choice.instance.length>128)throw Error('同じ個体には同じ識別子を入力してください');
  e.instance=choice.instance.trim();
 }
 if(e.kind==='play'){
  if(j.events.some(x=>x.kind==='play'&&String(x.event_id).startsWith('opp-play-')))throw Error('確認済みHistoryのプレイが既にあります。重複転記しません');
  if(!['normal','accelerate','crystallize','enhance'].includes(choice.form)||!int(choice.pp)||choice.pp<0||choice.pp>11)throw Error('実消費PPと使用形態を確認してください');
  e.form=choice.form;e.pp=choice.pp;
 }
 const next=cp(j);next.events.splice(index,0,e);next.events.forEach((x,i)=>x.seq=i+1);
 next.complete_fields=[]; // a new event invalidates any previous coverage declaration
 return next;
}
return {candidates,append};
});
