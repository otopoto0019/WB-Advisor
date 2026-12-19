/* Experimental board geometry fallback. No card ID is inferred here. */
const WBPosition=(()=>{
 const refs=Object.fromEntries(Object.entries(WBPositionRefs).map(([z,rs])=>[z,rs.map(s=>Uint8Array.from(atob(s),x=>x.charCodeAt(0)))]));
 let mode='off';const modes=['off','shadow','strict','layout'];
 function setMode(v){if(!modes.includes(v))throw Error('invalid position mode');mode=v;}
 const mean=a=>a.reduce((s,v)=>s+v,0)/a.length;
 function candidates(v,overlay=false,strict=false){
   if(v.length!==9||v.some(x=>!Number.isFinite(x)||x<0||x>255))return [];
   const found=[];
   for(let n=1;n<=5;n++){
     const ids=Array.from({length:n},(_,i)=>5-n+2*i);
     if(overlay&&ids[0]<2)continue;
     const a=ids.map(i=>v[i]),b=ids.slice(1).map(i=>v[i-1]);
     const outside=v.filter((_,i)=>(i<ids[0]-1||i>ids.at(-1)+1)&&!(overlay&&i<2));
     if(Math.min(...a)<(strict?38:30)||outside.some(x=>x>(strict?24:35)))continue;
     if(b.length&&mean(a)-mean(b)<(strict?23:14))continue;
     if(n===1&&(v[2]>35||v[6]>35||a[0]-Math.max(v[3],v[5])<15))continue;
     found.push(n);
   }
   return found;
 }
 function features(src,z){
   const c=document.createElement('canvas');c.width=480;c.height=270;
   const ctx=c.getContext('2d',{willReadFrequently:true});ctx.drawImage(src,0,0,480,270);
   const y=z==='own'?583:331, top=Math.round((y-70)/4), h=Math.round((y+30)/4)-top;
   const px=ctx.getImageData(100,top,280,h).data;
   if(!refs[z]?.length||refs[z][0].length!==280*h*3)return null;
   // Avoid blank, black or covered scenes even when HUD classification is stale.
   let sum=0;for(let i=0;i<px.length;i+=4)sum+=px[i]+px[i+1]+px[i+2];
   if(sum/(px.length/4*3)<45)return null;
   return Array.from({length:9},(_,i)=>{
     const x=Math.round((960+(i-4)*112.5)/4)-100;
     let best=Infinity;
     for(const r of refs[z]){
       let err=0,n=0;
       for(let yy=0;yy<h;yy++)for(let xx=Math.max(0,x-10);xx<Math.min(280,x+10);xx++){
         const k=yy*280+xx;
         for(let j=0;j<3;j++){err+=Math.abs(px[k*4+j]-r[k*3+j]);n++;}
       }
       best=Math.min(best,err/n);
     }
     return best;
   });
 }
 function detect(src,z,overlay=false){
   if(mode==='off'||src.width!==1920||src.height!==1080)return null;
   const v=features(src,z);if(!v)return null;
   const c=candidates(v,overlay,mode==='strict');
   return c.length===1?{count:c[0],xs:Array.from({length:c[0]},(_,i)=>960+Math.round((i-(c[0]-1)/2)*225)),features:v}:null;
 }
 return {setMode,mode:()=>mode,candidates,features,detect};
})();
