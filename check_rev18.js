'use strict';
const assert=require('node:assert/strict');
const {snapshot,review,summarize}=require('./rev18');
const fields=[
  {id:'hand1_0',z:'hand',card:true},
  {id:'hand1_0_cost',z:'hand',key:'cost'},
  {id:'n0hp',key:'hp'}, {id:'n1hp',key:'hp'}, {id:'n0turn',key:'turn'}
];
const rects=Object.fromEntries(fields.map(f=>[f.id,[0,0,.1,.2]]));
const counts={own:0,opp:0,hand:1};
const edits={
  hand1_0:{value:7,ranked:[{id:7,error:.01},{id:8,error:.02}],methods:{legacy:7}},
  hand1_0_cost:{value:0},n0hp:{value:null,conflict:true},n1hp:{value:20},
  n0turn:{estimated:true,value:1}
};
const base=snapshot('battle',fields,edits,rects,counts,12.8);
edits.hand1_0.value=8;
edits.hand1_0.teach=true;
edits.hand1_0.methods.legacy=8;
edits.hand1_0.ranked[0].id=8;
rects.hand1_0[0]=.1;
edits.n0hp={value:17,source:''};
const run=all=>review(base,fields,edits,rects,counts,all);
const single=run(false);
assert.deepEqual(single.labels.map(x=>x.outcome),['wrong','missing']);
assert.equal(single.predictions.hand1_0.methods.legacy,7);
assert.equal(single.predictions.hand1_0.candidates[0].id,7);
assert.equal(single.predictions.hand1_0.rect[0],0);
assert.equal(single.labels[0].rect[0],.1);
assert.equal(single.exact,null);
assert.deepEqual(summarize([single]).groups,{});
const full=run(true);
assert.equal(full.exact,false);
assert.ok(!full.labels.some(x=>x.id==='n0turn'));
const stats=summarize([single,full]);
assert.deepEqual(stats.groups['基本数値'],{total:2,correct:1,wrong:0,missing:1});
assert.equal(stats.groups['コスト'].correct,1);
assert.equal(stats.groups['枚数'].correct,3);
assert.equal(stats.manual,2);
assert.equal(stats.meanMs,13);
assert.deepEqual(stats.exact,{total:1,correct:0});
delete edits.n1hp;
assert.equal(run(true).exact,null);
base.editedCounts=['own'];counts.own=1;
assert.equal(run(false).labels[0].outcome,'wrong');
const opening=Array.from({length:4},(_,i)=>({id:'hand4_'+i,card:true,z:'hand'}));
for(const f of opening){
  edits[f.id]={value:7};
  rects[f.id]=[0,0,.1,.2];
}
const initial=snapshot('opening',opening,edits,rects,{hand:4},1);
assert.equal(review(initial,opening,edits,rects,{hand:4},true).exact,true);
assert.deepEqual(summarize([]).exact,{total:0,correct:0});
console.log('PASS Rev18 recognition audit');
