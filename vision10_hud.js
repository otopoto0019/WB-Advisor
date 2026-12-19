// Full HD numeric evidence. No output is a confirmed state.
const WBHud10=(()=>{
 let refs=[],enabled=true;
 function digit(img){
   const w=img.width,h=img.height,d=img.getContext('2d').getImageData(0,0,w,h).data;
   let l=w,r=-1,t=h,b=-1;
   const ink=(x,y)=>Math.min(...d.subarray(4*(y*w+x),4*(y*w+x)+3));
   for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(ink(x,y)>175){
     l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=Math.max(b,y);
   }
   if(b-t<h*.52||r-l<7||r-l>23||b-t>34)return null;
   return Array.from({length:288},(_,i)=>{
     const v=ink(l+Math.round(i%16*(r-l)/15),t+Math.round(Math.floor(i/16)*(b-t)/17));
     return Math.max(0,Math.min(255,2*v-150));
   });
 }
 function feature(img,key){
   if(key==='digit')return digit(img);
   if(key==='evidence'){
     const w=img.width,h=img.height,d=img.getContext('2d').getImageData(0,0,w,h).data;
     if(w<48||h<70)return null;
     // Restrict to the light numeral inside the blue disk.
     const out=[];let blue=0,white=0;
     for(let j=0;j<18;j++)for(let i=0;i<16;i++){
       const x=Math.round((10+i*2)*w/64),y=Math.round((30+j*2)*h/88);
       let sum=0;
       for(const off of [0,1,w,w+1]){
         const k=4*(w*y+x+off),r=d[k],g=d[k+1],b=d[k+2];
         if(b-r>25&&b-g>8)blue++;
         if(Math.min(r,g,b)>187)white++;
         sum+=Math.min(r,g,b);
       }
       out.push(Math.round(sum/4));
     }
     return blue>260&&white>45&&white<680?out:null;
   }
   if(key==='count'){
     // Sample the mint/white ink rather than the illustration behind the badge.
     const w=img.width,h=img.height,d=img.getContext('2d').getImageData(0,0,w,h).data;
     const hist=new Float32Array(288),size=new Uint16Array(288);
     let mint=0;
     for(let y=0;y<h;y++)for(let x=0;x<w;x++){
       const i=4*(y*w+x),j=Math.floor(x*16/w)+16*Math.floor(y*18/h);
       const r=d[i],g=d[i+1],b=d[i+2],green=g>165&&g-r>16&&b>r+5&&b>140&&b<=g+10;
       size[j]++;
       if(green)mint++;
       if(green||Math.min(r,g,b)>220)hist[j]++;
     }
     if(mint<w*h*.045)return null;
     return Array.from(hist,(s,i)=>Math.round(255*s/Math.max(size[i],1)));
   }
   const points=key.endsWith('ep'),a=CaptureVision.average(img,points?12:16,points?4:18);
   if(points)return Array.from(a);
   const g=[];for(let i=0;i<a.length;i+=3)g.push(Math.round(.30*a[i]+.60*a[i+1]+.10*a[i+2]));
   return g;
 }
 function install(rows){
   if(rows.some(([k,v,f,m])=>![0,1].includes(m)||!Number.isInteger(v)||f.length!==(k.endsWith('ep')?144:288)))throw Error('invalid numeric reference');
   refs=rows;
 }
 // Only rescue a close match translated vertically. Compare every label
 // on the same interior pixels, including out-of-range rivals.
 function shifted15(q,key,min,max){
   if(!['n0hp','n1hp','n0hand_size'].includes(key))return null;
   const errors=new Map();
   for(const [family,n,x] of refs){
     if(family!==key)continue;
     for(const dy of [-1,0,1])for(const dx of [-1,0,1]){
       let sum=0;
       for(let y=1;y<17;y++)for(let i=1;i<15;i++){
         const j=y*16+i;
         sum+=(x[j]-q[j+16*dy+dx])**2;
       }
       errors.set(n,Math.min(errors.get(n)??Infinity,Math.sqrt(sum/224)));
     }
   }
   const [a,b]=[...errors].sort((a,b)=>a[1]-b[1]);
   if(!b||a[0]<min||a[0]>max||a[1]>9||b[1]-a[1]<10)return null;
   return a[0];
 }
 function match(img,key,min,max){
   if(!enabled||!['n0ep','n0sep','n1ep','n1sep','n0hp','n1hp','count','evidence','n0hand_size'].includes(key))return null;
   if(key==='n0hand_size'){
     const x=digit(img),scores=new Map();
     if(x)for(const [k,v,y] of refs)if(k==='digit'&&v>=min&&v<=max){
       const error=x.reduce((s,a,i)=>s+Math.abs(a-y[i]),0)/x.length;
       scores.set(v,Math.min(scores.get(v)??Infinity,error));
     }
     const [a,b]=[...scores].sort((a,b)=>a[1]-b[1]);
     if(a&&b&&a[1]<37&&b[1]-a[1]>14)return a[0];
   }
   const q=feature(img,key),best=new Map(),points=key.endsWith('ep');
   if(!q)return null;
   for(const [k,v,x] of refs){
     if(k!==key||v<min||v>max)continue;
     let score=Infinity;
     for(const dx of points?[0]:[-1,0,1]){
       let sum=0,n=0;
       for(let i=0;i<q.length;i++){
         if(!points&&(i%16===0||i%16===15))continue;
         sum+=(q[i+dx]-x[i])**2;n++;
       }
       score=Math.min(score,Math.sqrt(sum/n));
     }
     best.set(v,Math.min(score,best.get(v)??Infinity));
   }
   // Red HP plates have an outlined glyph. Use the central area only when
   // several development frames agree, so corners and cursor tips have less weight.
   if(key.endsWith('hp')){
     const errors=new Map();
     for(const [k,v,x] of refs)if(k===key&&v>=min&&v<=max){
       const delta=[];
       for(let y=2;y<16;y++)for(let i=1;i<15;i++)delta.push(Math.abs(x[16*y+i]-q[16*y+i]));
       delta.sort((a,b)=>a-b);
       const score=delta.slice(0,186).reduce((s,e)=>s+e,0)/186;
       if(!errors.has(v))errors.set(v,[]);
       errors.get(v).push(score);
     }
     const sorted=[...errors].map(([v,a])=>[v,...a.sort((a,b)=>a-b)]).sort((a,b)=>a[1]-b[1]);
     if(sorted.length>=2&&sorted[0][2]<13&&sorted[1][1]-sorted[0][2]>9)return sorted[0][0];
   }
   const [a,b]=[...best].sort((x,y)=>x[1]-y[1]);
   if(!a||!b||a[1]>(points?15:key==='count'?60:key==='evidence'?37:14)||b[1]-a[1]<(points?14:key==='count'?26:key==='evidence'?11:7))return shifted15(q,key,min,max);
   return a[0];
 }
 function merge(old,img,key,min,max,detail){
   if(!enabled||detail.conflict||old!=null)return old;
   const v=match(img,key,min,max);
   if(v==null)return old;
   detail.methods={...detail.methods,reviewed:v};return v;
 }
 function crop(src,[x,y,w,h]){
   const c=document.createElement('canvas'),l=Math.round(src.width*x),t=Math.round(src.height*y);
   c.width=Math.max(1,Math.round(src.width*(x+w))-l);c.height=Math.max(1,Math.round(src.height*(y+h))-t);
   c.getContext('2d').drawImage(src,l,t,c.width,c.height,0,0,c.width,c.height);return c;
 }
 // FHD-only fallback. Preserve all conflicts and never override another reader.
 const reviewed=[["n0hp",20,"wlhXWl5gYF9dWlhZXV9gX15aVl+5WFpeYmRlY2FdWVxgZGVkYV5ZWK9YXWJqh5B0ZWBfYGRzlY1rYl1Zq1tgc8Xl5tuKZGRkfdKZrcZvX1umXWa7yrXX59VwaWrEzGZx3K5iW6BfhrFsY37d5pFrg+O2YWPJ3W9dmGGibF9dYcDmp2yq56JgYbzmj16UX3RfWlpguOalbsPmm19gtOasXo5cX11YW2HG5o5v0+aXX2Cu5r9fg1daWFhdcd7YcW7b5pReX6zmzWF5UlRUWV+d5aBpbtzmlF5fqubRYW5PUVZcatHIa2Vr2+aVXV6o5s9hXk9TWl+g1nhhZ23W5pZdXqjmyF9VUFdcdNCHX2Bybsvmml1erea1XVhUWmKvlGFeYatuteWiXl+y5Z9ccVhei6JmZGWKvmuU5LJfX77jfVuRXHTTz83Q0+KqaG/UxWFkzshiWa9nvuTk5OTk5JRlZJTagYPahV1XwX66vbu7u77CeGFgY5Cys4pgWWC9p2JgYWBhYWFgXFtcYGJhYFxXk57BeVtbXFxcXVxYVlhbXFxaV2W6rLevXVZWV1dXV1RTVFdXV1ZVnr8="],["n1hp",18,"WFZXV1hYWFhYWFhYWFhXV1dWlrtXVVVXV1hZV1hYWFdXWFdWVlWJwFVVVVVXcZRkVldXY4KTjnRYVIDDVFRWX4CqpHtVVmulp6ehqY1YeMNTX4ilpXuOeVVan4iUp6d0onZuw1J+rJd3bJR0VW2gbaBll318mGjAUnKrrodsl29TfY1un1uJgnKgZL1QVGKEiGyYbVOAiGyfcZB/c59euVBQUXyJbJhsU3OYbH+oqXGHjFW0UFBRe4tsmmxSXqZzbH+ReaZnUa5PUFB5jmyabFJTh6RvbWyFqWBRp09PUHeObJprUVifjn+DbmyMkVKcT1BPd49smWtRdpptoqWXbW+iXZNOT094jGyZa1GYenOeYpmGbZVtjE5OT3qLbJhsVKFsdZVSZpxsj3OIT09PfYlslG9Tn291mFJfnmyWbJJPU2OSg2yJjWGLiHCiXG+YcKJeplB2q59xbXGfp3KnepSfqICVil67XYOspaWlpKSuZ3upmaKioppchsCTXXhxbm9xd3NTUmqPn5p+WVmyprplUFBQUVFRUVFRUVNXVVBRiMChu6VVUVFRUlJSUlJSUVFQUWS6pLE="],["n0shadows",4,"QUBBP0FCQkFBQkA+Pj9AQUJRT0VAPkJAQEFCTWFAPz4/QEBBQUJETz8/QUFBQUKQsD4/QD9AQEFBQUFNQUFBQUBAR9NpQUFBPz9BQUFBQUlAQUFBQUFyu0RCQ0FAQEBAQUFDTUBCQ0BBQrRuQEFBQENBQUFCQkJXQENEQT9ZwEpQP0JBQ0JBQkFCQlJCRUM/QJmNtJhCQkJEQUJBQkNCR0RFQEBQuo37kUJCQ0RCQUFCQ0JCRUM/QIGLhf6MQkJCQ0NDQkJCQ0FFQkBHtFSC/oxCQ0RFRUVDQ0JCQkZEQ32PQ4D+j0pDQ0RFRERDQkJDRkNFzq2ixP/SqkNERERERENEQ0NGQ0eHfHWh/qxmQ0RERUNFRERERERERUNGRoT+jURERENFRkVGRkVDREVDRUZGhf6QRUVGRkdHRkZHRkRFRERGR0+h/qpPRkZGRkZGRkdGRUZERUZHfLO/un5GRkZHRkZGR0ZHR0ZHR0dGRUNFRkdHSEhHR0ZISElISEhHR0VFRkZHRkhJSEhIRkdISUlJSUdGRkdHR0dGSUlISEhHSEhISUlKSEZHRkVIRkZJSUlISEdFR0c="],["n1shadows",7,"QkJERkVDRERFQDU4Ojw7PVRXTWxDQ0RFREJERERCNjg7PDw9SktKa0RERUVDQ0RDQ0M5Nzs8PT0/P1NtRURHem1nZmVoSDw3Ozo+PEA/S29FRU3d8O7t7cpLQTc7PD09QEFLb0NEVfH+/v7+qkZGOTo9PD8/RFBzRUZw4rarqddtR0g+Oj4+Pz5DWnRFRX10S0tRvkxISUE5PUA+P0JUdEdHX0xHRmakSEhJRTo8QD5CQUpxRkdHSUlGlHRJSUlHPD0/P0NBR3BHRkdISU6xUUpKSUg/PEJBQUNFckhHR0dIZ55JS0tJSEQ8QUFBRER1R0dHSEiUdElMSklJSD4/QUJGRHZIR0lISrFSSkxKSUlIQT9BQ0VFdEhIR0hnoUpKTUtKSUpFQEJDRUlyR0hGSJ9zSUxNS0pJSkhAQ0RFSXBGSEdOxFFJTExKSktLS0RBQ0dHcUZHR3axSklMTEpLS0tNS0FBRUlwRkZJuX1JSUtMS0pLTE5MREFCSWxJS13eU0pKS0xKS0xNTU1KQUFHakhKdK1KS0tLS0pLTE1OTk5GQUZuR0hOUUpMTEtLSkxMTU1NTUxCQ3A="],["unitHP",2,"VU9HQzg3Q2tme45Lhnh3hZmrtrpGQkRAQ1Nohoh6eouEdHV7l6q1uUpVW2yCinVRODQ0PF9/i4aLl6ewZ4WEdVc+NTU3ODg2NTZFYHyKkZR6YTg1NjY5VX6SkoBXOTc1NTp8hIBINjc3QIChhXRzgqCAPjc3NWWGiD44OD6Gl4OTlIBsbp5wOTg3WX+IODk7aKaakGNjm4Rsdp5AOjlQeH85OzyIsIxGQEBrnGxvpEU8O0eGdTo9P0xlTENDRIWObIWQQT48PoNqPT9BQkNDREVdqXBwp2BBQD47f2E+QUJERUVGVKCCcKR5RUNBQD13XUBCQ0VGRlCWjnimelBRRUNBPnJgQENFRUZQlZOJpmpOmahjREM/dHNCREVGUpaaoqV+b4qgo2VFQ011bWBDRVidj4eWlJOTiHGpUkVCb3iBdVlTpoZsbGxsbGxsgpZIRGlvoqiTcGifn5+gn5+goKCpckZpZJu2eo+IbG9eWllZWVpcXlpQbXefrbVvbG9wYGpRRUdHR0ZFWWd+qLS5vqOhnJyYgG9fSEVET2Z2lq+0ur3Jubq2sq6snoNtX2Byk6+4usHAyc4="],["unitATK",4,"xry5r5J2eZvQhMikXkZMUEpTYpbFwbSkjXeR0XhTZs6US05hY2d6esS5raOJjs6BU1VUbMuTZnaDeoWSt7KonJDKiVNWVUs+WKqNfZCLhZe9sqaTx45UVVVOO4qCVcCUmKmPpraxk8KUVVdXUz92qERGfsmSr56yqpi+l1ZYWVZGVqxMR1ZWhMaOs7mXuplYWlpaTUWnWT9EUVpXhsGWwrecWFtcXVRAl25Fd2NJXFtZir+fxF9dXmBbRn+EVrG0bE9hYF5YvJaogV9iYExnlEVgtLRlVGRjYXqzo4uyZmJQXJxJUV20tGRTW2NltZDJnZKVUFmoWlNXbrSzfm1UVpCbgIeljKFPdIl+fHyJtLOOeVVetYOSdo2CkIhZW15gWmO0tGlYYo+jkYh4paGjnnB0dG1fZbSzcFxqoKWkpadna25wdHZuVGSTsrGUYlFpb2xorINxdHR2dm9UXllaWlxjVG50cn+vqIyMiYd0d3FvcHFwb2uCioyOooWZmJiOk4J4eHh4eHh4iJp4b3Nwb726uK2KjnNzc3Nzc3OdgJOWmZ2cw8C9tpSXqKqqqqqqqqWHq6aorLA="],["cost",2,"voSAi5KTkYqCe3RwcHBydndzbGV9gYySlJKLgHh1d3ZwamtucXRwZ3yJkpiXkYZ9iKK8v6+RdWlsc3VshJCXnZqPiJ/O5/P079+3e2tzenWLl56dloujzse0s8fq9ey0enV+gJCan5aLmsCog39+gbPt9dmNd4GIk5ycj4qspoiIj46BitP15p98hJCVnp2PipeLipegmYeLzvXknH6JlZagoZaLhIeToqeXhZHY9daQgI+ZlKGno5mUl6Gqoo+Gqu3uu4eHlpyRnKSop6WmqaWYiIrN9diWgo+enI+WnaCipaalm4uEufHYmn6GkJmWjpacn6Cgn5WJfqDe1J19foOHjpONlJugoZ6ViX2N0M6Yfn57eHuEj4uSmZ6gmI2Ai7/DkX+EgoKVgYCQiY+WnJmPg4m2t4d+gYN/lrCJhpeGjJKSjIOKtbWTiIqNkqXKuY+Vp4GHhoF9ibnf3dra3eDk7+qylaOyfYF9dYG05vT09PT09PTz3aKVprR2fXhugrPGxsXFxsjJycm6lpWlqHN4dm5ueX6AgYSKj46Pj46MkpqRhG11cW1tcXV+hIqNjo+OjIqLi3w="],["cost",3,"7siagoOMkZKOjIeBfX1+fHZtcIq4gH+LkJKSjYZ/d3Nxc3d4d3BpZH6CjZOVk4yDenJraWhqbHB0cmpmfo2Tl5eQhnp5iJeakHpoaW91b2iHkZiemo6AjrTR5ufkyoxrbnd1bY+Zn6CXiJrBuaew3PXzy4Nyen95lJ6gl4uYtqB+fHuj6/Xbk3aCioOWn6GViJaWhIeNgoza9NeRfYmQipihpZyPhoaOk5CDmePsuYWEkZeRm6KnpZ2Wk5CMhYa96saRgIyam5WbpKmrp52Pg4OUueC6kX6Djpqdl5ehp6ill4aVxNbW6enPo4OCkJuWkpqgpKKUhJOpmJCm3vXkrYKEkJORmJ2gn5WHfn2DhIO38vXXkXuHkZCXnaCfmpGJiIyKf53n9eiifISQj5adoKGgnpuamo1/lOD16aR+hpOMk5mdnZ2eoKKfjoGY4vXdloCOm4iPlJCMi46Sm5yMg6fs8cePjZ6shYiDf3+GhYWNlYmGwPLeqJCer7KAf3d5l7etjoaNhZ3b5LaSmaq2snp4b4DF6+e5hIGVyNmykJKjsrSoc3NreLrr8uWuqcrAn4iOm6qvpZQ="],["cost",7,"7PLpwJaDho6Sko6JhYGBgH53dZDp5LKBgouMi4uKh4R+enl4eXZuaNKphIaMh398f357d3VycG1pZmNil4CIkI6Bdnp1cnBta2lnZF9bW1t2g4+UkYWHrrCoo6GgoKCfoKFuXHyLlJqYjpnc8fDw8PDw8PDuvnBlhZGan5mMp+Xy8O/t7ezt8eSacnOKlJ2ek4i02sy+ubSysLjYwoF5gYyWnpuNkbmqkIiEg4GAmMGdf4WPjpmgm4yOnouLjpCPh4azuYiDkZiOmqKgkoiFiJWhoJKEk7+bgIuanYqXo6egl5OXoqqci4m0tYaGlaKgh5OcpKWkoqWqpJOGmcCWgI6dop+HkZieoqOlpqWaiIe2sIGFlJybmoaQl52goKCgmot/m8ORe4mWmpqYhY6VnKCgoJyRgn+6rHuDkZqbm5qEjZSan6GimIl8o8eMgI6bn5+fnYOJkJedop2RgonKpnuKmqOkpKangIeMlJyfl4qDscqJhJSjqauvsrN8goiPlpWOgpvVpoKRoKuvs7i6unR+hIuPioKJxs6EiZussrS2ubq4dHaAhIJ6daTdqH6QprGxsrS2trA="],["cost",1,"xp+JiI+TkpCPi4V7c3Byd3ZuZ21+gIySlJWUk4+JfXNrZmhuc3BpZn2MkpWYmZaQh391b3p9aWp0dWxnh5GXnqGZjoR8dXqTuq5zb3l7c2uOlp+ppZSDfIaZu+LnuHl4goN9dJScpamfjJWxwb/t9e23e4CLjoh+laCmqaCNjJGIhtz17bZ+hZSVkIeYoairppiNiIWC2PXttoCIl5uWj5qiqKurpZ2Xi3/T9e23gYmZn5qUm6Ooq6uqqJ6Nfc/17bmCiZqhnZaYo6mpqamqn458y/XtuYKJm6KglpKco6anp6mfjn3I9e68g4iZoJ6UkZidoKKjpZ2Me8T17r6DhJOamJKQl52gn5+flod2wPXvv4GCkJmXk4+WnKCgoKCXh3bA9fDCg4OTm5qVjJOZn6GiopiHeMD18cWHhpaenpuJkJeeoqShmYp5wPXzzoyImaKoqIWMk5qemZGOh33K9fXYl4uVnamwgoePlZWNhIaLmd/09Oe4mZWUn6t7g4qPjIODnKq30tPU1Mq3rJOVn3N+hYiFfHmCh4qQlJSUlZWTi46RcXd9gYJ8dnZ6gYuOjY2NjYqIh4I="]].map(([k,v,b])=>[k,v,Uint8Array.from(atob(b),c=>c.charCodeAt(0))]);
 function reviewedNumber(img,key,min,max){
   if(!enabled)return null;
   const rows=reviewed.filter(([k])=>k===key);
   if(!rows.length)return null;
   const a=CaptureVision.average(img,20,22);
   const scores=rows.map(([,v,b])=>{
     let sum=0,large=0,used=0;
     for(let i=0;i<440;i++){
       // Exclude animated particles near the edges of board badges.
       if(key.startsWith('unit')&&(i%20<2||i%20>=18||i<60||i>=380))continue;
       used++;
       const diff=Math.round((a[i*3]+2*a[i*3+1]+a[i*3+2])/4)-b[i];
       sum+=diff*diff;
       if(Math.abs(diff)>30)large++;
     }
     return {v,large,error:Math.sqrt(sum/used)};
   }).sort((a,b)=>a.error-b.error);
   const [first,next]=scores;
   if(first.v<min||first.v>max||first.error>(key==='unitATK'?8:6)||first.large>6||
      (next&&next.error-first.error<10))return null;
   return first.v;
 }
 return {reviewedNumber,crop,install,feature,match,merge,setEnabled:v=>enabled=!!v};
})();
