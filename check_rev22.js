'use strict';
const assert=require('node:assert/strict'),R=require('./rev22');
const valid=(z,id)=>[7,8].includes(id);
const s={mode:'battle',side:'own',counts:{hand:1,own:0,opp:0},
  fields:[{id:'hand1_0',card:true,z:'hand',i:0},{id:'hand1_0_cost',z:'hand',i:0,key:'cost',min:0,max:99},
    {id:'n0pp',seat:0,key:'pp',min:0,max:11},{id:'n1hp',seat:1,key:'hp',min:1,max:99},
    {id:'n1shadows',seat:1,key:'shadows',min:0,max:99}],
  edits:{hand1_0:{value:null,ranking20:[{id:8},{id:7},{id:99}]},hand1_0_cost:{conflict:true,methods:{legacy:2,cnn21:{hit:0}}},
    n0pp:{value:3,source:''},n1hp:{value:null,source:''}},rects:{hand1_0:[],hand1_0_cost:[],n0pp:[],n1hp:[]}};
const req=R.draft(s,[5,4],valid);
assert.deepEqual(req.rows.map(r=>r.values),[[8,7],[2,0],[3]]);
const result={status:'unique',suggestions:[{path:'hand.0.id',value:7},{path:'hand.0.cost',value:0},{path:'players.0.pp',value:8}]};
const changes=R.proposals(result,req,s.edits,valid);
assert.equal(changes.length,2);
const next=R.stage(s.edits,changes);
assert.equal(next.hand1_0.estimated,true);
assert.equal(next.hand1_0.teach,undefined);
assert.equal(next.hand1_0_cost.value,0);
assert.equal(next.n0pp.value,3);
assert.equal(s.edits.hand1_0.value,null);
assert.equal(s.edits.hand1_0_cost.conflict,true);
assert.deepEqual(R.proposals(result,req,next,valid),[]);
for(const x of [{status:'incomplete'},{limited:true},{skipped:1},{errors:1}])
  assert.deepEqual(R.proposals({...result,...x},req,s.edits,valid),[]);
for(const x of [{side:'opp'},{mode:'opening'},{detailCandidate:true},{counts:{hand:1}},{edits:{hand1_0:{observedId:99}}}])
  assert.throws(()=>R.draft({...s,...x},[5,4],valid));
assert.ok(R.describe([['attack',0,-1]]).includes('リーダー'));
console.log('PASS Rev22 capture candidates, estimates, guards and manual values');
