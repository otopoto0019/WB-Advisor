/* Stage 8: conservative checks. Never turn a hypothesis into confirmed evidence. */
const WBConstraints8=(()=>{
  const modes=['off','shadow','guard'];let mode='off';
  function setMode(v){if(!modes.includes(v))throw Error('invalid constraint mode');mode=v;}
  const integer=Number.isInteger;
  const range=(v,a,b)=>integer(v)&&v>=a&&v<=b;
  function analyze({scene,fields,edits,counts,cards,prior=null}){
    const issues=[],rankings={};
    if(!['battle','opening'].includes(scene))return {issues,rankings};
    const add=(code,keys,hard=true)=>issues.push({code,keys,hard});
    const val=k=>edits[k]?.value;
    for(const f of fields){
      const e=edits[f.id],v=e?.value;if(v==null)continue;
      if(f.card){
        const c=cards[v];if(c&&f.z!=='hand'&&c[2]!=='フォロワー'&&c[2]!=='アミュレット')add('board_card_type',[f.id]);
      }else{
        const max=['ep','sep'].includes(f.key)?2:f.key==='hand_size'?9:f.max;
        if(!range(v,f.min,max))add('number_range',[f.id]);
      }
    }
    if(scene==='battle'){
      for(let i=0;i<2;i++){
        const p='n'+i+'pp',m='n'+i+'maxpp';
        // Extra PP allows max+1. Both observations are uncertain; never choose which is wrong.
        if(range(val(p),0,11)&&range(val(m),0,10)&&val(p)>val(m)+1)add('pp_pair',[p,m]);
      }
    }
    for(const [z,n] of Object.entries(counts||{}))if(n!=null&&!range(n,0,z==='hand'?9:5))add('zone_count',[z]);
    // Soft ranking: cost agrees with printed cost and/or a previously confirmed ID.
    // Neither discounts, generation, transformations, nor reordering are excluded.
    for(const f of fields.filter(f=>f.card)){
      const e=edits[f.id];if(!e?.ranked?.length)continue;
      const cost=val(f.id+'_cost'), prev=prior?.[f.z]?.[f.i];
      const rows=e.ranked.filter(r=>Number.isFinite(r.error)&&integer(r.id)).map((r,i)=>{
        const c=cards[r.id],reasons=[];
        const compatible=!c||f.z==='hand'||['フォロワー','アミュレット'].includes(c[2]);
        if(!compatible)reasons.push('場のカード種別不一致');
        if(c&&f.z==='hand'&&integer(cost)&&cost===c[1])reasons.push('元コスト一致（参考）');
        if(prev===r.id)reasons.push('直前の確認済み位置と一致（参考）');
        return {...r,compatible,reasons,bonus:reasons.filter(s=>s.includes('参考')).length,order:i};
      });
      // Visual distance is primary. Only near ties (within 0.15 of best) receive soft ordering.
      const best=Math.min(...rows.map(r=>r.error));
      rows.sort((a,b)=>Number(b.compatible)-Number(a.compatible)||Number(b.error<=best+.15)-Number(a.error<=best+.15)||
        (a.error<=best+.15&&b.error<=best+.15?b.bonus-a.bonus:0)||a.error-b.error||a.order-b.order);
      rankings[f.id]=rows;
    }
    return {issues,rankings};
  }
  function apply(input){
    const r=analyze(input);if(mode!=='guard')return r;
    for(const issue of r.issues.filter(x=>x.hard))for(const key of issue.keys){
      const e=input.edits[key];if(!e||e.teach||e.source===''||e.source==='指定済')continue;
      if(e.value!=null){e.constraintOriginal=e.value;e.value=null;e.source='制約不一致';e.conflict=true;}
    }
    return r;
  }
  const validFeature=a=>Array.isArray(a)&&a.length===288&&a.every(v=>range(v,0,32));
  function validateModel(m){
    if(m?.format!=='wb-vision8-number-v1'||!Array.isArray(m.rows)||m.rows.length>600||!m.rows.length)throw Error('教師モデル形式不正');
    for(const r of m.rows)if(typeof r.family!=='string'||r.family.length>40||!range(r.value,0,99)||!validFeature(r.feature))throw Error('教師モデル行不正');
    return JSON.parse(JSON.stringify(m));
  }
  function suggest(m,family,feature,min,max){
    if(!m||!validFeature(feature))return null;
    const best=new Map();for(const r of m.rows){if(r.family!==family||!range(r.value,min,max))continue;
      const d=Math.sqrt(feature.reduce((s,v,i)=>s+(v-r.feature[i])**2,0)/288);best.set(r.value,Math.min(d,best.get(r.value)??Infinity));}
    const rows=[...best].sort((a,b)=>a[1]-b[1]||a[0]-b[0]);
    return rows.length>=2&&rows[0][1]<=1.65&&rows[1][1]-rows[0][1]>=.50?{value:rows[0][0],distance:rows[0][1],margin:rows[1][1]-rows[0][1]}:null;
  }
  return {setMode,getMode:()=>mode,analyze,apply,validateModel,suggest};
})();
if(typeof module!=='undefined')module.exports=WBConstraints8;
