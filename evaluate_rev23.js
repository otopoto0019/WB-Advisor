// Input is JSON only. No user-provided code or model deserialization.
const fs=require('node:fs'),vm=require('node:vm');
const cnn=require('./rev21'),rev=require('./rev23');
const refs=[],append=data=>refs.push(...data.number);
vm.runInNewContext(fs.readFileSync(__dirname+'/phase3_samples.js','utf8'),{WBPhase3:{install:append,append}});
const {current,candidate,tests}=JSON.parse(fs.readFileSync(0,'utf8'));
const base=cnn.create(require('./rev21_weights'));
const old=current?rev.create(current,cnn,refs):null,next=rev.create(candidate,cnn,refs);
const report={};
for(const [k,n,x] of tests){
  const card=x.length===192;
  const baseline=card?null:base.inspect(x,k,0,21,refs)?.hit;
  const read=net=>card?net?.card(x,k):baseline??net?.number(x,k,0,21)?.hit;
  const a=read(old),b=read(next);
  const metric=y=>y==null?'missing':y===n?'correct':'wrong';
  const group=report[card?'cards':'numbers']??={
    before:{correct:0,wrong:0,missing:0},after:{correct:0,wrong:0,missing:0},regressions:0};
  group.before[metric(a)]++;group.after[metric(b)]++;
  if((a===n&&b!==n)||(a==null&&metric(b)==='wrong'))group.regressions++;
}
console.log(JSON.stringify(report));
