'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const WBRev19=require('./rev19'), WBLive=require('./live_capture');
const valid=v=>v>=0&&v<=20;
const test=values=>WBRev19.candidate(()=>values.shift(),valid);
assert.equal(test([0,0,null,0]),0);
for(const values of [[1,1,1,2],[1,null,null,1],[21,21,21,21],[1,1,1,NaN]])
  assert.equal(test(values),null);

const retry=new WBRev19.Retry();
const run=(frame,{scope='A',tag='card7',value=8,at=frame*180,patch=[2,2],edit={},prior}={})=>{
  assert.ok(retry.start(scope,frame,at));
  return retry.attempt('hp',edit,tag,patch,()=>value,valid,prior);
};
assert.equal(run(1),null);
assert.equal(retry.start('A',1,220),false);
assert.equal(retry.interval(true),1200);
assert.equal(run(2).retry19,2);
assert.equal(retry.interval(true),450);
assert.equal(retry.interval(false),160);
assert.equal(run(3,{value:3}),null);
assert.equal(run(4,{value:3,tag:'card9'}),null);
assert.equal(run(5,{tag:'card9',value:3,patch:[28,2]}),null);
assert.equal(run(6,{scope:'B'}),null);
assert.equal(run(7,{scope:'B',at:3000}),null);
assert.equal(run(8,{scope:'B',at:3100,prior:3}),null);
for(const edit of [{estimated:true},{conflict:true},{teach:true},{observedId:8},{value:0},{constraintOriginal:3}]){
  retry.reset();run(1);assert.equal(run(2,{edit}),null);
  assert.equal(retry.tried,0);assert.equal(run(3),null);
}

retry.reset();run(1);retry.start('A',2,360);
assert.equal(run(3),null); // a hidden slot cannot bridge the gap
// Exercise the actual capture integration with controlled per-crop reader results.
const src=fs.readFileSync('capture.js','utf8');
const nodes={enable19:{checked:true},status19:{}};
const mode={getMode:()=>'off'};
let calls=0,cardCalls=0,clock=0;
const f={id:'n0hp',title:'HP',min:1,max:99,key:'hp'};
const card={id:'hand1_0',title:'手札',z:'hand',i:0,card:true};
const cost={id:'hand1_0_cost',title:'現コスト',z:'hand',i:0,key:'cost',min:0,max:99};
const ctx={d:{},meta:{cards:{}},WBRev19,window13:new WBLive.FrameWindow13(),$:id=>nodes[id],liveKind:null,
  performance:{now:()=>clock},liveEpoch:1,image:{width:1920,height:1080},counts:{hand:1},
  WBCardSearch:mode,WBNumberSearch:mode,WBConstraints8:{...mode,apply:()=>({issues:[]})},
  WBPhase3:{enabled:{value:true},numeric:(img,key)=>{calls++;return key==='hand_cost'?0:8}},
  cv:{format:()=>'full',crop:(_,r)=>r,average:()=>new Uint8Array([2,2])},
  rects:{n0hp:[.2,.3,.1,.1],hand1_0:[.1,.1,.2,.2],hand1_0_cost:[.1,.1,.02,.02]},
  handView:{},layout:{boxes:{}},constraintReport:{issues:[]},automaticRead:false,
  PortalMatch:{inspect(){cardCalls++;return {hit:{id:7}}}},
  fields:[f,card,cost],allFields:()=>ctx.fields,slotId:()=>card.id,cardValid:(_,v)=>v===7,
  constraintPass(){},measure(){},kindOf:()=> 'hand',mode:'battle',
  readUncached(){throw Error('known cost must not be reread')}};
vm.runInNewContext(src.slice(src.indexOf('const retry19='),src.indexOf('function turn13()')),ctx);
function probe(frame,revision=1,side='own',hp={}){
  clock=frame*200;
  ctx.edits={n0hp:hp,hand1_0:{value:null},hand1_0_cost:{value:0}};
  return ctx.integrate13({scene:'battle',side},revision,frame,clock);
}
assert.equal(probe(1).length,0);
assert.equal(probe(2).length,2);
assert.equal(ctx.edits.n0hp.estimated,true);
assert.equal(ctx.edits.hand1_0.value,7);
assert.equal(ctx.edits.hand1_0_cost.value,0);
assert.equal(calls,8);assert.equal(cardCalls,8);
assert.equal(probe(3,2).length,0);
assert.equal(probe(4,2,'opp').length,0);
assert.equal(probe(5,2).length,0);
probe(6,2,'own',{value:9});
probe(7,2);
assert.equal(ctx.edits.n0hp.value,undefined);
nodes.enable19.checked=false;nodes.enable19.onchange();
const before=calls+cardCalls;
assert.equal(probe(8).length,0);
assert.equal(calls+cardCalls,before);
nodes.enable19.checked=true;
ctx.layout.boxes=ctx.rects;
probe(9);
assert.equal(calls+cardCalls,before);
ctx.layout.boxes={};ctx.constraintReport.issues=[{hard:true}];
probe(10);
assert.equal(calls+cardCalls,before);
console.log('PASS Rev19 shifted crops, temporal evidence, conflicts and selective retry');
