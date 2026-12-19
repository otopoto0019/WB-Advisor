/* Phase 1: pure, local state reducer. Evidence is explicit; no automatic game control. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.WBState=api})(typeof globalThis!=='undefined'?globalThis:this,()=>{
'use strict';
const FORMAT='wb-state-sync-v1',clone=x=>structuredClone(x),eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const P=['hp','max_hp','pp','maxpp','ep','sep','turn','extra','evolved','combo','faith','rally','experiments','drakes','acted','evidence_acted','experiment_storm','deck_size','shadows','crest_pp','face','last_face','heal_penalty_used','crest_evolved','orca_given','inquiry_step','evo_faith','enhance_faith','gold_mode','played_costs','artifacts','faith_cards','destroyed','dead_amulets','crests'];
const H=['id','cost','boosts','atk','hp','fusion','materials','fusion_turn','temporary','rush','storm','bane','granted_ward','discount','fused','fused_this_turn','drain'];
const U=['id','atk','hp','granted_ward','hidden','storm','attacks','last_words','bane','lost_ward','aura','intimidate','spell_used','attack_limit','fused','turn_bonus','barrier','attack_locked','revivals','rush','drain','fresh','spent','evo','silenced','buff_turn','double_attack','orca_bonus','vanish_at_end'];
const A=['id','count','used','stage'];
const zones=['hand','players.0.board','players.1.board'];
const get=(d,p)=>p.split('.').reduce((o,k)=>o?.[k],d);
const put=(d,p,v)=>{const a=p.split('.'),k=a.pop(),o=a.length?get(d,a.join('.')):d;if(!o||['__proto__','constructor','prototype'].includes(k))throw Error('invalid path');o[k]=clone(v)};
function fields(d){let a=['seat','mulligan','hand'];if(d.mulligan){d.hand.forEach((_,i)=>a.push('hand.'+i+'.id'));return a}
 a.push('history');for(let i=0;i<2;i++){let p='players.'+i;a.push(p+'.board',...P.map(k=>p+'.'+k));if(i)a.push(p+'.hand_size');}
 for(const z of zones)(get(d,z)||[]).forEach((o,i)=>{let keys=z==='hand'?H:('count'in o?A:U);for(const k of keys){if(z==='hand'&&['materials','fusion_turn'].includes(k)&&!o.fusion)continue;a.push(z+'.'+i+'.'+k)}});return a}
// Zone entries are verified by their ordered IDs, not by hidden attributes.
function value(d,p){if(zones.includes(p))return (get(d,p)||[]).map(o=>o.id);return get(d,p)??null}
function record(d,p,status,source,at){return {value:clone(value(d,p)),status,source,at,observedAt:Date.now()}}
function newMeta(d,mode='observed'){return {format:FORMAT,mode,revision:0,nextId:1,fields:{},events:[],candidates:[],reference:false}}
function assign(d,m){for(const z of zones)for(const o of get(d,z)||[]){if(!o._instance)o._instance='c'+m.nextId++}}
function validate(d){if(!d||![0,1].includes(d.seat)||typeof d.mulligan!=='boolean'||!Array.isArray(d.hand)||d.hand.length>9||!Array.isArray(d.players)||d.players.length!==2||!Array.isArray(d.history)||d.players.some(p=>!Array.isArray(p.board)||p.board.length>5||!Array.isArray(p.crests)||p.crests.length>5))throw Error('局面形式不正');return d}
function begin(d,source='unverified'){d=validate(clone(d));delete d._sync;for(const z of zones)for(const o of get(d,z)||[])delete o._instance;const m=d._sync=newMeta(d);assign(d,m);for(const p of fields(d))m.fields[p]=record(d,p,'unknown',source,0);return d}
function match(old,items){const used=new Set(),out=[];const counts=(a,id)=>a.filter(x=>x.id===id).length;
 for(const x of items){const exact=x._instance&&old.find(o=>o._instance===x._instance&&o.id===x.id&&!used.has(o._instance));const candidates=old.filter(o=>o.id===x.id&&!used.has(o._instance));const one=exact||(candidates.length===1&&counts(items,x.id)===1?candidates[0]:null);if(one)used.add(one._instance);out.push({one,exact:!!exact,candidates:one?[]:candidates.map(o=>o._instance)})}return out}
function capture(previous,next,evidence={},options={}){
 const base=options.reset?begin(next):!previous._sync?begin(previous):clone(previous);const d=validate(clone(next));const m=clone(base._sync);m.revision++;m.reference=false;m.mode='observed';m.candidates=options.reset?[]:(m.candidates||[]).filter(c=>!zones.some(z=>Object.hasOwn(evidence,z)&&c.path.startsWith(z+'.')));const at=m.revision,seen=new Set(Object.keys(evidence)),mapping={};
 const changed=!!(options.unobservedGap||options.reset||base.seat!==d.seat||base.mulligan!==d.mulligan||base.players.some((p,i)=>p.turn!==d.players[i].turn)||[...seen].some(p=>!eq(value(base,p),value(d,p))));
 for(const z of zones){const old=options.reset?[]:get(base,z)||[],items=get(d,z)||[],selected=seen.has(z);if(!selected)continue;if(z==='hand'&&!options.reset&&options.hand14){
   const blocked=new Set((base._sync.candidates||[]).filter(c=>c.possible.length>2||c.alternatives?.length>1).map(c=>c.path));
   options.hand14.forEach((j,i)=>{
     if(j!=null&&items[i]?.id===old[j]?.id&&!blocked.has('hand.'+j))items[i]._instance=old[j]._instance;
   });
  }
  const links=options.board15?.[z];
  if(links&&!options.reset&&z!=='hand'){
    const blocked=new Set((base._sync.candidates||[]).filter(c=>c.alternatives?.length>1).map(c=>c.path));
    links.forEach((j,i)=>{
      if(j!=null&&items[i]&&old[j]?.id===items[i].id&&!blocked.has(z+'.'+j))
        items[i]._instance=old[j]._instance;
    });
  }
  const ms=match(old,items);
  // A regressed evolution stage indicates a replacement, even for a unique ID.
  if(links)ms.forEach((m,i)=>{
    if(m.one&&links[i]==null&&m.one.evo>0&&seen.has(z+'.'+i+'.evo')&&m.one.evo!==items[i].evo)
      ms[i]={one:null,exact:false,candidates:[m.one._instance]};
  });
  items.forEach((x,i)=>{const {one,exact,candidates}=ms[i],prefix=z+'.'+i,observed=clone(x);if(one){const oi=old.indexOf(one);x._instance=one._instance;mapping[prefix]=z+'.'+oi;for(const [k,v] of Object.entries(one))if(k!=='_instance'&&!seen.has(prefix+'.'+k))x[k]=clone(v);if(!eq(x.cost,one.cost))delete x._raw_attrs; if(!exact)m.candidates.push({path:prefix,possible:[one._instance,'new'],reason:'同一IDの継続候補',observed,alternatives:[clone(one)]});}else{const transferred=options.transfer&&x._instance&&zones.filter(q=>q!==z).flatMap(q=>get(base,q)||[]).find(o=>o._instance===x._instance&&o.id===x.id);if(!transferred)delete x._instance;delete x._raw_attrs;if(candidates.length)m.candidates.push({path:prefix,possible:[...candidates,'new'],reason:'同名個体の対応不明',observed,alternatives:old.filter(o=>candidates.includes(o._instance)).map(clone)})}})
 }
 // Retain earlier unresolved identities when a second capture still cannot disambiguate.
 if(!options.reset)for(const c of m.candidates){if(!c.alternatives)continue;const z=zones.find(z=>c.path.startsWith(z+'.'));for(const prev of base._sync.candidates||[]){if(!prev.path.startsWith(z+'.')||prev.observed?.id!==c.observed.id)continue;for(const a of prev.alternatives||[])if(!c.alternatives.some(x=>x._instance===a._instance)){c.alternatives.push(clone(a));if(!c.possible.includes(a._instance))c.possible.push(a._instance)}}}
 d._sync=m;assign(d,m);const oldFields=base._sync.fields;m.fields={};
 for(const p of fields(d)){const prefix=p.split('.').slice(0,p.startsWith('hand.')?2:4).join('.'),z=zones.find(z=>p.startsWith(z+'.')),oldPath=mapping[prefix]?mapping[prefix]+p.slice(prefix.length):p;const prev=oldFields[oldPath];
  let status='unknown',source='not_observed';if(seen.has(p)){status=evidence[p];source='capture';if(!changed&&prev?.status==='confirmed'&&prev.source==='manual_review'&&eq(prev.value,value(d,p))&&(!z||!seen.has(z)||mapping[prefix]&&get(base,oldPath.split('.').slice(0,-1).join('.'))?._instance===get(d,prefix)?._instance)){status='confirmed';source='manual_review'}}else if(prev&&eq(prev.value,value(d,p))&&(!z||!seen.has(z)||mapping[prefix])){status=changed&&prev.status==='confirmed'?'stale':prev.status;source=changed?'unobserved_after_change':prev.source;if(z&&seen.has(z)&&mapping[prefix]&&status==='confirmed'&&!(source==='manual_review'&&!changed&&!m.candidates.some(c=>c.path===prefix)))status='estimated'}
  if(p==='history'&&!options.reset&&!seen.has(p)&&!d.mulligan&&base.seat===d.seat&&
     base.players[1].turn===d.players[1].turn&&prev?.source==='reviewed_ordered_history'&&
     prev.status==='confirmed'&&eq(prev.value,d.history)&&!historyConflict(d)){
    status='confirmed';source=prev.source;
  }
  m.fields[p]=record(d,p,status,source,at);if(!seen.has(p)&&prev&&eq(prev.value,value(d,p))){m.fields[p].observedAt=prev.observedAt??null;m.fields[p].origin=prev.origin??prev.source;}
 }
 return d
}
function review(d,paths,source='manual_review'){if(!d._sync)return d;const m=d._sync,valid=new Set(fields(d));for(const p of paths){if(!valid.has(p))throw Error('unknown field '+p);if(p.endsWith('.materials')&&(!Array.isArray(get(d,p))||!get(d,p).length))throw Error('融合素材を入力してください');if(p.endsWith('.fusion_turn')&&!Number.isInteger(get(d,p)))throw Error('融合したターンを入力してください')}m.revision++;m.reference=false;for(const p of paths)m.fields[p]=record(d,p,'confirmed',source,m.revision);return d}
function historyConflict(d){
 const t=d._phase4?.turns?.['1:'+d.players?.[1]?.turn];
 return !!(t?.complete&&!d.mulligan&&(t.total!==d.history.length||d.history.some((r,i)=>['id','pp','form'].some(k=>r[k]!==t.rows?.[i]?.[k]))));
}
function inspect(d){if(!d._sync)return {mode:'manual',ready:true,issues:[]};const m=d._sync,issues=[];for(const p of fields(d)){const r=m.fields[p];if(!r||r.status!=='confirmed'||!eq(r.value,value(d,p)))issues.push({path:p,status:r&&eq(r.value,value(d,p))?r.status:'unknown',value:value(d,p)})}if(historyConflict(d))issues.push({path:'history',status:'history_conflict',value:d.history});return {mode:m.mode,ready:!issues.length&&!(m.candidates||[]).length&&m.mode==='observed',issues,candidates:m.candidates||[]}}
function resolve(d,path,choice){const m=d._sync,c=m?.candidates.find(c=>c.path===path);if(!c||!c.possible.includes(choice))throw Error('個体候補不正');const current=get(d,path);if(!current||current.id!==c.observed.id)throw Error('候補が古くなりました');const old=clone(d);let next=clone(c.observed);if(choice==='new'){next._instance='c'+m.nextId++;delete next._raw_attrs;delete next._raw_view}else{const candidate=c.alternatives.find(o=>o._instance===choice);if(!candidate)throw Error('候補消失');if(zones.flatMap(z=>get(d,z)).some(o=>o!==current&&o._instance===choice))throw Error('別の個体として使用中');next={...clone(candidate),...next,_instance:choice};for(const [k,v] of Object.entries(candidate))if(!['id','_instance'].includes(k)&&!['capture','manual_review'].includes(m.fields[path+'.'+k]?.source))next[k]=clone(v)}
 for(const [k,v] of Object.entries(current))if(!['_instance','_raw_attrs','_raw_view'].includes(k)&&m.fields[path+'.'+k]?.source==='manual_review')next[k]=clone(v);
 put(d,path,next);m.candidates=m.candidates.filter(x=>x!==c);edit(d,old,'identity_review');for(const p of fields(d).filter(p=>p.startsWith(path+'.')))if(p!==path+'.id')m.fields[p]=record(d,p,'estimated','identity_review',m.revision);return d}
function edit(d,old,source='manual_edit'){if(!d._sync)return d;const m=d._sync;m.revision++;m.reference=false;assign(d,m);const prior=m.fields,updated={};for(const p of fields(d)){const r=prior[p],v=value(d,p);const z=zones.find(z=>p.startsWith(z+'.'));let shifted=false;if(z){const idx=+p.slice(z.length+1).split('.')[0];shifted=get(d,z)?.[idx]?._instance!==get(old,z)?.[idx]?._instance}updated[p]=r&&!shifted&&eq(r.value,v)?r:record(d,p,'unknown',source,m.revision)}m.fields=updated;m.candidates=(m.candidates||[]).filter(c=>get(d,c.path)?.id===c.observed.id&&get(d,c.path)?._instance===get(old,c.path)?._instance);return d}
// Phase 4 will supply event detections. Phase 1 accepts only explicit observed patches,
// never fabricates a draw, target, effect, or count. Atomic event with stable event ID.
const TYPES=['draw','generate','play','summon','transform','fuse','boost','attack','evolve','super','buff','destroy','banish','bounce','turn_start','turn_end','crest_gain','crest_trigger','crest_expire','act','counter','revive'];
function event(d,e){if(!d._sync||d._sync.mode!=='observed'||!e||typeof e.id!=='string'||!e.id||!TYPES.includes(e.type)||!Array.isArray(e.patches)||!e.patches.length)throw Error('イベント形式不正');if(d._sync.events.some(x=>x.id===e.id))throw Error('イベント重複');if(e.revision!==d._sync.revision)throw Error('古いイベント');let next=clone(d);const keys=new Set([...fields(d),...zones]);for(const patch of e.patches){if(!keys.has(patch.path)||patch.path==='seat'||patch.path==='mulligan'||!Object.hasOwn(patch,'value'))throw Error('イベント対象不正');put(next,patch.path,patch.value)}validate(next);
 const ev=Object.fromEntries(e.patches.map(p=>[p.path,'confirmed']));for(const z of zones)if(Object.hasOwn(ev,z)){for(const p of fields(next).filter(p=>p.startsWith(z+'.')))if(get(next,p)!==undefined)ev[p]='confirmed'}
 next=capture(d,next,ev,{transfer:true});const ids=zones.flatMap(z=>get(next,z).map(o=>o._instance));if(new Set(ids).size!==ids.length)throw Error('個体ID重複');next._sync.events.push({id:e.id,type:e.type,revision:next._sync.revision,at:Date.now(),source:e.source||'explicit_event',turn:next.players.map(p=>p.turn),patches:clone(e.patches),before:e.patches.map(p=>({path:p.path,value:clone(get(d,p.path)??null)}))});return next}
function logEvidence(type,side,parsed,complete){const a={},p='players.'+side+'.';if(type==='last')a.history='estimated';if(type==='stats')for(const k of Object.keys(parsed.stats||{}))a[p+k]='confirmed';else if(complete&&!parsed.unknown?.length){if(type==='last')a.history='estimated';if(type==='entered'){a[p+'rally']='confirmed';a[p+'experiments']='confirmed'}if(type==='dead'&&!parsed.cards?.some(c=>!c.supported)){a[p+'destroyed']='confirmed';a[p+'dead_amulets']='confirmed'}if(type==='played'&&!parsed.cards?.some(c=>!c.supported))a[p+'played_costs']='estimated'}return a}
function forInference(d){const r=clone(d);delete r._phase4;if(r._sync){if(historyConflict(d)&&r._sync.fields.history)r._sync.fields.history.status='history_conflict';r._sync.events=[];r._sync.candidates=(r._sync.candidates||[]).map(c=>({path:c.path,possible:c.possible,reason:c.reason}))}return r}
function save(d){return {format:FORMAT,state:clone(d)}}
function load(obj){if(obj?.format!==FORMAT)throw Error('状態ファイル形式不正');const d=validate(clone(obj.state));if(d._sync?.format!==FORMAT||!Number.isInteger(d._sync.revision)||!Number.isInteger(d._sync.nextId)||!Array.isArray(d._sync.events)||!d._sync.fields)throw Error('追跡情報不正');const ids=zones.flatMap(z=>get(d,z).map(o=>o._instance));if(ids.some(x=>!/^c[1-9]\d*$/.test(x))||new Set(ids).size!==ids.length||ids.some(x=>+x.slice(1)>=d._sync.nextId))throw Error('個体ID不正');d._sync.reference=false;d._sync.mode='restored';return d}
// Atomically apply simulator estimates to a clone, preserving capture evidence.
function restore16(state,patches,revision){
 const m=state._sync;
 if(!m||m.mode!=='observed'||m.revision!==revision||!Array.isArray(patches)||!patches.length)return null;
 const next=clone(state),paths=new Set();
 const allowed=/^(players\.[01]\.(experiments|rally|combo|evolved|acted|experiment_storm|shadows|destroyed|played_costs|dead_amulets|evidence_acted|faith|extra)|players\.[01]\.board\.[0-4]\.(fresh|spent|attacks|attack_limit|attack_locked|storm|rush|drain|fused|barrier|bane|granted_ward|hidden|aura|used|stage)|hand\.[0-8]\.(boosts|fusion|materials|fusion_turn|fused|fused_this_turn|temporary|rush|storm|drain|bane|granted_ward))$/;
 for(const {path,value:v} of patches){
   const rec=m.fields[path];
   if(!allowed.test(path)||paths.has(path)||v==null||rec?.source==='capture'||rec?.status==='confirmed')return null;
   paths.add(path);
   if(path.startsWith('hand.')){
     const h=next.hand[Number(path.split('.')[1])];if(!h)return null;
     delete h._raw_attrs;delete h._raw_view;
   }
   put(next,path,v);
 }
 const valid=new Set(fields(next));
 if([...paths].some(p=>!valid.has(p)))return null;
 edit(next,state,'rev16');
 next._sync.reference=!!m.reference;
 for(const p of paths)next._sync.fields[p]=record(next,p,'estimated','rev16',next._sync.revision);
 return next;
}
return {historyConflict,restore16,FORMAT,P,H,U,A,fields,value,put,begin,capture,review,inspect,resolve,edit,event,logEvidence,forInference,save,load,TYPES,clone,eq};
});
