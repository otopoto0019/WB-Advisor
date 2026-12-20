// Browser CPU inference. CHW activations, OIHW kernels, 3x3 stride 2, padding 1.
const WBRev21=(()=>{
  const families=new Set(['hand_cost','badge_hp','badge_atk','badge_count','n1hand_size','n1shadows',
    'n0hp','n1hp','n0pp','n1pp','n0maxpp','n1maxpp']);
  function family(f){
    if(f.card)return null;
    const k=f.z==='hand'&&f.key==='cost'?'hand_cost':f.z?'badge_'+f.key:f.id;
    return families.has(k)?k:null;
  }
  function conv(x,h,w,weights,bias){
    const channels=x.length/(h*w),oh=Math.ceil(h/2),ow=Math.ceil(w/2);
    const out=new Float32Array(bias.length*oh*ow);
    let index=0;
    for(let c=0;c<bias.length;c++)for(let y=0;y<oh;y++)for(let j=0;j<ow;j++){
      let s=bias[c];
      for(let i=0;i<channels;i++)for(let a=0;a<3;a++){
        const row=2*y+a-1;
        if(row<0||row>=h)continue;
        const offset=(i*h+row)*w+2*j, k=((c*channels+i)*3+a)*3;
        if(j>0)s+=x[offset-1]*weights[k];
        s+=x[offset]*weights[k+1];
        if(2*j+1<w)s+=x[offset+1]*weights[k+2];
      }
      out[index++]=Math.max(0,s);
    }
    return out;
  }
  function create(data){
    const sizes=[72,8,1152,16,7360,23];
    if(data?.format!=='wb-cnn-21'||data.weights?.length!==sizes.length||
       !sizes.every((n,i)=>data.weights[i]?.length===n&&data.weights[i].every(Number.isFinite)))
      throw Error('Rev21 数字モデル形式不正');
    const [w1,b1,w2,b2,w3,b3]=data.weights.map(v=>Float32Array.from(v));
    function predict(gray){
      if(gray.length!==288||!gray.every(v=>Number.isFinite(v)&&v>=0&&v<=32))return null;
      const mean=gray.reduce((s,v)=>s+v,0)/288;
      const std=Math.sqrt(gray.reduce((s,v)=>s+(v-mean)**2,0)/288);
      if(std<1)return null;
      const input=Float32Array.from(gray,v=>(v-mean)/std);
      const x=conv(conv(input,18,16,w1,b1),9,8,w2,b2);
      const logits=b3.slice();
      for(let i=0;i<logits.length;i++){
        let sum=b3[i];
        for(let j=0;j<x.length;j++)sum+=w3[i*x.length+j]*x[j];
        logits[i]=sum;
      }
      const peak=Math.max(...logits),value=logits.indexOf(peak);
      const score=1/logits.reduce((s,v)=>s+Math.exp(v-peak),0);
      return {value,score};
    }
    function inspect(gray,key,min,max,refs){
      if(!families.has(key))return null;
      const pred=predict(gray);
      if(!pred||pred.value===22||pred.value<min||pred.value>max)return null;
      const best=new Map();
      for(const [k,n,b] of refs){
        if(k!==key||b.length!==288)continue;
        let sum=0;
        for(let i=0;i<288;i++)sum+=(gray[i]-b[i])**2;
        best.set(n,Math.min(best.get(n)??Infinity,Math.sqrt(sum/288)));
      }
      const [first,second]=[...best].sort((a,b)=>a[1]-b[1]);
      if(!second||!best.has(pred.value))return null;
      const hit=pred.score>=.985&&first[0]===pred.value&&first[1]<=2.15&&second[1]-first[1]>=.35;
      return {...pred,hit:hit?pred.value:null,distance:first[1],margin:second[1]-first[1]};
    }
    return {predict,inspect};
  }
  function merge(mode,value,conflict,result){
    const hit=result?.hit;
    if(mode!=='assist'||conflict||hit==null)return {value,conflict};
    if(value==null)return {value:hit,conflict:false,filled:true};
    return value===hit?{value,conflict:false}:{value:null,conflict:true};
  }
  return {create,family,merge};
})();
if(typeof module!=='undefined')module.exports=WBRev21;
