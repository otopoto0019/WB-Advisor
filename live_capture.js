/* Phase 2: bounded temporal frame gate, independent of DOM and game recognition. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.WBLive=api})(globalThis,function(){
'use strict';
const DEFAULTS=Object.freeze({stableMs:280,minFrames:3,confirmFrames:2,confirmMs:120,meanLimit:3,tileLimit:11,blackLevel:8,blackRatio:.98,staleMs:2000,history:24});
function diff(a,b,w,h){if(!a||!b||a.length!==b.length||a.length!==w*h*4)return {mean:Infinity,tile:Infinity};let total=0,max=0;const sums=new Float64Array(48),ns=new Uint32Array(48);for(let y=0;y<h;y++)for(let x=0;x<w;x++){const k=4*(y*w+x),v=(Math.abs(a[k]-b[k])+Math.abs(a[k+1]-b[k+1])+Math.abs(a[k+2]-b[k+2]))/3;const t=Math.min(5,Math.floor(y*6/h))*8+Math.min(7,Math.floor(x*8/w));sums[t]+=v;ns[t]++;total+=v}for(let i=0;i<48;i++)if(ns[i])max=Math.max(max,sums[i]/ns[i]);return {mean:total/(w*h),tile:max}}

// Simple-stage profile: preserve all interactive zones; only discount decorative
// margins. Global scene changes remain a hard veto. Coordinates normalized.
const SIMPLE_REGIONS=Object.freeze([
 ['opponent_hand',.12,0,.44,.15],['opponent_leader',.40,0,.64,.20],
 ['opponent_board',.18,.16,.82,.49],['own_board',.18,.49,.82,.79],
 ['own_hand',.14,.77,.94,1],['own_leader',.38,.67,.68,.85],
 ['left_hud',0,.37,.19,1],['right_hud',.75,0,1,1],
 ['modal_center',.20,.08,.80,.92]
].map(Object.freeze));
function regionDiff(a,b,w,h){
 if(!a||!b||a.length!==b.length||a.length!==w*h*4)return {mean:Infinity,tile:Infinity,global:Infinity,peak:Infinity,regions:{}};
 let global=0,maxMean=0,maxTile=0,peak=0;const regions={},values=new Float32Array(w*h);
 for(let k=0,j=0;k<a.length;k+=4,j++){const v=(Math.abs(a[k]-b[k])+Math.abs(a[k+1]-b[k+1])+Math.abs(a[k+2]-b[k+2]))/3;values[j]=v;global+=v}
 for(const [name,x0,y0,x1,y1] of SIMPLE_REGIONS){
  const l=Math.floor(x0*w),r=Math.ceil(x1*w),t=Math.floor(y0*h),bot=Math.ceil(y1*h);let total=0,n=0,tile=0,localPeak=0;
  for(let y=t;y<bot;y+=6)for(let x=l;x<r;x+=6){let sum=0,m=0,strong=0;for(let yy=y;yy<Math.min(bot,y+6);yy++)for(let xx=x;xx<Math.min(r,x+6);xx++){const v=values[yy*w+xx];sum+=v;m++;if(v>=28)strong++}total+=sum;n+=m;tile=Math.max(tile,sum/m);if(m>=9)localPeak=Math.max(localPeak,strong/m)}
  const mean=total/n;regions[name]={mean,tile,peak:localPeak};maxMean=Math.max(maxMean,mean);maxTile=Math.max(maxTile,tile);peak=Math.max(peak,localPeak);
 }
 return {mean:maxMean,tile:maxTile,global:global/(w*h),peak,regions};
}
const SIMPLE_OPTIONS=Object.freeze({profile:'simple',meanLimit:6,tileLimit:36,globalLimit:10,peakLimit:.9});

function black(a,level,ratio){let n=0;for(let k=0;k<a.length;k+=4)if(Math.max(a[k],a[k+1],a[k+2])<=level)n++;return n/(a.length/4)>=ratio}
class Gate{
 constructor(options={}){this.o={...DEFAULTS,...(options.profile==='simple'?SIMPLE_OPTIONS:{}),...options};this.reset()}
 reset(){this.anchor=null;this.last=null;this.start=0;this.frames=0;this.lastId=null;this.lastAt=null;this.pending=null;this.committed=null;this.history=[];this.revision=0;this.state='waiting'}
 invalidate(reason='gap'){this.anchor=null;this.last=null;this.frames=0;this.pending=null;this.committed=null;this.lastId=null;this.lastAt=null;this.revision++;this.state=reason;return {status:reason,changed:true,probe:false,revision:this.revision}}
 sample({id,at,pixels,w,h}){
  if(!Number.isFinite(at)||!Number.isFinite(id)||!Number.isInteger(w)||!Number.isInteger(h)||w<=0||h<=0||!pixels||pixels.length!==w*h*4)throw Error('invalid frame');
  if(this.lastAt!==null&&at<this.lastAt)return this.invalidate('clock_reset');
  if(this.lastId!==null&&id<=this.lastId)return {status:'duplicate',changed:false,probe:false,revision:this.revision};
  const gap=this.lastAt!==null&&at-this.lastAt>this.o.staleMs; if(gap)this.invalidate('gap');
  this.lastId=id;this.lastAt=at;
  const measure=this.o.profile==='simple'?regionDiff:diff;const p=new Uint8ClampedArray(pixels),shape=this.last&&this.last.w===w&&this.last.h===h;const d=shape?measure(this.last.p,p,w,h):{mean:Infinity,tile:Infinity};
  const a=this.anchor&&this.anchor.w===w&&this.anchor.h===h?measure(this.anchor.p,p,w,h):{mean:Infinity,tile:Infinity};
  this.history.push({id,at,w,h,pixels:p,mean:d.mean,tile:d.tile});if(this.history.length>this.o.history)this.history.shift();
  this.last={p,w,h};
  if(black(p,this.o.blackLevel,this.o.blackRatio)){this.anchor=null;this.pending=null;this.frames=0;this.committed=null;this.revision++;this.state='black';return {status:'black',changed:true,probe:false,revision:this.revision}}
  const exceeds=m=>m.mean>this.o.meanLimit||m.tile>this.o.tileLimit||(this.o.profile==='simple'&&(m.global>this.o.globalLimit||m.peak>this.o.peakLimit));
  const changed=!this.anchor||exceeds(d)||exceeds(a);
  if(changed){this.anchor={p,w,h};this.start=at;this.frames=1;this.pending=null;this.committed=null;this.revision++;this.state='moving';return {status:'moving',changed:true,probe:false,revision:this.revision}}
  this.frames++;const stable=this.frames>=this.o.minFrames&&at-this.start>=this.o.stableMs;
  this.state=stable?'stable':'waiting';return {status:this.state,changed:false,probe:stable&&!this.committed,revision:this.revision};
 }
 observe(key,at,revision,id){if(revision!==this.revision||this.state!=='stable'||id!==this.lastId||typeof key!=='string'||!key){this.pending=null;return false}if(this.committed===key)return false;const q=this.pending;if(!q||q.key!==key){this.pending={key,at,id,n:1};return false}if(q.id===id)return false;q.id=id;q.n++;if(q.n<this.o.confirmFrames||at-q.at<this.o.confirmMs)return false;this.committed=key;this.pending=null;return true}
 retry(){this.pending=null;this.committed=null}
 stale(now){return this.lastAt===null||now-this.lastAt>this.o.staleMs}
}


function roiDiff(a,b,w,h,[,x0,y0,x1,y1]){
 const l=Math.floor(x0*w),r=Math.ceil(x1*w),t=Math.floor(y0*h),bot=Math.ceil(y1*h);
 let total=0,n=0,tile=0,peak=0;
 for(let y=t;y<bot;y+=6)for(let x=l;x<r;x+=6){
  let sum=0,m=0,strong=0;
  for(let yy=y;yy<Math.min(bot,y+6);yy++)for(let xx=x;xx<Math.min(r,x+6);xx++){
   const k=(yy*w+xx)*4,v=(Math.abs(a[k]-b[k])+Math.abs(a[k+1]-b[k+1])+Math.abs(a[k+2]-b[k+2]))/3;
   sum+=v;m++;if(v>=28)strong++;
  }
  total+=sum;n+=m;tile=Math.max(tile,sum/m);if(m>=9)peak=Math.max(peak,strong/m);
 }
 return {mean:total/Math.max(n,1),tile,peak};
}
// Separate temporal windows per ROI. They are diagnostic/work scheduling hints;
// they never authorize a mixed-time observation or bypass the global gate.
class RegionWindows{
 constructor(options={}){this.o={...DEFAULTS,...SIMPLE_OPTIONS,...options};this.reset()}
 reset(){this.windows=new Map();this.prev=null;this.lastId=null;this.lastAt=null}
 sample({id,at,pixels,w,h}){
  if(!Number.isFinite(id)||!Number.isFinite(at)||pixels.length!==w*h*4)throw Error('invalid region frame');
  if(this.lastId!==null&&(id<=this.lastId||at<this.lastAt))return {};
  if(this.prev&&(this.prev.w!==w||this.prev.h!==h||at-this.lastAt>this.o.staleMs))this.reset();
  this.lastId=id;this.lastAt=at;
  if(black(pixels,this.o.blackLevel,this.o.blackRatio)){this.reset();return {}}
  const p=new Uint8ClampedArray(pixels), prev=this.prev;
  const delta=prev?regionDiff(prev.p,p,w,h):null, result={};
  for(const roi of SIMPLE_REGIONS){
   const [name]=roi;let q=this.windows.get(name);
   const d=delta?.regions[name], a=q?roiDiff(q.anchor,p,w,h,roi):null;
   const bad=m=>!m||m.mean>this.o.meanLimit||m.tile>this.o.tileLimit||m.peak>this.o.peakLimit;
   const change=!q||bad(d)||bad(a)||(delta?.global??Infinity)>this.o.globalLimit;
   if(change){q={anchor:p,at,n:1,revision:(q?.revision||0)+1};this.windows.set(name,q)}
   else q.n++;
   result[name]={changed:change,stable:q.n>=this.o.minFrames&&at-q.at>=this.o.stableMs,revision:q.revision};
  }
  this.prev={p,w,h};return result;
 }
}
// Exact byte equality, not a perceptual hash: small changed digits are never
// silently reused. Bounded and scoped to a capture source, not the game state.
class ExactCropCache{
 constructor(limit=64,ttl=2000){this.limit=limit;this.ttl=ttl;this.reset()}
 reset(){this.entries=new Map();this.hits=0;this.misses=0}
 get(key,pixels,now){
  const q=this.entries.get(key);
  if(q&&now>=q.at&&now-q.at<=this.ttl&&q.pixels.length===pixels.length&&q.pixels.every((x,i)=>x===pixels[i])){
   this.hits++;return JSON.parse(q.value)
  }
  this.misses++;return null;
 }
 put(key,pixels,value,now){
  if(value==null)return;
  this.entries.delete(key);
  this.entries.set(key,{pixels:new Uint8ClampedArray(pixels),value:JSON.stringify(value),at:now});
  while(this.entries.size>this.limit)this.entries.delete(this.entries.keys().next().value)
 }
}
// A single observation may be complete enough to enter the temporal gate.
// This never confirms a position or authorizes inference.
function assessLive({mode,side,seat,counts={},fields=[],edits={},constraints,guard=false}){
 const missing=[];
 const add=(id,title,reason='未判定')=>missing.push({id,title,reason});
 const opening=mode==='opening';
 if(!opening&&mode!=='battle')return {eligible:false,missing:[{id:'scene',title:'対戦画面',reason:'未判定'}]};
 if(opening&&![0,1].includes(seat))add('seat','先後');
 if(!opening&&!['own','opp'].includes(side))add('side','手番');
 if(guard&&constraints?.issues?.some(x=>x.hard))add('constraints','制約','矛盾');
 const required=new Map();
 for(const [zone,title] of Object.entries({hand:'手札',own:'自分の場',opp:'相手の場'})){
   if(opening&&zone!=='hand')continue;
   const n=counts[zone];
   if(!Number.isInteger(n)||n<0||n>(zone==='hand'?9:5)||(opening&&n!==4)){
     add(zone,title+'の枚数');continue;
   }
   for(let i=0;i<n;i++){
     const id=zone+n+'_'+i;
     required.set(id,title+(i+1));
     if(!opening&&zone==='hand')required.set(id+'_cost',title+(i+1)+' 現コスト');
   }
 }
 if(!opening)for(const i of [0,1])for(const k of ['hp','pp','maxpp','ep','sep'])required.set('n'+i+k,(i?'相手':'自分')+' '+k);
 for(const f of fields)if(f.card||f.z)required.set(f.id,f.title||f.id);
 const index=new Map(fields.map(f=>[f.id,f]));
 for(const [id,label] of required){
   const f=index.get(id),e=edits[id],title=f?.title||label;
   if(!f||e?.value==null||e.conflict){
     add(id,title,e?.observedId!=null?'対象外 #'+e.observedId:e?.conflict?'認識不一致':'未判定');
   }else if(!Number.isInteger(e.value)||(f.card?e.value<=0:
       e.value<f.min||e.value>(['ep','sep'].includes(f.key)?2:f.max))){
     add(id,title,'範囲外');
   }
 }
 return {eligible:missing.length===0,missing};
}
// Bounds are conservative across both seats. No claim about recovery or exceptional effects.
function earlyEstimates({mode,side,edits:e,counts,seat,players}){
 const hints={};
 if(mode!=='battle'||side!=='own'||![0,1].includes(seat))return hints;
 const read=id=>e[id]&&!e[id].estimated&&!e[id].conflict?e[id].value:null;
 const a=read('n0maxpp'),b=read('n1maxpp');
 if(!Number.isInteger(a)||a<1||a>6||b!==a-1+seat)return hints;
 const missing=id=>e[id]&&e[id].value==null&&!e[id].conflict;
 for(const [j,turn] of [a,b].entries()){
   const prev=players?.[j],manual=read('n'+j+'turn');
   if(prev?.turn>turn||manual!=null&&manual!==turn)return {};
   for(const [k,unlock] of [['ep',5],['sep',7]]){
     const id='n'+j+k;
     if(turn<unlock-(j^seat)&&missing(id)&&prev?.[k]===2)hints[id]=2;
   }
 }
 if(a===1&&b===0&&read('n0pp')===0&&read('n1pp')===0&&counts.hand===4&&
    counts.own===1&&counts.opp===0&&read('own1_0')===10503210&&missing('own1_0_count')&&
    !players[0].board?.length)hints.own1_0_count=5;
 return hints;
}
function previewAllowed(scene,check){
 if(!check||scene?.scene!=='battle'||scene.side!=='own')return false;
 return check.missing.every(m=>m.reason==='未判定'&&/^(n[01]s?ep|(own|opp)[1-5]_[0-4]_count)$/.test(m.id));
}
/* Only direct readings can vote. A missing reading is never a new vote. */
class FrameWindow13{
 constructor(){this.reset()}
 reset(){this.scope=null;this.rows=new Map();this.frame=null;this.at=null}
 start(scope,frame,at){
   if(this.scope!==scope||at<this.at||at-this.at>1500)this.reset();
   if(this.frame!=null&&frame<=this.frame)return false;
   this.scope=scope;this.at=at;this.frame=frame;return true;
 }
 read(id,e,patch){
   const old=this.rows.get(id);
   if(!patch||e?.conflict||e?.observedId!=null||e?.estimated||e?.teach){this.rows.delete(id);return null}
   let rows=(old||[]).filter(r=>this.at-r.at<=1500);
   if(rows.length){
     const p=rows[0].patch;
     let sum=0,peak=0;
     if(p.length!==patch.length)rows=[];
     else{
       for(let i=0;i<p.length;i++){const d=Math.abs(p[i]-patch[i]);sum+=d;peak=Math.max(peak,d)}
       if(sum>3*p.length||peak>27)rows=[];
     }
   }
   if(e?.value!=null){
     if(!Number.isInteger(e.value)){this.rows.delete(id);return null}
     if(rows.length&&rows[0].value!==e.value)rows=[];
     if(rows.at(-1)?.frame!==this.frame)rows.push({value:e.value,at:this.at,frame:this.frame,patch});
     this.rows.set(id,rows.slice(-5));return null;
   }
   this.rows.set(id,rows);
   if(rows.length<2||this.at-rows.at(-1).at>950)return null;
   return {value:rows[0].value,source:'複数画像から補完',merged13:rows.length,estimated:true};
 }
}
// Require the same identifiable unit and an EP/SEP debit, twice on each side.
// Preserve order. Only use a pair shared by every best alignment.
// A matching visible cost breaks ties but a changed cost is legal.
function hand14(old,now){
 const memo=new Map();
 function solve(i,j){
   if(i===old.length||j===now.length)return {score:0,pairs:[]};
   const key=i+':'+j;
   if(memo.has(key))return memo.get(key);
   const choices=[solve(i+1,j),solve(i,j+1)];
   if(old[i].id===now[j].id){
     const r=solve(i+1,j+1);
     choices.push({score:r.score+16+Number(Number.isInteger(old[i].cost)&&old[i].cost===now[j].cost),
       pairs:[i*10+j,...r.pairs]});
   }
   const score=Math.max(...choices.map(c=>c.score));
   const best=choices.filter(c=>c.score===score);
   const pairs=best[0].pairs.filter(k=>best.every(c=>c.pairs.includes(k)));
   const result={score,pairs};memo.set(key,result);return result;
 }
 const out=now.map(()=>null);
 for(const k of solve(0,0).pairs)out[k%10]=Math.floor(k/10);
 return out;
}
function stage14(before,after,stage){
 // An unchanged row can contain multiple copies. Exactly one advances.
 if(before.length!==after.length)return false;
 let changes=0;
 for(let i=0;i<before.length;i++){
   const [id,e]=before[i], [next,v]=after[i];
   if(!id||id!==next)return false;
   if(e===v)continue;
   if(e!==0||v!==stage)return false;
   changes++;
 }
 return changes===1;
}
// Board order is preserved when cards leave and survivors close gaps.
// Keep only pairs present in every highest-scoring alignment (max five slots).
function board15(old,now){
 const result=now.map(()=>null);
 if(!old||old.length>5||now.length>5)return result;
 const known=v=>Number.isInteger(v);
 function score(a,b){
   if(!a.id||a.id!==b.id||a.unit!==b.unit)return -1;
   if(known(a.evo)&&known(b.evo)&&a.evo>0&&a.evo!==b.evo)return -1;
   let s=100;
   for(const [k,n] of [['evo',8],['atk',5],['hp',3],['count',4]]){
     if(known(a[k])&&known(b[k])&&a[k]===b[k]&&
        old.every(o=>o.id!==a.id||known(o[k]))&&now.every(o=>o.id!==b.id||known(o[k])))s+=n;
   }
   return s;
 }
 let best=-1;
 const pairs=[];
 function visit(i,start,total){
   if(i===now.length){
     if(total>best){best=total;for(let k=0;k<i;k++)result[k]=pairs[k]}
     else if(total===best)for(let k=0;k<i;k++)if(result[k]!==pairs[k])result[k]=null;
     return;
   }
   pairs[i]=null;visit(i+1,start,total);
   for(let j=start;j<old.length;j++){
     const s=score(old[j],now[i]);
     if(s<0)continue;
     pairs[i]=j;visit(i+1,j+1,total+s);
   }
 }
 visit(0,0,0);
 return result;
}

class Combat14{
 constructor(){this.reset()}
 reset(){this.last=null;this.pending=null}
 read(cur,at,frame){
   if(!cur||!Number.isInteger(cur.turn)||!cur.own){this.reset();return []}
   if(this.last&&(this.last.turn!==cur.turn||at-this.last.at>6000||at<=this.last.at))this.reset();
   const sig=JSON.stringify(cur),q=this.pending;
   this.pending={sig,at,frame};
   const p=this.last,rows=cur.own;
   const flags=rows.map(()=>({}));
   const same=p&&p.own.length===rows.length&&rows.every((o,i)=>o.id===p.own[i].id);
   const map=board15(p?.own,rows);
   const lost=[];
   rows.forEach((o,i)=>{
     if(!o.unit)return;
     const old=p?.own.filter(a=>a.id===o.id);
     const a=map[i]!=null?p.own[map[i]]:null;
     const f=flags[i];
     if(old?.length===0){f.fresh=true;f.spent=false}
     if(a&&!(a.evo>0&&o.evo===0)){
       if(a.fresh!=null)f.fresh=a.fresh;
       if(a.spent!=null)f.spent=a.spent;
       if(a.evo>0&&o.evo==null&&o.atk===a.atk&&o.hp===a.hp)f.evo=a.evo;
       if(a.light&&o.light===''){
         delete f.spent;
         lost.push(i);
       }
     }
     if(o.light)f.spent=false;
     if(o.fresh!=null)f.fresh=o.fresh;
   });
   if(same&&map.every((j,i)=>i===j)&&lost.length===1&&p.pp!=null&&p.pp===cur.pp&&p.hand!=null&&p.hand===cur.hand&&
      rows.every((o,i)=>o.atk===p.own[i].atk&&o.evo===p.own[i].evo)){
     const i=lost[0],o=rows[i],a=p.own[i],b=p.opp,c=cur.opp;
     const face=p.hp!=null&&cur.hp!=null&&p.hp-cur.hp===o.atk&&a.hp===o.hp;
     const hit=(t)=>t.unit&&t.hp>0&&a.hp>0&&o.hp>0&&a.hp-o.hp===t.atk;
     let trade=false;
     if(b&&c&&p.hp!=null&&cur.hp===p.hp){
       if(b.length===c.length){
         const diff=b.filter((t,j)=>t.hp!==c[j].hp);
         trade=diff.length===1&&hit(diff[0])&&b.every((t,j)=>t.id===c[j].id&&
           (t.hp===c[j].hp||c[j].hp>0&&t.hp-c[j].hp===o.atk));
       }else if(b.length===c.length+1){
         const targets=b.filter((t,j)=>hit(t)&&o.atk>=t.hp&&b.filter((_,k)=>k!==j)
           .every((u,k)=>u.id===c[k].id&&u.hp===c[k].hp));
         trade=targets.length===1;
       }
     }
     if(o.atk>0&&(face||trade))flags[i].spent=true;
   }
   if(q&&q.sig===sig&&q.frame!==frame&&at>q.at&&at-q.at<=1800){
     this.last={...cur,at,own:rows.map((o,i)=>({...o,...flags[i]}))};
   }
   return flags;
 }
}

class Evolution13{
 constructor(){this.reset()}
 reset(){this.key=null;this.used=null;this.prev=null;this.pending=null}
 observe({side,turn,ep,sep,units,at}){
   if(side==='opp'){this.reset();return}
   if(side!=='own'||!Number.isInteger(turn))return;
   if(this.key!==turn){this.reset();this.key=turn}
   const valid=v=>Number.isInteger(v)&&v>=0&&v<=2;
   if(this.used||(!valid(ep)&&!valid(sep))||!units)return;
   const sig=JSON.stringify([ep,sep,units]);
   const last=this.pending;this.pending={sig,at};
   if(!last||sig!==last.sig||at<=last.at||at-last.at>1800)return;
   const p=this.prev;
   if(p&&at>p.at&&at-p.at<=6000){
     const debit=(a,b)=>valid(a)&&valid(b)&&a-b===1;
     const same=(a,b)=>a===b||a==null||b==null;
     const stage=debit(p.ep,ep)&&same(p.sep,sep)?1:debit(p.sep,sep)&&same(p.ep,ep)?2:0;
     if(stage&&(stage14(p.units,units,stage)||units.some(([id,e])=>id&&e===stage&&units.filter(u=>u[0]===id).length===1&&
        p.units.filter(u=>u[0]===id).length===1&&p.units.some(u=>u[0]===id&&u[1]===0))))this.used=true;
   }
   this.prev={ep,sep,units,at};
 }
}
function scenario13(scene,check){
 if(scene?.scene!=='battle'||scene.side!=='own'||check?.missing.length!==1)return null;
 const m=check.missing[0];
 return m.reason==='未判定'&&/^n1(hp|pp|ep|sep)$/.test(m.id)?m.id.slice(2):null;
}

function turn13(edits,player){
 const turn=edits.n0turn?.value;
 if(Number.isInteger(turn))return turn;
 const max=edits.n0maxpp;
 if(max?.conflict||max?.estimated||max?.value!==player.maxpp||!Number.isInteger(player.turn))return null;
 return player.turn;
}
return {board15,Combat14,hand14,turn13,FrameWindow13,Evolution13,scenario13,earlyEstimates,previewAllowed,Gate,diff,regionDiff,black,DEFAULTS,SIMPLE_OPTIONS,SIMPLE_REGIONS,RegionWindows,ExactCropCache,assessLive};
});
