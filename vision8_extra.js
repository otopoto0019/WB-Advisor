/* Locally calibrated extra-PP icon. Candidate only; no state writes. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.WBExtra8=api})(globalThis,()=>{
'use strict';
const W=1920,H=1080,N=16*16*3, MAX=8;
function rect(r){if(!Array.isArray(r)||r.length!==4||!r.every(Number.isInteger)||r[0]<0||r[1]<0||r[2]<12||r[3]<12||r[2]>240||r[3]>240||r[0]+r[2]>W||r[1]+r[3]>H)throw Error('追加PP枠：フルHDの x,y,w,h（幅・高さ12〜240px）を指定してください');return r.slice()}
function sample(src,r){r=rect(r);if(src.width!==W||src.height!==H)throw Error('追加PP認識は1920×1080専用');const c=CaptureVision.crop(src,[r[0]/W,r[1]/H,r[2]/W,r[3]/H],64);return Array.from(CaptureVision.average(c,16,16))}
function check(a){if(!Array.isArray(a)||a.length!==N||a.some(v=>!Number.isInteger(v)||v<0||v>255))throw Error('追加PP見本不正');return a.slice()}
const distance=(a,b)=>a.reduce((s,x,i)=>s+Math.abs(x-b[i]),0)/(255*N);
function create(r){return {rect:rect(r),yes:[],no:[]}}
function add(m,label,a){if(typeof label!=='boolean')throw Error('ラベル不正');a=check(a);const rows=label?m.yes:m.no;if(rows.some(b=>distance(a,b)<0.001))return false;if(rows.length>=MAX)throw Error('各状態の見本は最大8枚');rows.push(a);return true}
function predict(m,a,{threshold=.065,margin=.035}={}){
 a=check(a);if(!m||m.yes.length<2||m.no.length<2)return {value:null,reason:'各状態に異なる見本が2枚以上必要'};
 const separation=Math.min(...m.yes.flatMap(x=>m.no.map(y=>distance(x,y))));
 if(separation<2*margin)return {value:null,reason:'使用可・不可の見本が近すぎます',separation};
 const yes=Math.min(...m.yes.map(b=>distance(a,b))),no=Math.min(...m.no.map(b=>distance(a,b))),best=Math.min(yes,no);
 return {value:best<=threshold&&Math.abs(yes-no)>=margin?yes<no:null,yes,no,separation,reason:best>threshold?'見本から遠い':Math.abs(yes-no)<margin?'候補が拮抗':'近傍見本比較（未確定）'};
}
return {create,add,predict,sample,rect,distance};
});
