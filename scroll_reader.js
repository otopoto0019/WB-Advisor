// Full-screen and legacy window inputs share the same OCR templates.
const ScrollReader=(()=>{
  const W=960,H=925
  // Locate the four thin edges of the battle log in the 1920 x 1080 viewport.
  // Use bands clear of headings and list rows. Validate the result in detect().
  function panelArea(src,view){
    const [x,y,w,h]=view
    const {width:rw,height:rh,windowHeight:wh}=CaptureVision.reference
    const c=document.createElement('canvas')
    c.width=rw;c.height=rh
    const ctx=c.getContext('2d',{willReadFrequently:true})
    ctx.drawImage(src,x,y,w,h,0,0,rw,rh)
    function edge(from,to,vertical){
      const span=to-from+1
      const a=vertical?ctx.getImageData(from,140,span,720).data:ctx.getImageData(140,from,720,span).data
      const lum=new Float64Array(span)
      for(let i=0;i<span;i++)for(let k=0;k<720;k+=6){
        lum[i]+=a[4*(vertical?k*span+i:i*720+k)+1]/120
      }
      let pos=0,best=18
      for(let i=3;i<span-3;i++){
        const peak=lum[i]-Math.max(lum[i-3],lum[i+3])
        if(peak<=best)continue
        // A scrollbar can be brighter but is not continuous across the header.
        if(vertical){
          let count=0
          for(let k=0;k<720;k+=6){
            const n=4*(k*span+i)+1
            if(a[n]-Math.max(a[n-12],a[n+12])>12)count++
          }
          if(count<109)continue
        }
        best=peak;pos=i
      }
      if(!pos)return null
      const base=Math.max(lum[pos-3],lum[pos+3])
      let moment=0,weight=0
      for(let j=-2;j<=2;j++){
        const v=Math.max(0,lum[pos+j]-base)
        moment+=v*j;weight+=v
      }
      return from+pos+.5+moment/weight
    }
    const l=edge(0,130,true),r=edge(904,1035,true)
    const t=edge(16,96,false),b=edge(900,1020,false)
    if([r,t,b].some(v=>v==null))return null
    const sy=(b-t)/882
    const clippedLeft=(l==null||l<40)&&Math.abs(r-945)<4&&Math.abs(sy-rh/wh)<.01
    if(!clippedLeft&&l==null)return null
    const sx=clippedLeft?rh/wh:(r-l)/882
    if(sx<.96||sx>1.11||sy<.96||sy>1.11)return null
    const originX=clippedLeft?r-945.5*sx:l-63.5*sx,originY=t-36.5*sy
    return [x+originX*w/rw,y+originY*h/rh,w*sx,h*wh*sy/rh]
  }
  function normalized(src){
    const view=CaptureVision.viewport(src)
    const mode=CaptureVision.format(view[2],view[3])
    if(!mode)return null
    const {width,windowHeight}=CaptureVision.reference
    const [x,y,w,h]=mode==='full'?(panelArea(src,view)||view):view
    const c=document.createElement('canvas')
    c.width=W;c.height=H
    const ctx=c.getContext('2d',{willReadFrequently:true})
    ctx.drawImage(src,x,y,w,h,0,0,width,windowHeight)
    return c
  }
  function runs(lo,hi,ok,gap=0){
    const list=[]
    for(let i=lo;i<=hi;i++)if(ok(i)){
      const end=list.at(-1)
      if(!end||i-end[1]>gap+1)list.push([i,i])
      else end[1]=i
    }
    return list
  }
  function detect(src){
    const canvas=normalized(src)
    if(!canvas)return null
    const a=canvas.getContext('2d').getImageData(0,0,W,H).data
    function bar(x,y,w,h,ch=1){
      let v=0
      for(let j=y;j<y+h;j++)for(let i=x;i<x+w;i++)v+=a[(i+j*W)*4+ch]
      return v/(w*h)
    }
    const tabs=[95,303,508,715].map(x=>bar(x,149,195,13))
    const t=tabs.indexOf(Math.max(...tabs))
    if(tabs[t]<145||tabs.filter(n=>n>125).length!==1)return null
    // Close button, text of the title, and baseline under the active subtab.
    function bright(x,y,w,h){
      let total=0
      for(let j=y;j<y+h;j++)for(let i=x;i<x+w;i++){
        const p=(i+j*W)*4
        if(a[p]>175&&a[p+1]>165&&a[p+2]>115)total++
      }
      return total
    }
    if(bright(885,42,53,47)<110||bright(405,44,198,42)<320)return null
    const type=['last','played','dead','stats'][t]
    const left=bar(96,240,397,6),right=bar(510,240,400,6)
    if(t!==0&&Math.abs(left-right)<38)return null
    const side=t===0||right>left?1:0,top=t===0?211:287,bottom=869
    const track=runs(top,bottom,y=>bar(903,y,3,1)>103,3).filter(([s,e])=>e-s>=9)
    const thumb=track.sort((x,y)=>y[1]-y[0]-x[1]+x[0])[0]||[top,bottom]
    const length=thumb[1]-thumb[0]+1
    const pos=thumb[0]-top
    const atStart=pos<=3,atEnd=bottom-thumb[1]<=3
    const rows=[]
    let costs=null
    if(type==='stats'){
      const bands=runs(275,878,y=>bright(120,y,535,1)>6,4)
      for(const [s,e] of bands){
        const y=Math.round((s+e)/2)
        if(e-s<10||e-s>47||bright(829,y-17,68,34)<28)continue
        if(y<375){
          const dots=[138,181,224,268,311,354,397,441].map(x=>{
            const g=bar(x-8,y+39,16,16),b=bar(x-8,y+39,16,16,2)
            return g>115&&g-b>30
          })
          if(dots.some(Boolean))costs=dots.flatMap((on,i)=>on?[i+1]:[])
        }
        rows.push({y,role:'stat'})
      }
    }else{
      function border(y){
        const r=bar(210,y,410,1,0),g=bar(210,y,410,1),b=bar(210,y,410,1,2)
        return b-r>51&&g>72?1:r-b>46&&r>95?2:0
      }
      const lines=runs(t===0?197:271,884,y=>border(y)).map(([s,e])=>Math.round((s+e)/2))
      for(const start of lines){
        const end=lines.find(y=>Math.abs(y-start-72)<4&&border(y)===border(start))
        if(!end)continue
        const y=Math.round((start+end)/2)
        if(t===0){
          let green=0
          for(let j=y-20;j<y+20;j++)for(let x=103;x<144;x++){
            const k=(j*W+x)*4
            if(a[k+1]-a[k]>40)green++
          }
          // Only red, green-arrow play rows. Effects, creations and damage are anchors.
          rows.push({y,role:border(start)===2&&green>145?'play':'skip'+border(start)})
        }else rows.push({y,role:'card'})
      }
      if(t===0){
        for(const enemy of [true,false]){
          const bands=runs(201,882,y=>{
            let sum=0
            for(let x=350;x<650;x++){
              const k=(y*W+x)*4,r=a[k],g=a[k+1],b=a[k+2]
              if(enemy?r>155&&g>75&&r>g+35&&b>g+8:b>155&&g>128&&b>r+35)sum++
            }
            return sum>=16
          },3)
          for(const [s,e] of bands){
            const y=Math.round((s+e)/2)
            if(e-s>=14&&e-s<36&&!rows.some(r=>Math.abs(r.y-y)<40))
              rows.push({y,role:enemy?'enemy':'own'})
          }
        }
      }
    }
    rows.sort((a,b)=>a.y-b.y)
    // Only compare the actual row content, not the cursor or the surrounding board.
    for(const row of rows){
      const y=row.y
      row.sig=CaptureVision.signature(CaptureVision.crop(canvas,[698/W,(y-24)/H,110/W,48/H]))
    }
    return {canvas,type,side,key:type+side,top,bottom,pos,length,atStart,atEnd,rows,costs}
  }
  function cut(src,x,y,w,h,digits=false){
    const c=document.createElement('canvas')
    c.width=w*3;c.height=h*3
    const g=c.getContext('2d',{willReadFrequently:true})
    g.drawImage(src,x,y-h/2,w,h,0,0,c.width,c.height)
    const p=g.getImageData(0,0,c.width,c.height),a=p.data
    for(let i=0;i<a.length;i+=4)a[i]=a[i+1]=a[i+2]=((digits?211:195)-Math.min(a[i],a[i+1],a[i+2]))*(digits?4.5:2.7)
    g.putImageData(p,0,0)
    return c
  }
  // Small banner samples supplement the general Japanese name recognizer.
  const refs=[[90031110, "BggIBwkJCAgGDAwJDAwJCQkGBQUDAgICBQcHBggICAgGCwsIDg0KDQwJBwcEAgMCBAYGBgcHCAgGDQ0KCQkHDQwKCAcEAwQCAwQFBQYGCAkGDg4LCQkGDAwJCAgFBAUDAgMEBAQECAgGDQ0KDAwJDAwJCAgFBQYEAgMEAwQEBwcFDAwJDg4LDQwJCAgFBQYDAwMEAwQDBwcGCgoHDQ0KCwsICAkGBAYDAwQEAwQDBQYECQkHDAwJCwsIBwgFBQcE"], [10931110, "AwMEBgMDCgUEDgwHEA8JDQsJDQYEDQUDAwMEBgMDCgUEDgwIEA8JDQkGDQYEDAUDAwMEBwMDCgQECwgFDgwHCwYFDAYEDAUDAwMEBwQECQQDCQUEDAgFCQUEDAUDDAUDAwMEBwQECAMDCAQECgYECAQEDAUDDAUDBAQEBwQDCAMDBwMECQUECQQEDAUDDAUDBAUFBgMECQQDBwQECAQECQQEDAQDDAUDBQUFBQMECQQECwcFBwQECQMDCwQDCwQD"], [10833110, "BwgIBQUIBAQIBgUFCggHCwgIDAoJBgUEBwcIBAQHBAQJBgUGCggIDgsLDAoJBwYEBgYIBAQIBQYKBgUHCgkKDgwMDAkICQgHBAUIBAQIBgYLBgUIDAwNDgwMCggHCwoJAwQIAwQIBQYLBgUJDgwMDw0MCQcGDAsJAwQIBAUJBQYKBgYJDQoJDgwKCwkIDQwLBAUJBQYKBgcLBwcKDAkICwgHDg0MDw4OBAUJBAYJCAkLCgoLDQoJCwgHDg4NDAsL"], [10932110, "BQYHBQUGBgYHBwYGBwUGCQYHBwUGBgUGBQYHBgYHBgUGBgUFBwUGCggICAcIBwYHBQYHBgcIBAQFBAMEBwUFCggJCAcIBwcIBQUHBgYHBAQEBAMDBwUGCggJCAcICQgJBQUHBQUGBAQEAwIDBwYGCgkJCgoKCgoMBQYHBAUGBAMEAgICBgUFCggJDAsNCwsNBQYHBAQFBAQEAwIDBAMECQgJCwsMCwwOBAUGBAQFBQQFAwMDBAMECgkKCwsNDQ0Q"], [10931310, "BwcJBwcICQkKCgkKCAkLCAkKCAcICwoLBwcJCAcJCQgKCQkKCgoLBwcIBwYHDAwNBwcJCAcJCAcJBwYICgoMBgYHBQQGDAsMBwcJCAcJBwcJBQUHCgoMBAQGBAMEDQsMBwYJCQcJBwYJBQQGCQgKBAMFBQQFDw4PBwcJCQcKCAYJBAMFBwYIBQQGBwUHEBARCAcKCggLCggLBQMGBQQHBgMGCAUHEBARCAcJCQcKCwgLBgQHBgQHBgMHCQQHDg8R"], [10031320, "BQUEBgYEBAQDBQQDBgQDBwUEBgQDBQMCBQUEBQQEAwMCBAMCBgQDCAYEBgUDBAMBBAQEBAMDBAMCBQQCBwQECgcFBgUDBQQBAwMDBAQEBQQDBgYDBwQDDQgGBwUDBwUCAwMEBgUFBwUDBwgDCAUEDQgFCAUDCAYCAwMECAcGCAYECAoECgcECwcECQYDCQYDAwMECQgGCQcFCQoECwsFCwgECgkECQYDAwMDCQgGCgcFCQgEDg8FDAwFDQ0FCQYD"], [10833110, "BQQHCAYFCggHCwkIDAoIBgUEDAwJDAwJBQQICAYGCwgIDgsKDAkIBwYFDA0JCwwIBgUJCAYHDAsLDQsKCwgHCgkICwwJCQsIBgYKBwYIDg0NDgwLCAYFDQsKCgsKBwkIBgYKBwYIDgwMDw0MCAYFDQwLCgsKBggIBgYKBwcJDQoJDgsKCwkIDQwMCgoLBwcJBwcKCAcJDAkICwgHDg0MDw4OCgoLCAgJCgoLCwoKDQoJCwkIDQ0MDAsKDAsLCwoK"], [90031310, "BQQEBQQEBAMDAgMEBgUGBwYGBwYGCQgKBAMDBQQEBgQFAwMEBgYHBwYGBwUGCQgKBQQECAYGCQcIBAQEBgYHBwYGBwYHCQgLBwUFCggICggJBQUFBwYGBwYHBwYICQgMBwUFCwkJCgkJBQYGCAcGBwcIBwcJCgkOBgQFCwgJCQkJBgcICAcGBgYIBwcKCwsPBQQFCggICgkJCAkKCQkJBQcJCAkMDQ0RBAQFCQcICQgICgoKCw0NBQkNCgsPDw8S"]].map(([id,b])=>[id,Array.from(atob(b),c=>c.charCodeAt(0))])
  function multiplier(canvas,y){
    const bytes=canvas.getContext('2d').getImageData(778,y-16,79,33).data
    const light=(x,j)=>{
      const k=((j+16)*79+x-778)*4
      return Math.max(0,Math.min(1,(Math.min(bytes[k],bytes[k+1],bytes[k+2])-105)/90))
    }
    let best=0,cross
    for(let x=787;x<=820;x++)for(let dy=-1;dy<=3;dy++){
      let score=0
      for(let j=-7;j<=7;j++){
        score+=light(x+j,j+dy)+light(x-j,j+dy)
        if(Math.abs(j)>3)score-=light(x,j+dy)
      }
      if(score>best){best=score;cross=x}
    }
    if(best<12)return {wide:true,uncertain:true}
    if(cross<810)return {wide:true}
    // Narrow vertical "1" and the crossbar of "4" are especially common.
    const cols=Array.from({length:21},(_,i)=>Array.from({length:24},(_,j)=>light(831+i,j-11)).reduce((a,b)=>a+b,0))
    const left=cols.slice(0,9).reduce((a,b)=>a+b,0)
    const right=cols.slice(16).reduce((a,b)=>a+b,0)
    const stem=cols.indexOf(Math.max(...cols))
    // A pale banner may add a few bright pixels to each column left of a 1.
    const thin=cols[11]>18&&cols[12]>18&&Math.max(...cols.slice(0,10),...cols.slice(14))<5
    if(cols[stem]>14&&stem>=10&&stem<=13&&(left<13||thin)&&right<6)return {number:1}
    if(cols[stem]>14&&stem>=12&&stem<=15&&left>11&&right>1&&right<13){
      const horizontal=Math.max(...[2,3,4,5,6].map(j=>Array.from({length:16},(_,x)=>light(x+834,j)).reduce((a,b)=>a+b,0)))
      if(horizontal>=9)return {number:4}
    }
    return {}
  }
  function prepare(frame){
    for(const row of frame.rows){
      const y=row.y,c=frame.canvas
      if(['card','play'].includes(row.role))row.id=CaptureVision.match(row.sig,refs,1.65)
      if(row.role==='card'){
        row.label=cut(c,174,y,488,48)
        const amount=multiplier(c,y)
        if(amount.number)row.n=amount.number
        else row.count=amount.wide?cut(c,806,y,49,36,true):cut(c,827,y,28,34,true)
      }else if(row.role==='play')row.label=cut(c,150,y,510,46)
      else if(row.role==='stat'){
        row.label=cut(c,116,y,680,52)
        row.count=cut(c,830,y,68,48)
      }
    }
    delete frame.canvas
  }
  function cardName(raw,play){
    const s=raw.normalize('NFKC').replace(/\s/g,'').replace(/をプレイ.*$/,'')
    const parsed=BattleLog.parse(s,play?'last':'played')
    if(parsed.cards.length===1){
      const card=parsed.cards[0]
      return {id:card.id,fuzzy:card.fuzzy}
    }
    const text=PortalMatch.normalize(s)
    if(text.length<4)return {}
    const ids=new Set()
    for(const [key,id] of PortalMatch.aliases){
      if(!id||key.length!==text.length)continue
      let difference=0
      for(let j=0;j<key.length;j++)if(text[j]!==key[j])difference++
      if(difference<=1)ids.add(id)
    }
    return ids.size===1?{id:[...ids][0],fuzzy:true}:{}
  }
  async function read(f,valid=()=>true){
    for(const r of f.rows){
      if(!valid())return
      if(!r.label)continue
      const name=r.id?PortalIndex.cards[r.id][0]:await BattleLog.lineOCR(r.label)
      r.raw=name.trim().replace(/\s/g,'')
      if(r.role==='stat'){
        r.tag=['実験体','連携','コンボ','信仰'].find(k=>r.raw.includes(k))
        if(/元のコスト/.test(r.raw))r.tag='コスト'
      }else if(!r.id)Object.assign(r,cardName(r.raw,r.role==='play'))
      if(r.count){
        const n=(await BattleLog.lineOCR(r.count)).normalize('NFKC').replace(/\s/g,'')
        if(/^\d{1,2}$/.test(n))r.n=Number(n)
        else if(r.role==='card'&&!WBPhase3.enabled.value)r.n=CaptureVision.number(r.count,1,99)
      }
      delete r.label;delete r.count
    }
  }
  return {detect,prepare,read}
})()
