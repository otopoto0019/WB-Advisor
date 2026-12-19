'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const S=require('./state_tracker'),H=require('./phase4_history'),L=require('./vision6_log');
const read=f=>fs.readFileSync(f,'utf8');
const id=10931110,other=10934110,cards={[id]:['没入の実験体',2,1,true],[other]:['万術の咎人・セフィー',7,1,true]};
const aliases=new Map(Object.entries(cards).map(([k,v])=>[v[0],+k]));
const p=()=>({turn:6,board:[],crests:[],destroyed:[],rally:0,experiments:0});
function initial(){
 const d=S.begin({seat:0,mulligan:false,players:[p(),p()],hand:[],history:[]});
 d._sync.reference=true;return d;
}
const elements={};
const ctx={PortalIndex:{cards},PortalMatch:{aliases,normalize:x=>x,resolve:x=>aliases.get(x)},
 WBLog6:L,WBState:S,WBHistory:H,structuredClone,window:{},d:initial(),example:false,latest:null,undoStack:[],
 confirm:()=>true,$:id=>elements[id]??={value:'',textContent:''}};
vm.createContext(ctx);
vm.runInContext(read('vision6_log_meta.js')+'\n'+read('battle_log.js').replace('return {differences17,prepare17,','return {differences17,set17:(cat,s)=>{category=cat;side=s},prepare17,')+
 '\n'+read('scroll_capture.js').replace('return {reset,add,render,apply,combine,','return {set17:a=>{sections=a},reset,add,render,apply,combine,')+
 '\nthis.B=BattleLog;this.C=ScrollCapture;',ctx);
const {B,C}=ctx;
const video={events:[{id,ppBefore:5,ppAfter:3},{id,ppBefore:3,ppAfter:3}],gaps:[]};
const text='#10931110 通常 PP:2\n#10931110 通常 PP:0';
const draft=B.prepare17(text,true,video);
assert.equal(draft.rows[0].pp,0);
assert.equal(draft.rows[0].hint,2);
assert.equal(B.prepare17('#10931110',false,{events:[video.events[0]],gaps:['gap']}).rows[0].hint,null);
assert.equal(B.prepare17('#10931110',false,video).rows[0].hint,null);
assert.throws(()=>B.checked17(B.prepare17('#10931110',false,video).rows));
assert.throws(()=>B.prepare17('未判定',false,video));
assert.throws(()=>B.checked17([{id,form:'normal',pp:12}]));
assert.equal(B.text17(B.checked17(B.prepare17(text,false,null).rows)),text);
B.set17('last',1);ctx.$('logText').value=text;
assert(B.apply());assert.equal(ctx.d._sync.fields.history.status,'confirmed');
assert.equal(ctx.d._phase4.turns['1:6'].total,2);
assert.equal(ctx.d._sync.reference,true);
let after=S.capture(ctx.d,structuredClone(ctx.d),{},{unobservedGap:true});
after=H.observe(ctx.d,after,{},{});assert.equal(after._sync.fields.history.status,'confirmed');
assert.deepEqual(after.history.map(r=>r.pp),[2,0]);
const advanced=structuredClone(after);advanced.players[1].turn++;
H.observe(after,advanced,{},{});assert.equal(advanced._sync.fields.history.status,'stale');
assert.equal(S.forInference(advanced).history.length,0);
assert.equal(advanced._phase4.turns['1:6'].total,2);
assert.throws(()=>H.commit17(advanced,6,[],S));
assert.equal(H.commit17(advanced,7,[],S)._sync.fields.history.status,'confirmed');
assert.throws(()=>H.target17(after,'opp'));
ctx.d=initial();
const log={type:'last',key:'last',side:1,complete:true,label:'相手',lines:text.split('\n')};
C.set17([{...log,complete:false}]);assert.throws(()=>C.apply());assert.equal(ctx.d.history.length,0);
C.set17([log,{key:'stats',label:'自分',type:'stats',side:0,complete:true,lines:['実験体 5','連携 8']},
 {key:'dead',label:'自分',type:'dead',side:0,complete:true,lines:['#10931110 ×3']}]);
assert(C.apply());assert.equal(ctx.d.players[0].rally,8);assert.equal(ctx.d.players[0].experiments,5);
assert.equal(ctx.d.players[0].destroyed[0].count,3);
assert.deepEqual(ctx.d.history.map(r=>r.pp),[2,0]);assert.equal(ctx.d._sync.fields.history.status,'confirmed');
const frame=(n)=>({key:'dead',side:0,type:'dead',pos:0,length:1,top:0,bottom:50,atStart:true,atEnd:true,rows:[{role:'card',id,n,sig:[0],y:30}]});
assert.equal(C.combine([frame(3),frame(3)]).lines.length,1);
assert.equal(C.combine([frame(3),frame(4)]).unread,1);
if(process.argv.includes('--json'))console.log(JSON.stringify(S.forInference(ctx.d)));
else console.log('PASS Rev17 log, scroll, duplicate order, PP=0, gaps, turn, cumulative stats, conflicts');

// Execute the real dialog handlers with a minimal DOM, no browser or OCR worker.
if(!process.argv.includes('--json')){
 class Element{
   constructor(tag){this.tag=tag;this.children=[];this.value='';this.style={}}
   append(...xs){this.children.push(...xs)}
   add(o){this.append(o)}
   replaceChildren(){this.children=[]}
   showModal(){this.open=true}
   close(){this.open=false;this.onclose()}
   setAttribute(){}
   remove(){}
   get valueAsNumber(){return Number(this.value)}
 }
 ctx.document={body:new Element('body'),createElement:t=>new Element(t)};
 ctx.Option=class{};ctx.render=()=>{};ctx.p4request=async x=>x;
 const btn=(box,text)=>box.children.find(x=>x.textContent===text);
 const open=text=>{B.open17(text);return ctx.document.body.children.at(-1)};
 (async()=>{
   ctx.d=initial();
   let box=open(text);
   await btn(box,'全件を確認して反映').onclick();
   assert.equal(box.open,false);assert.equal(ctx.d.history[1].pp,0);
   box=open('#10931110');
   await btn(box,'全件を確認して反映').onclick();
   assert.equal(box.open,true);assert.equal(ctx.d.history.length,2);
   box=open('');
   await btn(box,'プレイ0件を確認').onclick();
   assert.equal(ctx.d.history.length,0);assert.equal(ctx.d._phase4.turns['1:6'].total,0);
   box=open(text);ctx.p4request=async x=>{ctx.d._sync.revision++;return x};
   await btn(box,'全件を確認して反映').onclick();
   assert.equal(box.open,true);assert.equal(ctx.d.history.length,0);
   console.log('PASS Rev17 dialog, missing PP, explicit empty and stale response');
 })().catch(e=>{console.error(e);process.exitCode=1});
}