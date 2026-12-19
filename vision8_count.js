/* Image-derived action-count hypothesis; never a confirmed count or state edit. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.WBCount8=api})(globalThis,()=>{
'use strict';
const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b),zones=['hand','own','opp'];
const valid=v=>v?.side==='own'&&zones.every(k=>Array.isArray(v[k]));
function baselineMatches(mark,state){
 const v=mark?.values;if(!valid(v)||!state?.players||!Array.isArray(state.hand))return false;
 const z={hand:state.hand,own:state.players[0].board,opp:state.players[1].board};
 if(!zones.every(k=>Array.isArray(z[k])&&eq(v[k],z[k].map(x=>x.id))))return false;
 for(const [k,x] of Object.entries(v)){
  const m=/^p([01])\.(pp|maxpp|hp|ep|sep|turn|extra)$/.exec(k);
  if(m&&state.players[+m[1]][m[2]]!==x)return false;
 }
 return true;
}
function estimate(start,end,records,{effectMs=600}={}){
 const fail=reason=>({count:null,reason,groups:[]});
 if(!start||!end||start.session!==end.session||start.gaps!==end.gaps||!valid(start.values)||!valid(end.values))return fail('開始・終了の安定観測不足／映像欠落・接続変更');
 if(!Number.isInteger(start.cursor)||!Number.isInteger(end.cursor)||end.cursor<start.cursor||!Number.isFinite(start.at)||!Number.isFinite(end.at)||end.at<start.at)return fail('時系列不正');
 const byId=new Map();
 for(const r of records||[]){const m=/^event-(\d+)$/.exec(r.id||'');if(!m)continue;const i=+m[1];if(i<start.cursor||i>=end.cursor)continue;if(byId.has(i)&&!eq(byId.get(i),r))return fail('イベントID衝突');byId.set(i,r)}
 if(byId.size!==end.cursor-start.cursor)return fail('イベント記録欠落');
 const groups=[];let lastAt=start.at;
 for(let i=start.cursor;i<end.cursor;i++){
  const r=byId.get(i),es=r?.events||[],cs=r?.changes||[];
  if(!r||r.gap||r.values?.side!=='own'||es.some(e=>e.kind==='turn_transition')||cs.some(c=>/^p[01]\.turn$/.test(c.path))||!Number.isFinite(r.from)||r.from<start.at||!Number.isFinite(r.to)||r.to<lastAt||r.to>end.at)return fail('手番変更または不連続な観測');
  lastAt=r.to;
  const h=es.find(e=>e.kind==='hand_change'&&e.zone==='hand');
  const play=es.find(e=>e.kind==='play_or_summon');
  const attacks=es.filter(e=>['attack_or_spent_change','attack_visual_candidate'].includes(e.kind)&&e.zone==='own');
  const evolves=es.filter(e=>e.kind==='evolution_change'&&e.zone==='own'&&e.after>e.before);
  const pp=cs.find(c=>c.path==='p0.pp'),ep=cs.find(c=>c.path==='p0.ep'),sep=cs.find(c=>c.path==='p0.sep');
  // One hand removal + corresponding summon, or PP decrease: spell/fusion remains ambiguous.
  const played=h?.removed?.length===1&&!h.added?.length&&!!(play?.ids?.includes(h.removed[0])||pp&&pp.after<pp.before);
  const extra=cs.find(c=>c.path==='p0.extra'&&c.before===true&&c.after===false);
  const markers=[...(extra?['extra']:[]),...(played?['play']:[]),...attacks.map(()=> 'attack'),...evolves.map(()=> 'evolve')];
  if(h?.removed?.length>1||markers.length>1)return fail('複数行動または複合効果の区別不能');
  if(markers.length===1){groups.push({kind:markers[0],at:r.to,events:[r.id]});if(groups.length>3)return fail('探索上限を超える候補');continue}
  // Additional changes (HP, stats, summon etc.) can be delayed effects, not new actions.
  // A hand change, PP rise, or evolution-point change without an anchor cannot be resolved.
  const last=groups.at(-1);
  const ambiguous=!!h||pp&&pp.after>pp.before||ep&&ep.after<ep.before||sep&&sep.after<sep.before;
  if(!last||r.to-last.at>effectMs||ambiguous)return fail('行動の種類または効果の帰属不明');
  last.events.push(r.id);
 }
 if(!groups.length)return fail('行動を識別できる差分なし（0行動とは断定しない）');
 return {count:groups.length,range:[groups.length,Math.min(3,groups.length+1)],reason:'映像差分からの試験推定。未観測行動・複合効果・誤認識を排除できない',groups};
}
return {estimate,baselineMatches};
});
