// Alternate card search: translated RGB patch matching on reviewed crops.
// Only fills unknown candidate IDs; never confirms a state. No network.
const WBPatchSearch=(()=>{
  let refs=[];
  function install(data){
    if(data.format!=='wb-patch-v1')throw Error('patch index format');
    refs=data.refs.map(r=>({...r,pix:Uint8Array.from(atob(r.pixels),c=>c.charCodeAt(0))}));
  }
  function queryPixels(img){
    const w=Math.max(8,Math.round(img.width*56/img.height));
    if(w>128)return null;
    return {w,pix:CaptureVision.average(img,w,56)};
  }
  function patch(q,y,x2){
    // Subsample in both axes; preserve RGB and center each color independently.
    const pts=[],s=[0,0,0],sq=[0,0,0];
    for(let j=0;j<22;j+=2)for(let i=5;i<x2;i+=2){
      const off=(q.w*(y+j)+i)*3;
      const v=[q.pix[off],q.pix[off+1],q.pix[off+2]];
      pts.push([i-5,j,...v]);
      for(let c=0;c<3;c++){s[c]+=v[c];sq[c]+=v[c]*v[c]}
    }
    const n=pts.length,mean=s.map(v=>v/n),varQ=sq.reduce((a,v,c)=>a+v-s[c]*s[c]/n,0);
    return {pts,n,mean,varQ,y,width:x2-5,height:22};
  }
  function score(p,r,x,y){
    const s=[0,0,0],sq=[0,0,0];let dot=0,err=0;
    for(const [dx,dy,a,b,c] of p.pts){
      const k=((y+dy)*r.w+x+dx)*3, u=r.pix[k],v=r.pix[k+1],z=r.pix[k+2];
      s[0]+=u;s[1]+=v;s[2]+=z;sq[0]+=u*u;sq[1]+=v*v;sq[2]+=z*z;
      dot+=(a-p.mean[0])*u+(b-p.mean[1])*v+(c-p.mean[2])*z;
      err+=(a-u)**2+(b-v)**2+(c-z)**2;
    }
    const variance=sq.reduce((a,v,c)=>a+v-s[c]*s[c]/p.n,0);
    if(variance<100*p.n||p.varQ<100*p.n)return null;
    const correlation=dot/Math.sqrt(variance*p.varQ);
    const rmse=Math.sqrt(err/(3*p.n));
    return {x,y,correlation,rmse,score:correlation-.004*rmse};
  }
  function bestPatch(p,r){
    let best=null;
    // Broad translation search, then refine at one-pixel resolution.
    const ymax=Math.min(56-p.height,p.y+9),ymin=Math.max(0,p.y-9);
    const xmax=Math.min(r.w-p.width,30);
    function trial(x,y){const z=score(p,r,x,y);if(z&&(!best||z.score>best.score))best=z;}
    for(let y=ymin;y<=ymax;y+=2)for(let x=0;x<=xmax;x+=2)trial(x,y);
    if(!best)return null;
    const x=best.x,y=best.y;
    for(let j=Math.max(ymin,y-1);j<=Math.min(ymax,y+1);j++)
      for(let i=Math.max(0,x-1);i<=Math.min(xmax,x+1);i++)trial(i,j);
    return best;
  }
  function rank(q,kind,exclude=null){
    if(!q||!['hand','board'].includes(kind))return [];
    const x2=Math.min(q.w-3,kind==='hand'?34:45);
    if(x2-5<16)return [];
    const patches=[4,17,30].map(y=>patch(q,y,x2));
    const best=new Map();
    for(const r of refs){
      if(r.kind!==kind||r.source===exclude||r.w<x2-5)continue;
      // Require two distinct patches with coherent translation.
      const a=patches.map(p=>bestPatch(p,r));let pair=null;
      for(let i=0;i<3;i++)for(let j=i+1;j<3;j++){
        if(!a[i]||!a[j]||Math.abs(a[i].x-a[j].x)>5||
           Math.abs((a[i].y-patches[i].y)-(a[j].y-patches[j].y))>5)continue;
        const z={score:(a[i].score+a[j].score)/2,minCorr:Math.min(a[i].correlation,a[j].correlation),
          maxRMSE:Math.max(a[i].rmse,a[j].rmse),patches:[i,j]};
        if(!pair||z.score>pair.score)pair=z;
      }
      if(pair&&(!best.has(r.id)||pair.score>best.get(r.id).score))
        best.set(r.id,{...pair,id:r.id,source:r.source,origin:r.origin});
    }
    return [...best.values()].sort((a,b)=>b.score-a.score).slice(0,5);
  }
  function inspect(img,kind,exclude=null){
    const list=rank(queryPixels(img),kind,exclude),[a,b]=list;
    const hit=a&&b&&a.score>=.78&&a.score-b.score>=.18&&a.minCorr>=.82&&a.maxRMSE<=35?a.id:null;
    return {hit,list};
  }
  return {install,rank,inspect,meta:()=>({refs:refs.length,ids:new Set(refs.map(r=>r.id)).size})};
})();
