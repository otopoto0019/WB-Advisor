/* Opponent PP glyph matching. Never interprets PP delta as cost. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.WBPP=api})(globalThis,()=>{
'use strict';
const W=57,H=46;
function mask(px){const a=new Float32Array(W*H);for(let i=0;i<a.length;i++){const r=px[4*i],g=px[4*i+1],b=px[4*i+2],lo=Math.min(r,g,b),hi=Math.max(r,g,b);a[i]=hi-lo<95?Math.max(0,Math.min(1,(lo-125)/90)):0}return a}
function rank(a,refs){
 if(a.length!==W*H||a.some(x=>!Number.isFinite(x)))return {hit:null,ranked:[]};
 const mean=a.reduce((s,v)=>s+v,0)/a.length;if(mean<.025||mean>.30)return {hit:null,ranked:[]};
 const best=new Map();
 for(const [n,b] of refs){if(!Number.isInteger(n)||n<0||n>11||b.length!==a.length)continue;
 let d=Infinity;
 for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++){
 let sum=0;for(let y=2;y<H-2;y++)for(let x=2;x<W-2;x++){const e=a[y*W+x]-b[(y+dy)*W+x+dx];sum+=e*e}d=Math.min(d,Math.sqrt(sum/((H-4)*(W-4))))
 }best.set(n,Math.min(best.get(n)??Infinity,d))}
 const ranked=[...best].sort((a,b)=>a[1]-b[1]);
 const hit=ranked.length>=2&&ranked[0][1]<=.09&&ranked[1][1]-ranked[0][1]>=.10?ranked[0][0]:null;
 return {hit,ranked:ranked.slice(0,3)}
}
let cached=null,c=null;
function read(src){
 const w=src.videoWidth||src.width,h=src.videoHeight||src.height;if(!w||!h||Math.abs(w/h-16/9)>.012)return null;
 // Full-size simple-stage HUD projection, exact fixed reference coordinates.
 c??=document.createElement('canvas');c.width=190;c.height=80;const g=c.getContext('2d',{willReadFrequently:true});g.drawImage(src,1650*w/1920,260*h/1080,190*w/1920,80*h/1080,0,0,190,80);
 const p=g.getImageData(0,0,190,80).data;
 // Verify the green PP label and dark teal HUD; a card overlay must not be read.
 let green=0,teal=0;
 for(let y=25;y<68;y++)for(let x=15;x<74;x++){const i=(y*190+x)*4,r=p[i],gg=p[i+1],b=p[i+2];if(gg>105&&gg-r>12&&r-b>10&&gg-b>35)green++}
 for(let y=8;y<22;y++)for(let x=60;x<130;x++){const i=(y*190+x)*4,r=p[i],gg=p[i+1],b=p[i+2];if(gg>35&&gg-r>12&&gg>=b-5&&gg<165)teal++}
 if(green<90||teal<250)return null;
 const a=mask(g.getImageData(75,25,W,H).data);
 cached??=WBPPRefs.map(([n,source,b])=>[n,Float32Array.from(atob(b),x=>x.charCodeAt(0)/255)]);
 return rank(a,cached).hit
}
return {mask,rank,read};
});
