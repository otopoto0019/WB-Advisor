// Low-resolution descriptors only. No requests to Deck Portal while playing.
const PortalMatch=(()=>{
  const index=PortalIndex, byKind={}, aliases=new Map()
  const normalize=s=>String(s).normalize('NFKC').replace(/[\s「」『』【】・,、。.'’"‐—!！?？:：]/gu,'').toLowerCase()
  function alias(s,id){
    const k=normalize(s)
    if(k)aliases.set(k,aliases.has(k)&&aliases.get(k)!==id?null:id)
  }
  for(const [id,[name]] of Object.entries(index.cards))alias(name,+id)
  for(const [id,kind,name] of index.records)if(name)alias(name,id)
  const distance=(a,b,limit)=>{
    let s=0
    for(let i=0;i<a.length;i++){
      s+=(a[i]-b[i])**2
      if((i&31)===31&&s>limit)return Infinity
    }
    return s
  }
  function templates(type){
    if(!byKind[type]){
      const k=index.boxes.indexOf(type)
      byKind[type]=index.records.map(([id,kind,alias,hash,...values])=>
        [id,kind,alias,Uint8Array.from(atob(values[k]),c=>c.charCodeAt(0))])
    }
    return byKind[type]
  }
  function rank(sig,context,slot='',radius=6.5){
    const types=context==='opening'?['opening','art','full']:
      context==='hand'?[/hand5_[04]$/.test(slot)?'edge':'hand','edge','opening','art','full']:
      context==='board'?['board','center','icon','art','full','opening']:['icon','art','full','board','center','opening']
    const best=new Map()
    for(const type of new Set(types)){
      for(const [id,kind,alias,b] of templates(type)){
        if((context==='hand'||context==='opening')&&kind.endsWith('evo'))continue
        if(context==='board'&&index.cards[id][2]===4)continue
        const diff=distance(sig,b,192*radius**2)
        if(!isFinite(diff))continue
        const error=Math.sqrt(diff/192)
        if(error<(best.get(id)?.error??Infinity))best.set(id,{id,kind,alias,error})
      }
    }
    return Array.from(best.values()).sort((a,b)=>a.error-b.error).slice(0,3)
  }
  function accept([hit,other]){
    if(!hit)return null
    const lead=other?other.error-hit.error:Infinity
    if(hit.error<=3.35&&lead>=.55)return hit
    // Outside the original range, demand a clearer separation.
    return hit.error<=4.2&&lead>=1.0?hit:null
  }
  function find(sig,context,slot=''){
    return accept(rank(sig,context,slot,5.3))
  }
  // Undo the in-game fan rotation. Compare only the columns left of the next card.
  function visibleHand(image,{x,y,sx,sy=1,angle,cols}){
    const sample=document.createElement('canvas')
    sample.width=166;sample.height=112
    const ctx=sample.getContext('2d',{willReadFrequently:true})
    ctx.translate(-18,-28)
    ctx.rotate(-angle)
    ctx.scale(1/sx,1/sy)
    ctx.drawImage(image,-x,-y,1920,1080)
    const a=CaptureVision.signature(sample)
    const best=new Map()
    for(const [id,kind,alias,b] of templates('edge')){
      if(kind.endsWith('evo'))continue
      let err=0
      for(let row=0;row<8;row++){
        const start=row*24
        for(let j=start;j<start+3*cols;j++)err+=(a[j]-b[j])**2
      }
      const error=Math.sqrt(err/(24*cols))
      if(error<6.5&&error<(best.get(id)?.error??Infinity))best.set(id,{id,kind,alias,error})
    }
    const list=[...best.values()].sort((a,b)=>a.error-b.error).slice(0,3)
    let hit=accept(list)
    if(cols<8&&hit&&(hit.error>3.1||list[1]&&list[1].error-hit.error<.85))hit=null
    return {hit,list}
  }
  function inspect(image,r,kind,slot=''){
    const [x,y,w,h]=r
    const ratio=w*image.width/(h*image.height)
    const sample=area=>rank(CaptureVision.signature(CaptureVision.crop(image,area)),kind,slot)
    let list=[]
    if(ratio>.64&&ratio<.86){
      list=sample([x+w*102/530,y+h*165/687,w*325/530,h*358/687])
      if(accept(list))return {list,hit:accept(list)}
    }
    const whole=sample(r)
    if(accept(whole)||(whole[0]?.error??Infinity)<(list[0]?.error??Infinity))list=whole
    return {list,hit:accept(list)}
  }
  const recognize=(...args)=>inspect(...args).hit
  const resolve=s=>aliases.get(normalize(s))||null
  return {visibleHand,rank,find,recognize,inspect,accept,resolve,normalize,aliases}
})()
