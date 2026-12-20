/* Convert fresh screenshot observations to a reviewable search request. No state writes. */
const WBSearch8=(()=>{
 const zone={hand:'hand',own:'players.0.board',opp:'players.1.board'};
 const playerKeys=['hp','pp','maxpp','ep','sep','turn','hand_size','deck_size','shadows','experiments','rally','combo','extra'];
 function draft(s,cards){
  if(!s||s.mode!=='battle'||s.side!=='own'||s.detailCandidate)throw Error('自分の手番の通常対戦画像が必要です');
  const observations=[],targets=[],seen=new Set();
  function add(path,values,ask=false){
   if(seen.has(path))return;seen.add(path);
   if(values.length)observations.push({path,values,confirmed:false});
   if(ask||!values.length)targets.push(path);
  }
  const cardOK=(v,z)=>Number.isInteger(v)&&v>0&&!!cards[v]&&(z==='hand'||['フォロワー','アミュレット'].includes(cards[v][2]));
  for(const f of s.fields||[]){
   const e=s.edits?.[f.id]||{};
   if(f.card&&e.observedId!=null)throw Error('未対応カードが観測されています。シミュレーター照合を保留します');
   if(f.card&&zone[f.z]){
    const v=cardOK(e.value,f.z)&&!e.estimated&&!e.conflict?[e.value]:[];
    // Accepted OCR is still a hypothesis. Keep alternatives when available.
    const others=[...(e.ranking20||e.ranked||[]).map(r=>r.id),e.stage3?.patch?.hit].filter(x=>cardOK(x,f.z));
    const values=[...new Set([...v,...others])].slice(0,5);
    add(`${zone[f.z]}.${f.i}.id`,values,!v.length||values.length>1);
   }else if(!f.card){
    let path;
    if(f.z&&zone[f.z]&&['cost','atk','hp','count'].includes(f.key))path=`${zone[f.z]}.${f.i}.${f.key}`;
    else if([0,1].includes(f.seat)&&playerKeys.includes(f.key))path=`players.${f.seat}.${f.key}`;
    else continue;
    const v=(f.key==='extra'?typeof e.value==='boolean':Number.isInteger(e.value))&&!e.estimated&&!e.conflict?[e.value]:[];
    if(f.key==='turn'&&!v.length)continue; // turn must be explicitly checked, never estimate from PP
    add(path,v,!v.length);
   }
  }
  // Full ordered zone only when every card read is unambiguous. Otherwise keep individual domains.
  for(const z of Object.keys(zone)){
   const n=s.counts?.[z],fs=(s.fields||[]).filter(f=>f.card&&f.z===z).sort((a,b)=>a.i-b.i);
   if(!Number.isInteger(n)||n<0||n>(z==='hand'?9:5)||fs.length!==n||fs.some((f,i)=>f.i!==i))continue;
   const es=fs.map(f=>s.edits?.[f.id]);
   if(es.every((e,i)=>e&&!e.estimated&&!e.conflict&&cardOK(e.value,z)&&observations.find(r=>r.path===`${zone[z]}.${i}.id`)?.values.length===1))add(zone[z],[es.map(e=>e.value)]);
  }
  return {observations:observations.slice(0,80),targets:targets.slice(0,32)};
 }
 return {draft};
})();
if(typeof module!=='undefined')module.exports=WBSearch8;
