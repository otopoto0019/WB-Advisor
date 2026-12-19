/* Temporal event evidence, independent of the full-position acceptance gate.
   All image-derived events are candidates. No direct writes to NN state. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.WBEvents=api})(globalThis,()=>{
'use strict';
const cp=x=>structuredClone(x),eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const zones=['hand','own','opp'],numeric=['hp','pp','maxpp','ep','sep','turn','hand_size','deck_size','shadows'];
function read(snapshot,regions=null){
 const s=snapshot;if(!s||s.mode!=='battle'||s.detailCandidate||!['own','opp'].includes(s.side))return null;
 const stable=name=>!regions||regions[name]?.stable===true;
 if(!stable('right_hud'))return null;
 const v={side:s.side};
 if(stable('left_hud')&&Number.isInteger(s.handEvidence))v['p0.hand_size']=s.handEvidence;
 for(const f of s.fields||[]){
  const e=s.edits?.[f.id];if(!e||e.value==null||e.estimated||e.conflict||e.observedId!=null)continue;
  // Only an explicitly observed boolean, never derive from seat or PP.
  if(!f.card&&!f.z&&[0,1].includes(f.seat)&&f.key==='extra'&&typeof e.value==='boolean'&&stable('right_hud'))v[`p${f.seat}.extra`]=e.value;
  if(!f.card&&!f.z&&[0,1].includes(f.seat)&&numeric.includes(f.key)&&Number.isInteger(e.value)){
   const region=f.key==='hp'?(f.seat?'opponent_leader':'own_leader'):['pp','maxpp','ep','sep','turn'].includes(f.key)?'right_hud':f.key==='hand_size'&&f.seat===1?'opponent_hand':'left_hud';
   if(stable(region))v[`p${f.seat}.${f.key}`]=e.value;
  }
 }
 for(const z of zones){
  if(!stable({hand:'own_hand',own:'own_board',opp:'opponent_board'}[z]))continue;
  const n=s.counts?.[z];if(!Number.isInteger(n)||n<0||n>(z==='hand'?9:5))continue;
  const fs=(s.fields||[]).filter(f=>f.card&&f.z===z);
  if(fs.length!==n)continue;
  const es=fs.map(f=>s.edits?.[f.id]);
  if(es.some(e=>!e||!Number.isInteger(e.value)||e.value<=0||e.observedId!=null||e.estimated||e.conflict))continue;
  v[z]=es.map(e=>e.value);
  if(z==='hand'){
   for(const f of s.fields.filter(f=>!f.card&&f.z===z&&f.key==='cost')){
    const e=s.edits?.[f.id],id=es[f.i]?.value;
    if(id&&v.hand.filter(x=>x===id).length===1&&Number.isInteger(e?.value)&&!e.estimated&&!e.conflict)v['hand.'+id+'.cost']=e.value;
   }
   continue;
  }
  // Read individual values only for identifiable cards; absence is not false.
  for(let i=0;i<es.length;i++){
   const id=es[i].value;if(es.filter(e=>e.value===id).length!==1)continue;
   for(const k of ['evo','spent','fresh','granted_ward','bane'])if(es[i][k]!=null)v[`${z}.${id}.${k}`]=es[i][k];
   if(z==='own'&&s.side==='own'&&typeof es[i].attackGlow==='boolean')v[`${z}.${id}.attackGlow`]=es[i].attackGlow;
  }
  // numeric slots are tied to the corresponding card's explicit field order
  for(const k of ['atk','hp','count']){
   const ns=(s.fields||[]).filter(f=>!f.card&&f.z===z&&f.key===k);
   ns.forEach((f,j)=>{
    const i=Number.isInteger(f.i)?fs.findIndex(q=>q.i===f.i):ns.length===n?j:-1;
    if(i<0)return;
    const e=s.edits?.[f.id],id=es[i].value;if(es.filter(q=>q.value===id).length===1&&e?.value!=null&&!e.estimated&&!e.conflict&&Number.isInteger(e.value))v[`${z}.${id}.${k}`]=e.value});
  }
 }
 for(const z of ['own','opp'])if(stable(z==='own'?'left_hud':'right_hud')&&s.crestObs?.[z]?.complete&&Array.isArray(s.crestObs[z].items))v[z+'.crests']=s.crestObs[z].items.map(x=>x.id);
 return v;
}
function subtract(a,b){let r=b.slice();return a.filter(x=>{const i=r.indexOf(x);if(i<0)return true;r.splice(i,1);return false})}
function classify(a,b){
 const changes=Object.keys(b).filter(k=>!k.endsWith('.attackGlow')&&Object.hasOwn(a,k)&&!eq(a[k],b[k])).map(k=>({path:k,before:a[k],after:b[k]}));
 const events=[],add=(kind,detail)=>events.push({kind,...detail});
 const turn=changes.find(c=>c.path==='side');
 if(turn)add('turn_transition',{from:turn.before,to:turn.after});
 const removed={},added={};
 for(const z of zones)if(Array.isArray(a[z])&&Array.isArray(b[z])){
  removed[z]=subtract(a[z],b[z]);added[z]=subtract(b[z],a[z]);
  if(removed[z].length||added[z].length)add(z==='hand'?'hand_change':'board_change',{zone:z,removed:removed[z],added:added[z]});
 }
 const delta=a['p0.deck_size']-b['p0.deck_size'];
 if(a.side==='own'&&b.side==='own'&&delta>0&&Array.isArray(a.hand)&&Array.isArray(b.hand)){
   const possible=(added.own||[]).filter(id=>a.hand.includes(id));
   if(removed.hand.length||possible.length)add('play_draw_candidate',{removed:removed.hand,added:added.hand,
     possible,deckDecrease:delta,ambiguous:true});
 }
 if(removed.hand?.length&&added.own?.length){
  const ids=removed.hand.filter(id=>added.own.includes(id));
  if(ids.length)add('play_or_summon',{ids});
 }
 if(added.hand?.length)add('draw_generate_or_bounce',{ids:added.hand});
 if(removed.hand?.length&&!added.own?.length)add('play_fuse_or_discard',{ids:removed.hand});
 for(const z of ['own','opp']){
  if(added[z]?.length)add('summon_or_transform',{zone:z,ids:added[z]});
  if(removed[z]?.length)add('destroy_banish_bounce_or_transform',{zone:z,ids:removed[z]});
 }
 for(const c of changes){
  const [z,id,k]=c.path.split('.');
  if(['own','opp'].includes(z)&&k==='evo')add('evolution_change',{zone:z,id:+id,before:c.before,after:c.after});
  if(['own','opp'].includes(z)&&k==='spent'&&c.before===false&&c.after===true)add('attack_or_spent_change',{zone:z,id:+id});
  if(['own','opp'].includes(z)&&['atk','hp'].includes(k))add('unit_stat_change',{zone:z,id:+id,stat:k,before:c.before,after:c.after});
  if(c.path.endsWith('.hp')&&z.startsWith('p'))add('leader_hp_change',{zone:z,before:c.before,after:c.after});
  if(c.path.endsWith('.crests'))add('crest_change',{zone:z,before:c.before,after:c.after});
 }
 // Independent positive attack cue: one uniquely identifiable own follower
 // loses its attack glow while observed damage equals its attack. No glow-only
 // inference, no simultaneous hand/extra/evolution change, no second marker.
 const sameOwn=Array.isArray(a.own)&&Array.isArray(b.own)&&eq(a.own,b.own);
 const sameHand=Array.isArray(a.hand)&&Array.isArray(b.hand)&&eq(a.hand,b.hand);
 const sameOpp=Array.isArray(a.opp)&&Array.isArray(b.opp)&&eq(a.opp,b.opp);
 if(a.side==='own'&&b.side==='own'&&sameOwn&&sameHand&&sameOpp&&
   !changes.some(c=>/^p[01]\.(turn|pp|maxpp|ep|sep|extra)$/.test(c.path)||/\.evo$/.test(c.path))&&
   !events.some(e=>e.kind==='attack_or_spent_change'||e.kind==='evolution_change')){
   const lost=a.own.filter(id=>a.own.filter(x=>x===id).length===1&&a[`own.${id}.attackGlow`]===true&&b[`own.${id}.attackGlow`]===false);
   if(lost.length===1){const id=lost[0],atk=a[`own.${id}.atk`];
    const hp=a['p1.hp'],after=b['p1.hp'];
    if(Number.isInteger(atk)&&atk>0&&b[`own.${id}.atk`]===atk&&Number.isInteger(hp)&&Number.isInteger(after)&&hp-after===atk)
      add('attack_visual_candidate',{zone:'own',id,target:'leader',reason:'発光消失・相手体力差一致。能力ダメージ等は排除不能'});
   }
 }
 return {changes,events};
}
// A reference identifies an observation, never a proven physical instance.
function fieldPaths(v){
 const out={};
 if(v?.side!=='own')return out;
 for(const [key,x] of Object.entries(v)){
   const m=/^p([01])\.(\w+)$/.exec(key);
   if(m)out['players.'+m[1]+'.'+m[2]]=x;
 }
 for(const [z,path] of Object.entries({hand:'hand',own:'players.0.board',opp:'players.1.board'})){
   if(!Array.isArray(v[z]))continue;
   out[path]=v[z];
   v[z].forEach((id,i)=>{
     const base=path+'.'+i+'.';
     out[base+'id']=id;
     if(v[z].filter(x=>x===id).length!==1)return;
     for(const k of ['atk','hp','evo','count','cost','spent','fresh','granted_ward','bane']){
       const x=v[z+'.'+id+'.'+k];
       if(x!=null)out[base+k]=x;
     }
   });
 }
 return out;
}
class Instances{
 constructor(){this.serial=0;this.slots={}}
 bind(state){
   const groups={hand:state.hand,own:state.players[0].board,opp:state.players[1].board};
   if(!zones.every(z=>eq(this.slots[z]?.map(x=>x.id),groups[z].map(x=>Math.abs(x.id)))))return false;
   for(const z of zones)for(const slot of this.slots[z]){
     slot.origins=groups[z].flatMap((card,i)=>Math.abs(card.id)===slot.id?[card._instance||z+'#'+i]:[]);
   }
   return true;
 }
 update(v,at){
  for(const z of zones){
   if(!Array.isArray(v[z])){delete this.slots[z];continue}
   const old=this.slots[z]||[];
   this.slots[z]=v[z].map((id,slot)=>{
    const prior=old.filter(x=>x.id===id),many=v[z].filter(x=>x===id).length>1;
    const links=prior.map(x=>x.ref);
    const ambiguous=many||prior.length!==1;
    const ref=!ambiguous&&!prior[0].ambiguous?prior[0].ref:'obs'+(++this.serial);
    const origins=[...new Set(prior.flatMap(x=>x.origins||[]))];
    return {ref,id,slot,at,links,origins,ambiguous:many||prior.length>1||origins.length>1,status:'candidate'};
   });
  }
 }
}
function compareProjection(state,v){
 const bad=[];
 if(!state||v?.side!=='own')return bad;
 const check=(key,expected)=>{
   if(expected!=null&&Object.hasOwn(v,key)&&!eq(expected,v[key]))bad.push({key,expected,observed:v[key]});
 };
 check('p0.hand_size',state.hand?.length);
 for(const [j,p] of state.players.entries()){
   for(const k of numeric)if(k!=='hand_size'||j!==0)check('p'+j+'.'+k,p[k]);
 }
 for(const [z,items] of [['hand',state.hand],['own',state.players[0].board],['opp',state.players[1].board]]){
   if(!Array.isArray(items)||!Array.isArray(v[z]))continue;
   const ids=items.map(x=>Math.abs(x.id));
   if(!eq(ids,v[z])){
     if(z==='hand'||subtract(ids,v[z]).length||ids.length!==v[z].length)check(z,ids);
     continue;
   }
   items.forEach((x,i)=>{
    if(ids.filter(y=>y===ids[i]).length!==1)return;
    for(const k of z==='hand'?['cost']:['atk','hp','count','evo','fresh','spent'])check(z+'.'+ids[i]+'.'+k,x[k]);
   });
 }
 return bad;
}
class Tracker{
 constructor({maxGap=2500,minInterval=100,bridgeGap=15000}={}){this.maxGap=maxGap;this.minInterval=minInterval;this.bridgeGap=bridgeGap;this.reset()}
 reset(){this.stableNow=null;this.instances=new Instances();this.gapSerial=0;this.drawGaps=0;this.pending=null;this.last=null;this.anchor=null;this.clock=null;this.frame=null;this.records=[];this.gaps=[];this.engine=[];this.stats={samples:0,usable:0,matched:0,changes:0,engineAttempts:0}}
 gap(reason,at=null){
  this.stableNow=null;this.instances.slots={};this.gapSerial++;
  // A gap does not prove an action. Retain only a bounded comparison anchor
  // for temporary in-match animation/occlusion, never across match/source reset.
  if(['nonbattle','nonbattle_or_occluded','time_gap'].includes(reason)){
   if(this.last)this.anchor=cp(this.last);
  }else this.anchor=null;
  this.pending=null;this.last=null;this.clock=null;this.frame=null;this.gaps.push({reason,at});if(this.gaps.length>300)this.gaps.shift()}
 push(snapshot,at,frame,regions=null){
  this.stableNow=null;
  if(!Number.isFinite(at)||frame==null)return null;
  if(this.frame===frame)return null;
  if(this.clock!==null&&(at<=this.clock||at-this.clock>this.maxGap))this.gap('time_gap',at);
  this.clock=at;this.frame=frame;this.stats.samples++;
  const v=read(snapshot,regions);if(!v){this.gap('nonbattle_or_occluded',at);return null}
  this.stats.usable++;
  if(v.side!=='own'||!Array.isArray(v.hand)||!Number.isInteger(v['p0.deck_size']))this.drawGaps++;
  if(this.pending&&this.pending.v.side!==v.side)this.instances.slots={};
  for(const z of zones)if(!v[z])delete this.instances.slots[z];
  const prev=this.pending;this.pending={v,at,frame};
  if(this.last)for(const k of Object.keys(this.last.v))if(!Object.hasOwn(v,k))delete this.last.v[k];
  if(!prev||at-prev.at<this.minInterval||prev.frame===frame)return null;
  const stable={};for(const k of Object.keys(v))if(Object.hasOwn(prev.v,k)&&eq(v[k],prev.v[k]))stable[k]=cp(v[k]);
  // Missing evidence invalidates that field immediately, but a changed value
  // needs a second matching read before replacing the previous stable value.
  if(!stable.side)return null;
  this.stableNow=stable;
  this.stats.matched++;
  // Keep previous candidates through one changing frame, never through a missing zone.
  const observed={...stable};
  for(const z of zones)if(!observed[z]&&v[z]&&this.instances.slots[z])observed[z]=this.instances.slots[z].map(x=>x.id);
  this.instances.update(observed,at);
  const old=this.last,anchor=!old&&this.anchor&&at-this.anchor.at<=this.bridgeGap&&at>this.anchor.at?this.anchor:null;
  this.anchor=null;this.last={v:{...(old?.v||{}),...stable},at};
  const base=old||anchor;if(!base)return null;
  const {changes,events}=classify(base.v,stable);
  if(!changes.length)return null;
  const r={id:'event-'+this.stats.changes,from:base.at,to:at,status:'candidate',gap:!!anchor,values:cp(stable),instances:cp(this.instances.slots),changes,events,reason:anchor?'観測欠落前後の差分。行動の順序・原因は不明':'複数フレームの観測差分。複数行動・見えない効果を排除できない'};
  this.stats.changes++;this.records.push(r);if(this.records.length>500)this.records.shift();return r;
 }
 mark(session){
  // Require two agreeing observations of all three ID sequences; missing fields are not stable.
  const v=this.last?.v,p=this.pending?.v;
  if(!v||!p||v.side!=='own'||p.side!=='own'||!zones.every(k=>Array.isArray(v[k])&&eq(v[k],p[k])))return null;
  if(Object.keys(p).some(k=>Object.hasOwn(v,k)&&!eq(v[k],p[k])))return null;
  const values=cp(v);if(!Number.isInteger(p['p0.deck_size'])||p['p0.deck_size']!==v['p0.deck_size'])delete values['p0.deck_size'];
  return cp({session,instances:this.instances.slots,cursor:this.stats.changes,gaps:this.gapSerial,drawGaps:this.drawGaps,at:this.last.at,values});
 }
 recordEngine(r){this.stats.engineAttempts++;this.engine.push(cp(r));if(this.engine.length>100)this.engine.shift()}
 export(){return cp({instances:this.instances.slots,engine:this.engine,format:'wb-event-candidates-v1',stats:this.stats,records:this.records,gaps:this.gaps})}
}
return {read,classify,Tracker,Instances,compareProjection,fieldPaths};
});
