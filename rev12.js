/* Observations and candidates only. No inference or automatic confirmation. */
(function(root,factory){
 const api=factory();
 if(typeof module==='object'&&module.exports)module.exports=api;else root.WB12=api;
})(globalThis,()=>{
 function draft(t,log,meta){
  const warnings=[];
  if(!t.startsObserved||!t.endsObserved||t.gaps.length)warnings.push('ターンの開始・終了または途中の映像に欠落');
  const rows=t.events.map((e,i)=>{
   const choices=log.formCandidates(e.id,meta,e);
   const matching=choices.filter(c=>c.netMatchesNominal);
   const form=choices.length===1?choices[0].form:matching.length===1?matching[0].form:null;
   const delta=choices[0]?.netPP;
   const pp=Number.isInteger(delta)&&delta>=0&&delta<=11?delta:null;
   if(!e.id||e.interrupted||!form||pp===null||!matching.length)warnings.push((i+1)+'件目を要確認');
   return {id:e.id,form,pp};
  });
  return {rows,warnings};
 }
 function draws(end,d){
  if(!end||!d?._sync||d.seat!==end.seat||d.mulligan||d.players.some((p,i)=>p.turn!==end.players[i].turn+1))return null;
  const diff=end.players[0].deck_size-d.players[0].deck_size;
  if(diff!==1||d.hand.length!==end.hand.length+1||end.hand.some((h,i)=>h.id!==d.hand[i].id))return null;
  return [{phase:'start',id:d.hand.at(-1).id}];
 }
 function alignBoard(d,end,prior,choose){
  const links=[];
  for(const [side,zone] of [[0,'own'],[1,'opp']]){
   const old=end.players[side].board,now=d.players[side].board;
   if(!prior[zone]||old.length!==prior[zone].length)continue;
   for(let i=0;i<now.length;i++){
    const h=now[i];
    const options=old.flatMap((o,j)=>o.id===h.id&&('count' in h)===('count' in o)&&!links.some(x=>x.id===prior[zone][j])?[{slot:j,id:prior[zone][j]}]:[]);
    if(!options.length)continue;
    const id=choose(side,i,h.id,options);
    if(options.some(x=>x.id===id))links.push({side,i,id});
   }
  }
  return links;
 }
 function transfer(d,prior,links=[]){
  const sync=d._sync;
  const occupied=new Set(d.players.flatMap((p,side)=>p.board.flatMap((x,i)=>links.some(l=>l.side===side&&l.i===i)?[]:[x._instance])));
  for(const {id} of links){if(occupied.has(id))return false;occupied.add(id)}
  const ids=prior.hand;
  if(!Array.isArray(ids)||ids.length>d.hand.length||new Set(ids).size!==ids.length||ids.some(id=>!/^c[1-9]\d*$/.test(id)||occupied.has(id)))return false;
  sync.nextId=Math.max(sync.nextId,...ids.map(x=>Number(x.slice(1))+1),prior.nextId||1);
  for(let i=0;i<d.hand.length;i++)d.hand[i]._instance=ids[i]||'c'+sync.nextId++;
  for(const {side,i,id} of links)d.players[side].board[i]._instance=id;
  sync.candidates=sync.candidates.filter(c=>!c.path.startsWith('hand.')&&!links.some(l=>c.path==='players.'+l.side+'.board.'+l.i));
  return true;
 }
 return {draft,draws,transfer,alignBoard};
});
