/* Stage6 Rev3. Exact ordered log rows, conservative partial alignment and
 * candidate-only PP/form inference. No visual evidence can confirm paid PP. */
(function(root,factory){const a=factory();if(typeof module==='object'&&module.exports)module.exports=a;else root.WBLog6=a})(globalThis,()=>{
'use strict';
const validPP=v=>Number.isInteger(v)&&v>=0&&v<=11;
const forms={通常:'normal',アクセラレート:'accelerate',結晶:'crystallize',エンハンス:'enhance'};
const nf=x=>String(x??'').normalize('NFKC').trim();
const key=x=>nf(x).replace(/\s/g,'');
const validID=v=>Number.isInteger(v)&&v>0;
// Only explicit suffix tokens, never a keyword inside a card name.
function suffix(s){
 let form=null,pp=null;
 while(s.trim()){
  s=s.trim();
  let m=s.match(/^(通常|アクセラレート|結晶|エンハンス)(?:[:=])?/);
  if(m){if(form!==null)return null;form=forms[m[1]];s=s.slice(m[0].length);continue}
  m=s.match(/^(?:実消費PP|消費PP|支払PP|PP)\s*[:=]?\s*(\d+)(?!\d)|^(\d+)\s*PP/i);
  if(m){if(pp!==null)return null;pp=Number(m[1]??m[2]);if(!validPP(pp))return null;s=s.slice(m[0].length);continue}
  return null;
 }
 return {form,pp};
}
function parse(text,{aliases,cards,normalize,meta,reverse=false}){
 const out={stats:{},cards:[],unknown:[],lines:[],rawLines:[]};
 if(typeof text!=='string'||text.length>20000)throw Error('ログ長さ不正');
 const rows=text.split(/\r?\n/).map(nf).filter(Boolean);
 if(rows.length>250)throw Error('ログ行数超過');
 for(const raw of rows){
  out.rawLines.push(raw);
  const s=key(raw), possibilities=[];
  if(/^(未判定|合計|全体|不明)/.test(s)){out.unknown.push(raw);out.lines.push(null);continue}
  // ID-only or exact name/alias optionally followed by #ID, plus suffix.
  for(let n=1;n<=s.length;n++){
   const name=s.slice(0,n),rest=s.slice(n);
   let id=aliases.get(normalize(name));
   const numeric=name.match(/^#?(\d{8})$/);
   if(numeric)id=Number(numeric[1]);
   if(!validID(id)||!cards[id])continue;
   let tail=rest;
   const tag=tail.match(/^#(\d{8})(?!\d)/);
   if(tag){if(+tag[1]!==id)continue;tail=tail.slice(tag[0].length)}
   const f=suffix(tail);if(!f)continue;
   possibilities.push({id,...f,n});
  }
  // Longest exact name takes precedence over interpreting part of it as metadata.
  possibilities.sort((a,b)=>b.n-a.n);
  const a=possibilities[0];
  if(!a||possibilities.some(p=>p.n===a.n&&(p.id!==a.id||p.form!==a.form||p.pp!==a.pp))){
    out.unknown.push(raw);out.lines.push(null);continue;
  }
  const info=meta[a.id], checks=[];
  if(!info)checks.push('simulator_metadata_missing');
  else if(a.form&&a.form!=='normal'){
   if(a.form==='enhance'){
    if(!info.enhance.length)checks.push('unsupported_form');
    else if(a.pp!==null&&!info.enhance.includes(a.pp))checks.push('enhance_paid_pp_conflict');
   }else if(info.alternative?.form!==a.form)checks.push('unsupported_form');
   else if(a.pp!==null&&info.alternative.pp!==a.pp)checks.push('alternative_paid_pp_conflict');
  }
  const [name,cost,kind,supported]=cards[a.id];
  if(!supported)checks.push('simulator_unsupported');
  if(checks.length){out.unknown.push(raw);out.lines.push(null);continue}
  const row={id:a.id,name,kind,supported,count:1,fuzzy:false,form:a.form,pp:a.pp,formExplicit:a.form!==null,ppExplicit:a.pp!==null};
  out.cards.push(row);out.lines.push(row);
 }
 if(reverse){out.cards.reverse();out.lines.reverse();out.rawLines.reverse()}
 return out;
}
const rowKey=r=>r?JSON.stringify([r.id,r.form,r.pp]):null;
// Full two-view OCR: positional comparison only when the number of lines
// agrees. Otherwise reject the entire OCR result; do not silently drop a line.
function nearName(raw,{aliases,cards,normalize,meta}){
 const k=normalize(raw??'');
 // Only a name, never a row with numeric/PP/form tokens or a grouped count.
 if(k.length<6||/[\d×*]/.test(k))return null;
 const hits=new Set();
 for(const [name,id] of aliases){
  if(!validID(id)||!meta[id]||!cards[id]?.[3]||name.length!==k.length)continue;
  let n=0;for(let i=0;i<k.length&&n<=1;i++)if(k[i]!==name[i])n++;
  if(n<=1)hits.add(id);
 }
 return hits.size===1?[...hits][0]:null;
}
function consensus(a,b,options=null){
 if(a.lines.length!==b.lines.length||!a.lines.length)return {text:'未判定 OCR行数不一致',agreed:0,total:Math.max(a.lines.length,b.lines.length),mismatch:true};
 let agreed=0;const suggestions=[];
 const lines=a.lines.map((r,i)=>{
   if(!r||rowKey(r)!==rowKey(b.lines[i])){
    if(options&&!r&&!b.lines[i]){
     const x=nearName(a.rawLines?.[i],options),y=nearName(b.rawLines?.[i],options);
     if(x&&x===y)suggestions.push({line:i+1,id:x,name:options.cards[x][0],status:'review_required'});
    }
    return `未判定 ${i+1}行目`;
   }
   agreed++;
   const label=Object.keys(forms).find(k=>forms[k]===r.form);
   return `#${r.id}${label?' '+label:''}${r.pp!==null?' PP:'+r.pp:''}`;
 });
 return {text:lines.join('\n'),agreed,total:lines.length,mismatch:false,suggestions};
}
// Find at most two subsequence alignments, retaining only unique mapping.
// Limit work to O(m*n); counting via dynamic programming capped at two.
function uniqueSubsequence(short,long){
 if(short.length>long.length||!short.length||long.length>250||short.some(x=>!validID(x))||long.some(x=>!validID(x)))return null;
 const m=short.length,n=long.length,dp=Array.from({length:m+1},()=>new Uint8Array(n+1));
 dp[m].fill(1);
 for(let i=m-1;i>=0;i--)for(let j=n-1;j>=0;j--)
   dp[i][j]=Math.min(2,dp[i][j+1]+(short[i]===long[j]?dp[i+1][j+1]:0));
 if(dp[0][0]!==1)return null;
 const result=[];let j=0;
 for(let i=0;i<m;i++){while(j<n&&!(short[i]===long[j]&&dp[i+1][j+1]))j++;result.push(j++);}
 return result;
}
function formCandidates(id,meta,e){
 const m=meta[id];if(!m)return [];
 const net=validPP(e?.ppBefore)&&validPP(e?.ppAfter)?e.ppBefore-e.ppAfter:null;
 const rows=[{form:'normal',printedPP:m.normal,modelPaidPP:null}];
 if(m.alternative)rows.push({form:m.alternative.form,printedPP:m.alternative.pp,modelPaidPP:m.alternative.pp});
 for(const pp of m.enhance)rows.push({form:'enhance',printedPP:pp,modelPaidPP:pp});
 // Never remove normal form based on printed cost: discounts are hidden.
 return rows.map(r=>({...r,netPP:net,netMatchesNominal:net!==null&&net===r.printedPP,status:'candidate'}));
}
function reconcile(turn,parsed,meta){
 const events=turn?.events||[],rows=parsed.cards||[],clean=!parsed.unknown?.length&&rows.every(r=>r.count===1&&!r.fuzzy&&validID(r.id));
 let pairs=null;
 if(clean&&events.length&&rows.length){
  const a=events.map(e=>e.id),b=rows.map(r=>r.id);
  if(a.length<=b.length){const ix=uniqueSubsequence(a,b);if(ix)pairs=ix.map((j,i)=>[i,j]);}
  else{const ix=uniqueSubsequence(b,a);if(ix)pairs=ix.map((i,j)=>[i,j]);}
 }
 const matched=(pairs||[]).map(([i,j])=>{
  const e=events[i],r=rows[j],cs=formCandidates(r.id,meta,e);
  const net=validPP(e.ppBefore)&&validPP(e.ppAfter)?e.ppBefore-e.ppAfter:null;
  return {event:i,log:j,id:r.id,form:r.form,paidPP:r.pp,netPP:net,
   checks:[...(!r.form?['form_missing']:[]),...(r.pp==null?['paid_pp_missing']:[]),...(net!==null&&r.pp!=null&&net!==r.pp?['net_pp_differs_from_log']:[]),...(e.interrupted||turn?.gaps?.length?['capture_gap']:[])],candidates:cs,status:'review_required'};
 });
 return {alignment:pairs?(events.length===rows.length?'exact':'unique_partial'):'unresolved',matched,
  unmatchedEvents:events.map((_,i)=>i).filter(i=>!matched.some(m=>m.event===i)),
  unmatchedLog:rows.map((_,i)=>i).filter(i=>!matched.some(m=>m.log===i)),
  unknown:parsed.unknown||[],complete:false,
  draft:clean&&rows.length?rows.map(r=>({id:r.id,form:r.form,pp:r.pp})):null};
}
return {parse,consensus,nearName,uniqueSubsequence,formCandidates,reconcile};
});
