/* Stage 6: opponent public play-display evidence; never confirms a game action.
   The tracker does not assume printed cost, net PP loss, or visible form is paid PP. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.WBOppHistory=api})(globalThis,()=>{
'use strict';
const cp=x=>structuredClone(x), validPP=x=>Number.isInteger(x)&&x>=0&&x<=11;
const validID=x=>Number.isInteger(x)&&x>0;
const FORMS=['normal','accelerate','crystallize','enhance'];
// Input is a 480x270 (or equivalent 16:9) thumbnail. Search the fixed central
// play-card cost badge plus teal nameplate, NOT the artwork or board layout.
function locate(px,w,h){
 if(!px||px.length!==w*h*4||w<240||h<135||Math.abs(w/h-16/9)>.03)return null;
 const at=(x,y)=>{const i=4*(Math.round(y)*w+Math.round(x));return [px[i],px[i+1],px[i+2]]};
 const green=(r,g,b)=>g>95&&g>r+12&&r>b+10&&g>b+45;
 const nameplate=(r,g,b)=>(g>40&&b>45&&g>r+12&&b>r+8&&Math.abs(g-b)<55)||(r>55&&r>g+15&&r>b+8&&r<195)||(b>65&&b>g+18&&r>35&&b-r<100);
 const light=(r,g,b)=>Math.min(r,g,b)>115&&Math.max(r,g,b)-Math.min(r,g,b)<95;
 let best=null;
 for(let y=Math.round(h*.165);y<=h*.245;y+=2)for(let x=Math.round(w*.337);x<=w*.407;x+=2){
  const rr=w*.026;let inner=0,edge=0,bar=0,barN=0;
  for(let i=0;i<16;i++){const a=i*Math.PI/8,c=Math.cos(a),s=Math.sin(a);
    if(green(...at(x+c*rr*.63,y+s*rr*.63)))inner++;
    if(light(...at(x+c*rr,y+s*rr)) )edge++;
  }
  if(inner<12||edge<2)continue;
  for(let k=0;k<12;k++)for(const j of [-.012,.012]){
   barN++;if(nameplate(...at(x+w*(.034+k*.015),y+h*j)))bar++;
  }
  if(bar<16)continue;
  const score=inner+edge*.35+bar*.6;
  if(!best||score>best.score)best={x:x/w,y:y/h,score,inner,edge,bar};
 }
 if(!best)return null;
 const {x,y}=best;
 return {...best,art:[x+.005,y+.041,.208,.431],name:[x+.029,y-.023,.184,.050],cost:[x-.020,y-.036,.040,.072]};
}
function readPPLegacy(src){
 try{
  const w=src.videoWidth||src.width,h=src.videoHeight||src.height,scale=1080/1009;
  // Same edge-anchored projection as the battle HUD in capture_presets.js.
  const x=(1920+(1738-1920)*scale)/1920,y=266/1009,rw=53*scale/1920,rh=43/1009;
  const c=document.createElement('canvas');c.width=140;c.height=Math.round(140*rh*h/(rw*w));
  c.getContext('2d',{willReadFrequently:true}).drawImage(src,x*w,y*h,rw*w,rh*h,0,0,c.width,c.height);
  const detail={},n=WBScreen.number(c,'n1pp',0,11,detail);
  return validPP(n)&&!detail.conflict&&(!detail.generic||detail.methods?.calibrated===n)?n:null;
 }catch{return null}
}
function readPP(src){
 const a=readPPLegacy(src);
 let b=null;try{b=typeof WBPP!=='undefined'?WBPP.read(src):null}catch{}
 return validPP(b)?(validPP(a)&&a!==b?null:b):a;
}
function recognize(src,rect){
 // Card display artwork may differ from a portal image. Search several fixed
 // crops; accept only if multiple crops independently agree on an ID.
 const [x,y,w,h]=rect.art, ranks=[];
 for(const [u,v,a,b] of [[0,0,1,1],[.09,.06,.82,.88],[.14,.14,.72,.72],[-.04,-.025,.96,.94]]){
  const c=CaptureVision.crop(src,[x+u*w,y+v*h,w*a,h*b]);
  const list=PortalMatch.rank(CaptureVision.signature(c),'opening','',5.3);
  ranks.push({hit:PortalMatch.accept(list)?.id??null,list});
 }
 const counts=new Map();for(const r of ranks)if(validID(r.hit))counts.set(r.hit,(counts.get(r.hit)||0)+1);
 const top=[...counts.entries()].sort((a,b)=>b[1]-a[1]);
 const separated=top.length===1&&ranks.some(r=>r.hit===top[0][0]&&(r.list[1]?.error??5.3)-r.list[0].error>=.55);
 return {id:separated&&top[0][1]>=2?top[0][0]:null,ranks};
}
class Tracker{
 constructor({maxGap=450,clearFrames=2}={}){this.maxGap=maxGap;this.clearFrames=clearFrames;this.reset()}
 reset(){this.turns=[];this.current=null;this.open=null;this.at=null;this.side=null;this.lastFrame=null;this.clear=0;this.pp=[];this.after=null;this.sequence=0;this.stats={frames:0,popupFrames:0,events:0,unknownID:0,gaps:0}}
 start(at){this.current={key:++this.sequence,start:at,end:null,startsObserved:this.side==='own',endsObserved:false,gaps:[],events:[]};this.turns.push(this.current);if(this.turns.length>30)this.turns.shift();this.pp=[]}
 end(at,observed){this.finish(at);if(this.current){this.current.end=at;this.current.endsObserved=!!observed}this.current=null;this.after=null;this.pp=[]}
 stablePP(){return this.pp.length>=2&&this.pp.at(-1)===this.pp.at(-2)?this.pp.at(-1):null}
 finish(at){if(!this.open)return;const e=this.open;this.open=null;this.clear=0;
   if(e.frames<2){this.current?.gaps.push({at,reason:'single_popup_frame'});return}
   const ids=Object.entries(e.votes).sort((a,b)=>b[1]-a[1]);
   e.id=ids.length===1&&ids[0][1]>=2?+ids[0][0]:null;
   e.end=e.last;delete e.votes;delete e.last;
   e.form=null;e.pp=null;e.netPP=null;e.ppAfter=null;e.ppTrace=[];e.status='candidate';
   this.current.events.push(e);this.stats.events++;if(e.id==null)this.stats.unknownID++;
   this.after=e;
 }
 gap(reason,at=null){
   if(this.current){if(this.open)this.open.interrupted=true;this.finish(at);this.current.gaps.push({reason,at});if(this.current.gaps.length>500)this.current.gaps.shift();this.stats.gaps++}
   this.after=null;this.pp=[];this.at=null;this.clear=0;this.side=null;this.lastFrame=null;
 }
 push(o){
  if(!o||!Number.isFinite(o.at)||o.frame==null||o.frame===this.lastFrame)return;
  if(this.at!=null&&(o.at<=this.at||o.at-this.at>this.maxGap))this.gap('sampling_gap',o.at);
  this.at=o.at;this.lastFrame=o.frame;this.stats.frames++;
  if(o.side!=='own'&&o.side!=='opp'){if(this.side==='opp')this.gap('side_unknown',o.at);return}
  if(o.side==='own'){if(this.current){if(this.open)this.open.interrupted=true;this.end(o.at,true);}this.side='own';return}
  if(!this.current)this.start(o.at);
  this.side='opp';
  if(o.popup){
   this.stats.popupFrames++;this.clear=0;
   if(!this.open){this.after=null;this.open={ordinal:this.current.events.length,start:o.at,last:o.at,frames:0,votes:{},ppBefore:this.stablePP(),samples:[]}}
   const e=this.open;e.frames++;e.last=o.at;
   if(validID(o.id))e.votes[o.id]=(e.votes[o.id]||0)+1;
   if(e.samples.length<8)e.samples.push({at:o.at,id:o.id??null,rect:o.rect??null});
   // Do not use PP while the play animation is visible.
   this.pp=[];return;
  }
  if(this.open&&++this.clear>=this.clearFrames)this.finish(o.at);
  if(this.open)return;
  if(validPP(o.pp)){this.pp.push(o.pp);if(this.pp.length>3)this.pp.shift()}else this.pp=[];
  const pp=this.stablePP();
  if(this.after&&pp!=null&&o.at-this.after.end<=2500){
   const e=this.after;
   if(!e.ppTrace.length||e.ppTrace.at(-1).value!==pp)e.ppTrace.push({at:o.at,value:pp});
   e.ppAfter=pp;
   if(validPP(e.ppBefore))e.netPP=e.ppBefore-pp;
   // Latest stable observed value, not proof of actual paid PP.
  }else if(this.after&&o.at-this.after.end>2500){this.after=null;
  }
 }
 export(){return cp({format:'wb-opponent-history-evidence-v1',stats:this.stats,turns:this.turns,pending:this.open})}
}
// Explicit log information only. Grouped counts cannot prove chronology.
// No implicit base-cost or normal form defaults are accepted.
function logRows(parsed){
 if(!parsed||!Array.isArray(parsed.cards))throw Error('ログ形式不正');
 return {unknown:cp(parsed.unknown||[]),rows:parsed.cards.map(c=>({
   id:validID(c.id)?c.id:null,form:c.formExplicit&&FORMS.includes(c.form)?c.form:null,
   pp:c.ppExplicit&&validPP(c.pp)?c.pp:null,count:c.count??1,
   fuzzy:!!c.fuzzy
 })),complete:false};
}
function compareLog(turn,parsed){
 const log=logRows(parsed),events=turn?.events||[];
 const chronological=log.rows.every(r=>r.count===1&&!r.fuzzy&&validID(r.id));
 const idsMatch=chronological&&log.unknown.length===0&&events.length===log.rows.length&&events.every((e,i)=>e.id===log.rows[i].id);
 // Only pair by position when the complete visible ID sequences match.
 // Net PP differences are diagnostic (refunds, fusion, and missed events are possible).
 const paired=idsMatch?log.rows.map((row,i)=>{
  const e=events[i],net=validPP(e.ppBefore)&&validPP(e.ppAfter)?e.ppBefore-e.ppAfter:null;
  const checks=[];
  if(row.form==null)checks.push('form_missing');
  if(row.pp==null)checks.push('paid_pp_missing');
  if(net==null)checks.push('net_pp_unknown');
  if(net!=null&&row.pp!=null&&net!==row.pp)checks.push('net_pp_differs_from_log');
  if(e.interrupted||turn?.gaps?.length)checks.push('capture_gap');
  return {ordinal:i,id:row.id,logForm:row.form,logPaidPP:row.pp,ppBefore:e.ppBefore??null,ppAfter:e.ppAfter??null,netPP:net,checks,status:'review_required'};
 }):null;
 return {log,idsMatch,paired,events:events.length,rows:log.rows.length,
  missing:log.rows.filter(r=>r.form==null||r.pp==null||r.count!==1||r.fuzzy||r.id==null).length,
  // Even an exact ordered match does not prove that every popup was a play
  // or that the log is the complete current turn.
  complete:false,
  draft:chronological?log.rows.map(({id,form,pp})=>({id,form,pp})):null};
}
return {locate,recognize,readPP,readPPLegacy,Tracker,logRows,compareLog};
});
