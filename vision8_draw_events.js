/* Conservative visible hand/deck delta candidates. Never confirms normal draws. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.WBDraw8=api})(globalThis,()=>{
'use strict';
const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b), key='p0.deck_size';
const ids=(a,max)=>Array.isArray(a)&&a.length<=max&&a.every(x=>Number.isInteger(x)&&x>0);
const valid=v=>v?.side==='own'&&ids(v.hand,9)&&ids(v.own,5)&&ids(v.opp,5)&&Number.isInteger(v[key])&&v[key]>=0;
function delta(a,b){const rest=b.slice();return a.filter(x=>{const i=rest.indexOf(x);if(i<0)return true;rest.splice(i,1);return false})}
const LIMIT=8;
// Enumerate distinct permutations; never silently discard alternatives.
function orders(ids){
 const out=[], used=Array(ids.length).fill(false), sorted=ids.slice().sort((a,b)=>a-b);
 function walk(prefix){
  if(out.length>LIMIT)return;
  if(prefix.length===sorted.length){out.push(prefix.slice());return;}
  for(let i=0;i<sorted.length;i++){
   if(used[i]||(i>0&&sorted[i]===sorted[i-1]&&!used[i-1]))continue;
   used[i]=true;walk([...prefix,sorted[i]]);used[i]=false;
   if(out.length>LIMIT)return;
  }
 }
 walk([]);return out.length>LIMIT?null:out;
}
function infer(start,end,records,{allowOrders=false}={}){
 const evidence=[],candidate=[];let alternatives=[[]];
 const stop=reason=>({status:'unknown',reason,ids:[],evidence});
 if(!start||!end||start.session!==end.session||start.gaps!==end.gaps||!Number.isInteger(start.drawGaps)||start.drawGaps!==end.drawGaps||!valid(start.values)||!valid(end.values))return stop('手札・山札の連続観測不足／接続変更');
 if(!Number.isInteger(start.cursor)||!Number.isInteger(end.cursor)||end.cursor<start.cursor||end.cursor-start.cursor>500||!Number.isFinite(start.at)||!Number.isFinite(end.at)||end.at<start.at||!Array.isArray(records))return stop('時系列不正');
 const map=new Map();for(const r of records){const m=/^event-(\d+)$/.exec(r?.id||'');if(!m)continue;const i=+m[1];if(i<start.cursor||i>=end.cursor)continue;if(map.has(i))return stop('イベントID重複');map.set(i,r)}
 if(map.size!==end.cursor-start.cursor)return stop('イベント欠落');
 let a=start.values,last=start.at,ambiguous=false;
 for(let i=start.cursor;i<end.cursor;i++){
  const r=map.get(i),b=r.values;
  if(r.gap||!valid(b)||!Array.isArray(r.changes)||!Array.isArray(r.events)||r.events.some(e=>e.kind==='turn_transition')||r.changes.some(c=>/^p[01]\.turn$/.test(c.path))||!Number.isFinite(r.from)||!Number.isFinite(r.to)||r.from<start.at||r.from>r.to||r.to<last||r.to>end.at)return stop('途中観測欠落・手番変更');
  // All relevant transitions must agree with the tracker's recorded before/after.
  for(const k of ['hand','own','opp',key]){
   const cs=r.changes.filter(c=>c.path===k);
   if(eq(a[k],b[k])?cs.length!==0:cs.length!==1||!eq(cs[0].before,a[k])||!eq(cs[0].after,b[k]))return stop('差分の連続性不一致');
  }
  const added=delta(b.hand,a.hand),removed=delta(a.hand,b.hand),drop=a[key]-b[key];
  if(drop!==0||added.length){
   const returned=delta(a.own,b.own).concat(delta(a.opp,b.opp));
   let kind='ambiguous',why='山札・手札差分だけでは原因または順序を識別できない';
   if(drop===0&&added.length){kind='non_draw_or_mixed';why='山札減少なし。生成・回収・複合効果等の可能性'}
   else if(drop>0&&drop===added.length&&removed.length<=1&&!added.some(id=>returned.includes(id))&&(drop===1||added.every(id=>id===added[0]))){kind='draw_candidate';why='山札減少と新規手札IDが一致。通常ドロー・サーチ等の区別は要確認';candidate.push(...added)}
   else if(allowOrders&&drop>1&&drop===added.length&&removed.length<=1&&!added.some(id=>returned.includes(id))){kind='draw_orders';why='通常ドローと仮定した順序候補。全件・由来は要確認'}
   else if(drop>1&&drop===added.length){why='複数枚の順序または回収との区別が不明'}
   if(kind==='draw_candidate'||kind==='draw_orders'){
    const next=kind==='draw_candidate'?[added]:orders(added);
    if(!next||alternatives.length*next.length>LIMIT)return stop('順序候補上限8件超過（間引きなし）');
    alternatives=alternatives.flatMap(a=>next.map(b=>a.concat(b)));
    if(alternatives[0].length>9)return stop('観測上限9枚超過');
   }
   if(kind!=='draw_candidate'&&kind!=='draw_orders')ambiguous=true;
   evidence.push({event:r.id,at:r.to,kind,added,removed,deckDecrease:drop,reason:why});
  }
  a=b;last=r.to;
 }
 if(!['hand','own','opp',key].every(k=>eq(a[k],end.values[k])))return stop('最終観測と記録が不一致');
 if(candidate.length>9)return stop('観測上限9枚超過');
 if(ambiguous)return stop('通常ドロー全件・順序を候補化できない（内訳を確認）');
 if(alternatives.length>1)return {status:'orders',reason:'通常ドローの全件とIDを確認。順序は未確定（独立試験）',ids:[],orders:alternatives,evidence};
 if(!candidate.length)return {status:'none',reason:'ドロー候補なし（0枚を保証しない）',ids:[],evidence};
 return {status:'candidate',reason:'通常ドローとは未確定。全件・順序・IDを実映像で確認してください',ids:candidate,evidence};
}
return {infer};
});
