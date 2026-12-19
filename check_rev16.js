'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const S=require('./state_tracker');
const cap=fs.readFileSync('capture.js','utf8');
const src=cap.slice(cap.indexOf('let generation16='),cap.indexOf('function compare13('));
function make(){
 const player=()=>({turn:7,hp:20,board:[],crests:[],experiments:0,rally:0});
 const d=S.begin({players:[player(),player()],seat:0,mulligan:false,history:[],hand:[{id:10934110,cost:7,fusion:0,boosts:0}]});
 d._sync.reference=true;
 return d;
}
const exp={path:'players.0.experiments',value:1};
const state=make();
assert.equal(S.restore16(state,[exp],6),null);
assert.equal(S.restore16(state,[{path:'players.0.hp',value:1}],0),null);
state._sync.fields[exp.path].source='capture';
assert.equal(S.restore16(state,[exp],0),null);
const node=()=>({checked:true,children:[],append(x){this.children.push(x)},replaceChildren(){this.children=[]}});
const tick=()=>new Promise(resolve=>setImmediate(resolve));
async function run(result,change=()=>{}){
 const elements={},$=id=>elements[id]??=node();
 let finish;
 const ctx={$,WBState:S,d:make(),liveEpoch:2,liveKind:'screen',livePaused:false,
   liveSide:'own',liveBlocked:false,dialog:{open:false},window:{},document:{createElement:node},
   performance,gate:{revision:3,committed:'ok',state:'stable',stale:()=>false},
   render(){ctx.renders++},renders:0,handBase14:null,
   fetch(path,opts){assert.equal(path,'/phase4');assert.equal(JSON.parse(opts.body).operation,'recover16');
     return new Promise(resolve=>{finish=()=>resolve({json:async()=>result})})}};
 vm.runInNewContext(src,ctx);
 ctx.start16(make(),ctx.d,2,3,'ok');
 change(ctx);finish();await tick();
 return ctx;
}
(async()=>{
 const result={status:'unique',matches:1,lines:[[['play',0]]],patches:[exp],choices:[]};
 let x=await run(result);
 assert.equal(x.d.players[0].experiments,1);
 assert.equal(x.d._sync.fields[exp.path].status,'estimated');
 assert.equal(x.d._sync.fields[exp.path].source,'rev16');
 assert.equal(x.d._sync.reference,true);
 assert.equal(x.renders,1);
 for(const change of [c=>c.livePaused=true,c=>c.liveEpoch++,c=>c.gate.revision++,c=>c.d._sync.revision++,
    c=>c.liveSide='opp',c=>c.d=make(),c=>c.$('restore16Enable').checked=false]){
   x=await run(result,change);assert.equal(x.renders,0);assert.equal(x.d.players[0].experiments,0);
 }
 x=await run({...result,status:'partial',skipped:1});
 assert.equal(x.renders,0);x.$('restore16Apply').onclick();assert.equal(x.renders,1);
 const fusion=[{path:'hand.0.fusion',value:2},{path:'hand.0.materials',value:[10931110]},{path:'hand.0.fusion_turn',value:7}];
 const ambiguous={...result,status:'consensus',matches:2,lines:[[['fuse',0,1]],[['play',1]]],choices:[fusion,[]]};
 x=await run(ambiguous);
 assert.equal(x.d.hand[0].fusion,0);assert.equal(x.d.players[0].experiments,1);
 x.$('restore16Options').children.at(-1).onclick();
 assert.equal(x.d.hand[0].fusion,2);assert.equal(x.d.hand[0].fusion_turn,7);
 assert.equal(x.d._sync.fields['hand.0.materials'].status,'estimated');
 x=await run(ambiguous);x.gate.revision++;x.$('restore16Options').children.at(-1).onclick();
 assert.equal(x.d.hand[0].fusion,0);
 x=await run({status:'incomplete',patches:[]});assert.equal(x.renders,0);
 console.log('PASS Rev16 estimates, ambiguity, manual selection, stale responses and limits');
})().catch(e=>{console.error(e);process.exitCode=1});
