// Stage 3: CPU-only local appearance search. No network or game interaction.
// The UI selects the initial mode. Candidate evidence cannot confirm a state.
const WBCardSearch=(()=>{
  let refs=[],meta={ids:0},mode='off';
  const install=data=>{if(data.format!=='wb-card-search-v1')throw Error('card index format');refs=data.refs;meta={ids:data.ids,source_counts:data.source_counts};};
  const setMode=v=>{if(!['off','shadow','conservative','patch','fusion'].includes(v))throw Error('card search mode');mode=v};
  const getMode=()=>mode;
  function features(img){return Array.from(CaptureVision.average(img,12,12),v=>Math.round(v/8))}
  function pair(q,r){
    let global=0,patch=[];
    for(let y=0;y<3;y++)for(let x=0;x<3;x++){
      let sum=0,grad=0,contrast=0;
      for(let j=y*4;j<y*4+4;j++)for(let i=x*4;i<x*4+4;i++){
        for(let c=0;c<3;c++){
          const k=(j*12+i)*3+c;
          sum+=(q[k]-r[k])**2;
          if(i<x*4+3){const a=q[k+3]-q[k],b=r[k+3]-r[k];grad+=(a-b)**2;contrast+=a*a+b*b;}
        }
      }
      global+=sum;patch.push({err:Math.sqrt(sum/48),texture:Math.sqrt(grad/36),contrast:Math.sqrt(contrast/72)});
    }
    // Drop at most two occluded patches, and require texture evidence.
    const selected=patch.sort((a,b)=>a.err+.45*a.texture-b.err-.45*b.texture).slice(0,7);
    return {global:Math.sqrt(global/432),local:selected.reduce((s,p)=>s+p.err+.45*p.texture,0)/7,
      texture:selected.filter(p=>p.contrast>=2).length};
  }
  function rank(q,kind,official=[]){
    const candidates=new Set(official.map(x=>x.id));
    const best=new Map();
    for(const r of refs){
      if(r.kind!==kind||(r.origin.startsWith('official:')&&!candidates.has(r.id)))continue;
      const p=pair(q,r.features),score=p.local+.35*p.global;
      if(!best.has(r.id)||score<best.get(r.id).score)best.set(r.id,{id:r.id,score,...p,source:r.source,origin:r.origin});
    }
    return [...best.values()].sort((a,b)=>a.score-b.score).slice(0,5)
  }
  function inspect(img,kind,official=[]){
    const list=rank(features(img),kind,official),[a,b]=list;
    // Explicit distinct competitor and absolute cutoff; no nearest-only classification.
    const hit=a&&b&&a.texture>=4&&a.global<=4.0&&a.local<=3.8&&b.score-a.score>=1.35?a.id:null;
    const corroborated=hit!==null&&official.length>=2&&PortalMatch.accept(official)?.id===hit;
    return {hit,corroborated,list,official:official.slice(0,3)};
  }
  function decide(old,proposal){
    if(mode!=='conservative'||!proposal||proposal.hit===null)return {value:old,conflict:false};
    // A conflicting candidate is not an alternative confirmed ID.
    if(old!=null&&old!==proposal.hit)return {value:null,conflict:true};
    // No rescue without support from the full official index.
    return {value:old??(proposal.corroborated?proposal.hit:null),conflict:false};
  }
  return {install,setMode,getMode,features,pair,rank,inspect,decide,meta:()=>meta};
})();
