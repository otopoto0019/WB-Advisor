/* Shared board-only reader: no state writes. */
const WBAsyncBoard=(()=>{
function read(src,regions,settings){
     const cv=CaptureVision,db=settings.db, allowed=new Set(settings.allowed);
     const cardValid=(z,id)=>allowed.has(id);
    const [sx,sy,w,h]=cv.viewport(src);
    const c=document.createElement('canvas');c.width=w;c.height=h;
    c.getContext('2d').drawImage(src,sx,sy,w,h,0,0,w,h);
    if(!WBScreen.hasHud(c)||WBScreen.activeSide(c)!=='opp'||WBScreen.sceneHint(c)||WBScreen.detailOverlay(c))return null;
    const layout=WBScreen.battleLayout(c,[]),fields=[],edits={},counts={};
    for(const z of ['own','opp']){
      if(!regions[z==='own'?'own_board':'opponent_board']?.stable)continue;
      let n=layout.counts[z];
      if(n==null&&WBScreen.isVacant(WBScreen.ground(c,z),z,db.ground?.[z]))n=0;
      if(!Number.isInteger(n)||n<0||n>5)continue;
      const row=[];
      for(let i=0;i<n;i++){
        const key=z+n+'_'+i,r=layout.boxes[key];if(!r)break;
        const img=cv.crop(c,r),sig=cv.signature(img);
        const custom=db.examples.filter(e=>e[2]==='board'&&cardValid(z,e[0]));
        let a=cv.match(sig,custom,1.5),taught=a!=null;
        if(a==null)a=WBScreen.boardRects.get(r)??cv.match(sig,WBScreen.faces,2.45);
        if(a==null)a=PortalMatch.inspect(c,r,'board',key).hit?.id??cv.match(sig,[...custom,...WBScreen.examples.filter(e=>e[2]==='board'&&cardValid(z,e[0]))],2.9);
        if(!taught&&cv.format(c.width,c.height)==='full'){
          const b=WBPhase3.card(c,r,'board',null);
          if(b!=null&&(cardValid(z,b)||PortalIndex.cards[b])){if(a!=null&&a!==b)break;a=b}
        }
        if(a==null&&settings.patch===true)a=WBPatchSearch.inspect(img,'board').hit;
        if(a==null||!cardValid(z,a))break;
        row.push({key,id:a});
      }
      if(row.length!==n)continue; // missing identity invalidates the entire row
      counts[z]=n;for(const r of row){fields.push({id:r.key,z,card:true});edits[r.key]={value:r.id}}
    }
    if(!Object.keys(counts).length)return null;
    return {mode:'battle',side:'opp',counts,fields,edits};
  }
return {read};
})();
