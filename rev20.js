// Ranking points are heuristic, not probabilities. Context cannot create a candidate.
const WBRev20=(()=>{
  const clamp=x=>Number.isFinite(x)?Math.max(0,Math.min(1,x)):0;
  function rank({official=[],local,patch,orb,methods={},cards,valid,hand,deck=[],cost,prior}){
    const pool=new Map();
    function add(id,key,points){
      if(!Number.isInteger(id)||id<=0||!(points>0))return;
      if(!pool.has(id))pool.set(id,{id,parts:{}});
      const p=pool.get(id).parts;
      p[key]=Math.max(p[key]||0,points);
    }
    for(const r of official)add(r.id,'全体',30*clamp(1-r.error/6.5));
    for(const r of local?.list||[])if(r.texture>=4)add(r.id,'部分',20*clamp(1-r.score/8));
    for(const r of patch?.list||[])if(r.minCorr>=.65&&r.maxRMSE<=50)
      add(r.id,'パッチ',20*clamp((r.score-.45)/.55));
    for(const r of orb?.ranked||[])if(r.inliers>=4&&r.matches>=r.inliers&&r.spread>=100)
      add(r.id,'ORB',20*clamp(r.inliers/12)*clamp(r.inliers/r.matches));
    for(const id of [methods.legacy,methods.calibrated])add(id,'見本',20);
    add(methods.learned23,'修正見本',16);
    for(const row of pool.values()){
      const {id,parts:p}=row;
      // Local and translated patches can share reference images. Cap their combined effect.
      const image=(p['全体']||0)+Math.max(p['部分']||0,p['パッチ']||0,p['見本']||0,p['修正見本']||0)+(p.ORB||0);
      row.image=Math.round(image*10)/10;
      row.valid=!!valid(id);
      if(row.valid&&id===prior)p['直前一致']=6;
      if(row.valid&&hand&&deck.includes(id))p['デッキ']=4;
      if(row.valid&&hand&&Number.isInteger(cost)&&cards[id]?.[1]===cost)p['元コスト']=2;
      const bonus=(p['直前一致']||0)+(p['デッキ']||0)+(p['元コスト']||0);
      row.score=Math.round((image+Math.min(image*.3,bonus))*10)/10;
      row.reasons=Object.keys(p);
      delete row.parts;
    }
    return [...pool.values()].sort((a,b)=>b.score-a.score||b.image-a.image||a.id-b.id);
  }
  // Only rescue an unknown when two visual readers agree. Never use ORB or context
  // to bypass visual separation, an existing disagreement or an unsupported ID.
  function decide(edit,rows){
    if(!edit||edit.value!=null||edit.teach||edit.estimated||edit.observedId!=null||
       edit.conflict||edit.stage3orb||edit.constraintOriginal!=null)return null;
    const [first,second]=rows, [a,b]=edit.ranked||[];
    if(!first?.valid||!second||!b||a.id!==first.id||!(a.error<=3.35)||
       !(b.error-a.error>=.15)||first.score-second.score<4)return null;
    const hits=[edit.stage3?.hit,edit.stage3?.patch?.hit].filter(v=>v!=null);
    if(!hits.length||hits.some(id=>id!==first.id))return null;
    if(first.image<22||rows.slice(1).some(r=>first.image-r.image<3))return null;
    return first.id;
  }
  return {rank,decide};
})();
if(typeof module!=='undefined')module.exports=WBRev20;
