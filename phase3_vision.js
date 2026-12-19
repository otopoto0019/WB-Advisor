
// Phase 3: full-HD Simple-stage calibrated recognizers. Read-only observations,
// no guesses for hidden state. Legacy path can be disabled for regression measurement.
const WBPhase3=(()=>{
  const cv=CaptureVision;
  const enabled={value:true},geometryEnabled={value:true};
  const refs={number:[],opening:[],hand:[],ground:[],board:[],crest:[]};
  const distance=(a,b)=>{
    if(a.length!==b.length||!a.length)return Infinity;
    let sum=0;for(let i=0;i<a.length;i++)sum+=(a[i]-b[i])**2;
    return Math.sqrt(sum/a.length);
  };
  const desc=(img,w=16,h=18)=>Array.from(cv.average(img,w,h),v=>Math.round(v/8));
  const gray=(img)=>{const a=cv.average(img,16,18),out=[];for(let i=0;i<a.length;i+=3)out.push(Math.round((a[i]*.3+a[i+1]*.6+a[i+2]*.1)/8));return out};
  function rank(a,rows,max=2.0,margin=.6){
    const best=new Map();
    for(const [id,b] of rows){const score=distance(a,b);if(score<(best.get(id)??Infinity))best.set(id,score)}
    const list=[...best].sort((x,y)=>x[1]-y[1]),first=list[0],second=list[1];
    // Require a real distinct competitor; a one-class reference set is not proof.
    const hit=first&&second&&first[1]<=max&&second[1]-first[1]>=margin?first[0]:null;
    return {hit,list};
  }
  function numeric(img,k,min,max){
    if(!enabled.value)return null;
    const rows=refs.number.filter(([key,n])=>key===k&&n>=min&&n<=max).map(([,n,b])=>[n,b]);
    return rank(gray(img),rows,1.65,.50).hit;
  }
  function openingName(src,r){
    // name band stays visible when exchange-arrow overlays the card art
    const [x,y,w,h]=r;
    return desc(cv.crop(src,[x-w*.08,y-h*.29,w*1.16,h*.15]),24,6);
  }
  function handArt(src,{x,y,sx,sy=1,angle,cols}){
    const sample=document.createElement('canvas');sample.width=166;sample.height=112;
    const ctx=sample.getContext('2d',{willReadFrequently:true});
    ctx.translate(-18,-28);ctx.rotate(-angle);ctx.scale(1/sx,1/sy);ctx.drawImage(src,-x,-y,1920,1080);
    // A common narrow left strip remains visible for dense hand fans.
    const cut=cv.crop(sample,[0,.08,.45,.86],112);
    return desc(cut,10,16);
  }
  function card(src,r,kind,hand){
    if(!enabled.value)return null;
    const a=kind==='opening'?openingName(src,r):kind==='hand'&&hand?handArt(src,hand):null;
    if(!a)return null;
    const rows=refs[kind].map(([id,b])=>[id,b]);
    return rank(a,rows,kind==='opening'?2.05:2.35,kind==='opening'?.70:.75).hit;
  }
  function vacant(v,z){
    if(!enabled.value)return false;
    const subset=a=>{const b=[];for(let y=0;y<8;y++)for(let x=12;x<40;x++)for(let c=0;c<3;c++)b.push(a[(y*52+x)*3+c]);return b};
    return refs.ground.some(([zone,b])=>zone===z&&distance(subset(v),subset(b))<1.15&&
       Array.from({length:7},(_,j)=>{let a=[],q=[];for(let y=0;y<8;y++)for(let x=12+j*4;x<16+j*4;x++)for(let c=0;c<3;c++){let i=(y*52+x)*3+c;a.push(v[i]);q.push(b[i])}return distance(a,q)}).every(d=>d<1.8));
  }
  const crestCenters={own:[[78,870],[182,870],[286,870],[130,784],[234,784]],
    opp:[[1536,70],[1432,70],[1328,70],[1484,154],[1380,154]]};
  function crestDescriptor(src,z,i){
    const [x,y]=crestCenters[z][i];
    return desc(cv.crop(src,[(x-34)/1920,(y-34)/1080,68/1920,68/1080]),12,12);
  }
  function crestRow(src,z){
    if(!enabled.value||cv.format(src.width,src.height)!=='full')return null;
    const slots=crestCenters[z].map((_,i)=>{
      const a=crestDescriptor(src,z,i);
      const rows=refs.crest.filter(([zone,index,id])=>id!==0||(zone===z&&index===i)).map(([, ,id,b])=>[id,b]);
      const result=rank(a,rows,2.15,.9);
      return {slot:i,id:result.hit,ranked:result.list.slice(0,3)};
    });
    // Icons must be contiguous in display order. Only two known perpetual
    // crests are calibrated. Empty is evidence from the matching empty slot.
    const ids=slots.map(s=>s.id),occupied=ids.filter(id=>id>0);
    const complete=ids.every(id=>id!==null)&&ids.every((id,i)=>i<occupied.length?id>0:id===0)
      &&new Set(occupied).size===occupied.length;
    return {slots,complete,items:complete?occupied.map(id=>({id,count:-1})):null};
  }
  function install(data){for(const k of Object.keys(refs))refs[k]=Array.isArray(data[k])?data[k]:[]}
  function append(data){for(const k of Object.keys(refs))if(Array.isArray(data[k]))refs[k].push(...data[k])}
  return {enabled,geometryEnabled,refs,rank,desc,gray,openingName,handArt,numeric,card,vacant,crestRow,crestDescriptor,install,append};
})();
