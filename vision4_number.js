
/* Experimental number recognition; only fills unconflicted unknowns. */
const WBNumberSearch=(()=>{
  let mode='off';
  const modes=['off','shadow','template','cost'];
  function setMode(m){if(!modes.includes(m))throw Error('invalid number mode');mode=m}
  function family(f){if(f.z==='hand'&&f.key==='cost')return 'cost';
    if((f.z==='own'||f.z==='opp')&&['atk','hp'].includes(f.key))return 'board_'+f.key;return null}
  function inspect(img,f,refine=true){
    const g=family(f);if(!g)return {hit:null,ranked:[]};
    const a=CaptureVision.average(img,20,24),q=new Float32Array(480);
    for(let i=0;i<480;i++)q[i]=a[3*i]*.45+a[3*i+1]*.2+a[3*i+2]*.35;
    const best=new Map();
    for(const [kind,n,b] of WBNumberRefs){
      if(kind!==g||n<f.min||n>f.max||b.length!==480)continue;
      let d=Infinity;
      for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
        let sum=0;
        for(let y=2;y<22;y++)for(let x=2;x<18;x++)sum+=(q[(y+dy)*20+x+dx]-b[y*20+x])**2;
        d=Math.min(d,Math.sqrt(sum/320)/255)
      }
      best.set(n,Math.min(best.get(n)??Infinity,d))
    }
    const ranked=[...best].sort((a,b)=>a[1]-b[1]);
    const [a1,a2]=ranked;
    let hit=a1&&a2&&a1[1]<=(g==='cost'?.08:.115)&&a2[1]-a1[1]>=(g==='cost'?.07:.045)?a1[0]:null;
    // Card fans are captured at fractional positions. Refine only a near miss.
    // Keep the original winner, distance ceiling and runner-up margin.
    if(refine&&g==='cost'&&hit==null&&a2&&a1[1]<=.12){
      const refined=new Map(best);
      for(const [kind,n,b] of WBNumberRefs){
        if(kind!==g||!best.has(n)||b.length!==480)continue;
        for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++){
          if(dx%2===0&&dy%2===0)continue;
          const i0=Math.floor(dy/2)*20+Math.floor(dx/2);
          const u=Math.abs(dx%2),v=20*Math.abs(dy%2);
          let sum=0;
          for(let y=2;y<22;y++)for(let x=2;x<18;x++){
            const j=y*20+x,k=j+i0;
            sum+=((q[k]+q[k+u]+q[k+v]+q[k+u+v])*.25-b[j])**2;
          }
          refined.set(n,Math.min(refined.get(n),Math.sqrt(sum/320)/255));
        }
      }
      const order=[...refined].sort((a,b)=>a[1]-b[1]);
      if(order[0][0]===a1[0]&&order[0][1]<=.08&&order[1][1]-order[0][1]>=.07){
        hit=a1[0];return {hit,kind:g,ranked:order.slice(0,4),refined:true};
      }
    }
    return {hit,kind:g,ranked:ranked.slice(0,4)}
  }
  function decide(old,conflict,result){
    return (mode==='template'||(mode==='cost'&&result.kind==='cost'))&&old==null&&!conflict&&result.hit!=null?result.hit:old
  }
  return {setMode,getMode:()=>mode,inspect,decide,family};
})();
