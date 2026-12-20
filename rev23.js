// Supplemental matching. The same code runs in browser and offline evaluation.
const WBRev23=(()=>{
  function create(data,cnn,refs){
    if(data?.format!=='wb-retrain-23'||!Array.isArray(data.refs)||data.refs.length>2000)
      throw Error('Rev23 見本形式不正');
    const cards=[],numbers=[];
    for(const [k,n,x] of data.refs){
      const card=['hand','board','opening'].includes(k);
      if(!Number.isInteger(n)||n<0||!Array.isArray(x)||x.length!==(card?192:288)||
          !x.every(v=>Number.isInteger(v)&&v>=0&&v<=(card?31:32)))throw Error('Rev23 特徴量不正');
      (card?cards:numbers).push([k,n,x]);
    }
    const model=data.weights?cnn.create(data.weights):null;
    const bank=refs.concat(numbers);
    function number(x,k,min,max){
      return model?.inspect(x,k,min,max,bank)??null;
    }
    function card(x,k){
      if(x.length!==192)return null;
      const best=new Map();
      for(const [family,id,b] of cards){
        if(family!==k)continue;
        let sum=0;
        for(let i=0;i<192;i++)sum+=(x[i]-b[i])**2;
        best.set(id,Math.min(best.get(id)??Infinity,Math.sqrt(sum/192)));
      }
      const [a,b]=[...best].sort((u,v)=>u[1]-v[1]);
      return a&&b&&a[1]<=1.5&&b[1]-a[1]>=.85?a[0]:null;
    }
    return {number,card};
  }
  return {create};
})();
if(typeof module!=='undefined')module.exports=WBRev23;
