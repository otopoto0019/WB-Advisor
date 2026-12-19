// Local-only image processing. Rectangles are fractions of the source frame.
const CaptureVision = (() => {
  'use strict'
  const canvas = (w,h) => Object.assign(document.createElement('canvas'),{width:w,height:h})
  function crop(src,r,edge=140) {
    const [x,y,w,h] = r
    const sw=src.width*w, sh=src.height*h, f=edge/Math.max(sw,sh)
    const out=canvas(Math.max(1,Math.round(sw*f)),Math.max(1,Math.round(sh*f)))
    const ctx=out.getContext('2d',{willReadFrequently:true})
    ctx.imageSmoothingQuality='high'
    ctx.drawImage(src,x*src.width,y*src.height,sw,sh,0,0,out.width,out.height)
    return out
  }
  // Average pixel areas explicitly. Browser/GPU downscaling can undersample the art.
  function average(img,w,h){
    const sw=img.width,sh=img.height
    const px=img.getContext('2d').getImageData(0,0,sw,sh).data
    const out=new Uint8ClampedArray(w*h*3)
    for(let j=0;j<h;j++)for(let i=0;i<w;i++){
      const l=i*sw/w,r=(i+1)*sw/w,t=j*sh/h,b=(j+1)*sh/h
      let red=0,green=0,blue=0
      for(let y=Math.floor(t);y<b;y++){
        const dy=Math.min(y+1,b)-Math.max(t,y)
        for(let x=Math.floor(l);x<r;x++){
          const a=dy*(Math.min(x+1,r)-Math.max(l,x)),k=(y*sw+x)*4
          red+=a*px[k];green+=a*px[k+1];blue+=a*px[k+2]
        }
      }
      const k=3*(j*w+i),area=(r-l)*(b-t)
      out[k]=red/area;out[k+1]=green/area;out[k+2]=blue/area
    }
    return out
  }
  function signature(img){
    return Array.from(average(img,8,8),v=>v>>3)
  }
  // Full screen is the default. Only the legacy window layout may have a title bar.
  const reference=Object.freeze({width:1920,height:1080,windowHeight:1009})
  function format(w,h){
    if(!(w>0&&h>0))return ''
    if(Math.abs(w/h-reference.width/reference.height)<.018)return 'full'
    return Math.abs(w/h-reference.width/reference.windowHeight)<.035?'window':''
  }
  // Windows window capture sometimes includes a uniform title bar above the game.
  // Require both the expected aspect after cropping and a visible horizontal edge.
  function viewport(src){
    const w=src.videoWidth||src.width,h=src.videoHeight||src.height
    if(format(w,h)==='full'||w<320)return [0,0,w,h]
    const extra=h-Math.round(w*reference.windowHeight/reference.width)
    if(extra<.009*w||extra>.034*w)return [0,0,w,h]
    const c=canvas(128,extra+6),ctx=c.getContext('2d',{willReadFrequently:true})
    ctx.drawImage(src,0,0,w,c.height,0,0,128,c.height)
    const a=ctx.getImageData(0,0,128,c.height).data
    let flat=0,jump=0
    for(let x=20;x<110;x++){
      const k=(row)=>(row*128+x)*4
      const delta=(i,j)=>Math.max(...[0,1,2].map(t=>Math.abs(a[k(i)+t]-a[k(j)+t])))
      if(delta(3,extra-4)<14&&delta(3,Math.floor(extra/2))<14)flat++
      if(delta(extra-4,extra+4)>22)jump++
    }
    return flat>=72&&jump>=53?[0,extra,w,h-extra]:[0,0,w,h]
  }
  function match(a,examples,limit=4.1) {
    const best=new Map()
    for(const [id,b] of examples) {
      if(b.length!==a.length)continue
      let error=0
      for(let i=0;i<a.length;i++) error+=(a[i]-b[i])**2
      const dist=Math.sqrt(error/a.length)
      if(dist<(best.get(id)??Infinity)) best.set(id,dist)
    }
    const ranked=[...best].sort((p,q)=>p[1]-q[1])
    if(!ranked.length||ranked[0][1]>limit)return null
    if(ranked.length>1 && ranked[1][1]-ranked[0][1]<0.85)return null
    return ranked[0][0]
  }
  // Normalize foreground ink to a soft 20 x 24 grid. Keep aspect as a feature.
  function shape(gray,w,h,level,inverse=false) {
    const mask=new Uint8Array(gray.length)
    let left=w,top=h,right=-1,bottom=-1,pixels=0
    for(let i=0;i<gray.length;i++){
      if(inverse ? gray[i]>=level : gray[i]<=level)continue
      const x=i%w, y=Math.floor(i/w)
      mask[i]=1
      left=Math.min(x,left);right=Math.max(x,right)
      top=Math.min(y,top);bottom=Math.max(y,bottom);pixels++
    }
    const dx=right-left+1,dy=bottom-top+1
    if(dx<3||dy<7||dy<h*.32||dx/dy>2.65||dx/dy<.09||
       pixels<dx*dy*.085||pixels>dx*dy*.87)return null
    const bits=new Float32Array(480)
    let norm=0
    for(let y=0;y<24;y++)for(let x=0;x<20;x++){
      let n=0
      for(const v of [.2,.5,.8])for(const u of [.2,.5,.8]){
        n+=mask[(top+Math.floor((y+v)*dy/24))*w+left+Math.floor((x+u)*dx/20)]
      }
      bits[20*y+x]=n/9
      norm+=(n/9)**2
    }
    return {bits,norm,aspect:dx/dy,center:(left+right+1)/(2*w)}
  }
  function channels(img) {
    const data=img.getContext('2d').getImageData(0,0,img.width,img.height).data
    const gray=new Uint8Array(data.length/4),white=new Uint8Array(gray.length)
    let hi=0,lo=255
    for(let i=0;i<gray.length;i++){
      const r=data[4*i],g=data[4*i+1],b=data[4*i+2]
      gray[i]=(r*3+g*6+b)/10
      white[i]=Math.min(r,g,b)
      hi=Math.max(hi,gray[i]);lo=Math.min(lo,gray[i])
    }
    return {gray,white,hi,lo}
  }
  let glyphs
  function references(){
    const c=canvas(158,94),ctx=c.getContext('2d',{willReadFrequently:true})
    const refs=[]
    ctx.textAlign='center'
    for(const font of ['bold 72px Arial','bold 72px Georgia','72px "Times New Roman"',
                       '72px Arial','bold 72px "Times New Roman"']){
      ctx.font=font
      for(let n=0;n<100;n++){
        ctx.fillStyle='black';ctx.fillRect(0,0,c.width,c.height)
        ctx.fillStyle='white';ctx.fillText(String(n),79,74)
        const s=shape(channels(c).gray,c.width,c.height,127)
        if(s) refs.push({...s,n})
      }
    }
    return refs
  }
  function number(img,min,max){
    const {gray,white,hi,lo}=channels(img)
    if(hi-lo<44)return null
    if(!glyphs)glyphs=references()
    const scores=new Map()
    for(const [plane,t,inv] of [[gray,lo+.57*(hi-lo),false],[gray,lo+.75*(hi-lo),false],
                                  [white,168,false],[gray,lo+.35*(hi-lo),true]]){
      const s=shape(plane,img.width,img.height,t,inv)
      if(!s||s.center<.24||s.center>.76)continue
      for(const g of glyphs){
        if(g.n<min||g.n>max)continue
        const aspect=Math.abs(Math.log(s.aspect/g.aspect))
        if(aspect>.46)continue
        let dot=0
        for(let j=0;j<s.bits.length;j++)dot+=s.bits[j]*g.bits[j]
        const err=1-dot/Math.sqrt(s.norm*g.norm)+aspect*.13
        if(err<(scores.get(g.n)??Infinity))scores.set(g.n,err)
      }
    }
    const best=[...scores].sort((a,b)=>a[1]-b[1])
    if(!best.length||best[0][1]>.19||(best[1]&&best[1][1]-best[0][1]<.022))return null
    return best[0][0]
  }
  // Isolate the ink from the blue/red shield. Require two substantial neighbouring
  // glyphs before competing with the calibrated single-digit reader.
  function doubleBadge(img){
    const w=60,h=78,px=average(img,w,h)
    let winner=null
    for(const level of [168,202,135]){
      const a=new Uint8Array(w*h)
      for(let y=11;y<67;y++)for(let x=1;x<w-1;x++){
        const i=y*w+x,j=i*3,r=px[j],g=px[j+1],b=px[j+2]
        if(g>=level&&((r>level-30&&b>level-35)||(g>b+68&&g>r+7)))a[i]=255
      }
      const keep=new Uint8Array(w*h),cols=[]
      for(let i=0;i<a.length;i++)if(a[i]){
        const q=[i];a[i]=0
        let l=w,r=0,t=h,b=0
        for(let k=0;k<q.length;k++){
          const p=q[k],x=p%w,y=Math.floor(p/w)
          l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=Math.max(b,y)
          for(const n of [p-w,p-1,p+1,p+w])if(a[n]){a[n]=0;q.push(n)}
        }
        if(b-t<19||q.length<60||r-l<5||Math.abs(t+b-78)>18)continue
        for(const p of q)keep[p]=255
        cols.push({l,r,t,b})
      }
      if(!cols.length)continue
      const s=shape(keep,w,h,127)
      if(!s||s.aspect<.79||s.aspect>1.9||Math.abs(s.center-.5)>.12)continue
      if(!glyphs)glyphs=references()
      const scores=new Map()
      for(const g of glyphs){
        if(g.n<10||Math.abs(Math.log(s.aspect/g.aspect))>.42)continue
        let dot=0
        for(let j=0;j<480;j++)dot+=s.bits[j]*g.bits[j]
        const loss=1-dot/Math.sqrt(s.norm*g.norm)+.055*Math.abs(Math.log(s.aspect/g.aspect))
        if(loss<(scores.get(g.n)??Infinity))scores.set(g.n,loss)
      }
      const [first,second]=[...scores].sort((a,b)=>a[1]-b[1])
      if(first&&first[1]<.18&&(second?.[1]??1)-first[1]>.018&&first[1]<(winner?.[1]??1))winner=first
    }
    return winner?.[0]??null
  }
  // Independently classify separated glyphs. Never remove a leading digit
  // merely because the other digit is easier to read.
  function badge15(img,min=0,max=99){
    const w=60,h=78,rgb=average(img,w,h),votes=[];
    for(const cut of [145,175,205]){
      const mask=new Uint8Array(w*h);
      for(let y=5;y<h-5;y++)for(let x=0;x<w;x++){
        const k=y*w+x,j=3*k,r=rgb[j],g=rgb[j+1],b=rgb[j+2];
        if(g>=cut&&((r>=cut-24&&b>=cut-30)||(g>b+68&&g>r+7)))mask[k]=1;
      }
      const parts=[];
      for(let i=0;i<mask.length;i++)if(mask[i]){
        const q=[i];mask[i]=0;
        let l=w,t=h,r=0,b=0;
        for(let j=0;j<q.length;j++){
          const p=q[j],x=p%w,y=Math.floor(p/w);
          l=Math.min(x,l);r=Math.max(x,r);t=Math.min(y,t);b=Math.max(y,b);
          for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
            const k=p+dy*w+dx;
            if(x+dx>=0&&x+dx<w&&mask[k]){mask[k]=0;q.push(k)}
          }
        }
        if(q.length>=30&&b-t>=12)parts.push({l,t,r,b,q});
      }
      if(parts.length<1||parts.length>2)continue;
      parts.sort((a,b)=>a.l-b.l);
      const a=parts[0],b=parts.at(-1);
      if(Math.abs(a.l+b.r+1-w)>10||parts.some(p=>p.l<1||p.r>=w-1||
          p.b-p.t<22||p.b-p.t>49||Math.abs(p.t+p.b+1-h)>15))continue;
      if(parts.length===2&&(b.l-a.r<1||b.l-a.r>12||Math.abs(a.t-b.t)>5||Math.abs(a.b-b.b)>5))continue;
      let n=0,valid=true;
      for(const p of parts){
        const plane=new Uint8Array(w*h);
        for(const j of p.q)plane[j]=255;
        const s=shape(plane,w,h,127);
        if(!s||s.aspect>.88){valid=false;break}
        if(!glyphs)glyphs=references();
        const scores=Array(10).fill(Infinity);
        for(const g of glyphs){
          if(g.n>9)continue;
          const diff=Math.abs(Math.log(s.aspect/g.aspect));
          if(diff>.36)continue;
          let dot=0;
          for(let k=0;k<480;k++)dot+=s.bits[k]*g.bits[k];
          scores[g.n]=Math.min(scores[g.n],1-dot/Math.sqrt(s.norm*g.norm)+.06*diff);
        }
        const [first,second]=scores.map((v,k)=>[k,v]).sort((x,y)=>x[1]-y[1]);
        if(first[1]>.115||second[1]-first[1]<.038||
           (parts.length===2&&p===a&&first[0]===0)){valid=false;break}
        n=n*10+first[0];
      }
      if(valid)votes.push(n);
    }
    const v=votes[0];
    return votes.length>=2&&votes.every(x=>x===v)&&v>=min&&v<=max?v:null;
  }

  return {badge15,doubleBadge,crop,signature,match,number,viewport,average,reference,format}
})()
