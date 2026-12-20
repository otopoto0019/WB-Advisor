'use strict';
const assert=require('node:assert/strict');
const {rank,decide}=require('./rev20');
const {snapshot}=require('./rev18');
const cards={1:['A',1],2:['B',0],3:['C',2]};
const valid=id=>!!cards[id];
const official=[{id:1,error:2.8},{id:2,error:3.1}];
const local={hit:1,list:[{id:1,score:2,texture:6},{id:2,score:6,texture:6}]};
const patch={hit:1,list:[{id:1,score:.85,minCorr:.9,maxRMSE:20}]};
const base={cards,valid,official,hand:true};
const ids=opts=>rank({...base,...opts}).map(x=>x.id);
assert.deepEqual(ids({deck:[2,3]}),[2,1]);
assert.deepEqual(ids({deck:[1]}),[1,2]);
assert.deepEqual(ids({cost:0}),[2,1]);
assert.deepEqual(ids({hand:false,deck:[2],cost:0}),[1,2]);
assert.deepEqual(ids({hand:false,prior:2}),[2,1]);
assert.deepEqual(ids({official:[],prior:1,cost:1,deck:[1,2]}),[]);
assert.deepEqual(ids({official:[...official,official[1]]}),[1,2]);
assert.deepEqual(ids({official:[{id:1,error:NaN}]}),[]);
const edit={ranked:official,stage3:{...local,patch},value:null};
const rows=rank({...base,local,patch,deck:[2],cost:0});
assert.equal(rows[0].score,rank({...base,local})[0].score); // no double-counting shared images
assert.equal(decide(edit,rows),1); // generated or otherwise outside selected deck
assert.equal(decide(edit,rank({...base,local,patch,valid:id=>id===2})),null);
assert.equal(decide({...edit,ranked:[official[0],{id:2,error:2.81}]},rows),null);
assert.equal(decide({...edit,stage3:{...local,patch:{hit:2}}},rows),null);
assert.equal(decide({...edit,stage3:{}},rows),null);
assert.equal(decide(edit,rank({...base,deck:[1],cost:1,prior:1})),null);
for(const block of [{value:2},{teach:true},{estimated:true},{observedId:77},{constraintOriginal:1},{conflict:true}])
  assert.equal(decide({...edit,...block},rows),null);
const orb={hit:2,ranked:[{id:2,matches:15,inliers:12,spread:150}]};
assert.deepEqual(ids({orb}),[2,1]);
assert.equal(decide({...edit,stage3orb:orb},rows),null);
const frame=snapshot('battle',[{id:'hand1_0'}],{hand1_0:{...edit,ranking20:rows}}, {},{hand:1},1);
assert.equal(frame.predictions.hand1_0.candidates[0].score,rows[0].score);
assert.equal(frame.predictions.hand1_0.value,null);
console.log('PASS Rev20 ranking, context, abstention, ORB and audit');
