/* Own-turn replay UI. The baseline remains separate from the engine projection. */
window.WBHybrid=(()=>{
 let discrepancy=[],pendingDiff=null,matchResult=null;
 function clearEvidence(){pendingDiff=null;discrepancy=[];matchResult=null}
 function observe(snapshot,at){
   if(!active()||busy||held||!['ready','waiting'].includes(result?.status))return;
   const v=WBEvents.read(snapshot);
   const changes=WBEvents.compareProjection(result.state,v);
   if(discrepancy.length&&pendingDiff?.submitted){
    if(same(pendingDiff.v,v))return;
    matchResult=null;discrepancy=discrepancy.slice();render();
   }
   const repeated=changes.filter(x=>pendingDiff&&at>pendingDiff.at&&at-pendingDiff.at<2500&&pendingDiff.changes.some(y=>same(x,y)));
   const prior=pendingDiff;
   pendingDiff=changes.length?{at,changes,v}:null;
   if(repeated.length){
    pendingDiff.submitted=true;discrepancy=repeated;render();
    if(base?._sync&&window.WB11&&WBEvents.fieldPaths){
     const first=WBEvents.fieldPaths(prior.v),second=WBEvents.fieldPaths(v);
     const observed=Object.fromEntries(Object.entries(second).filter(([k,x])=>same(first[k],x)));
     suggest(observed,repeated,epoch);
    }
   }
 }
 async function suggest(observed,heldDiff,revision){
  let reply;
  try{reply=await window.WB11.post({op:'trace',before:base,steps,observed,model:+model})}
  catch(e){reply={error:e.message}}
  if(!valid()||epoch!==revision||held||busy||discrepancy!==heldDiff)return;
  matchResult=reply;render();
 }
 let base=null,steps=[],result=null,epoch=0,busy=false,held=false,closed=null,opts=null,model=null,invalidBase=null,boundary=false,drawJournal=[],handoffResult=null,handoffState=null,archive=[];
 const el=id=>document.getElementById(id);
 const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 const copy=o=>structuredClone(o);
 const active=()=>base!==null;
 const valid=()=>active()&&(boundary||same(base,opts.state()))&&model===opts.model();
 const endAction=()=>steps.at(-1)?.action?.[0]==='end';
 const canJournal=()=>closed?.state?.stop==='ターン終了'&&closed.completed===closed.steps.length;
 function stop(reason,rerender=true){
  if(!active())return;
  invalidBase=copy(base);
  closed={reason,before:copy(base),steps:copy(steps),state:copy(result?.state??base),completed:result?.completed??0};
  drawJournal=[];handoffResult=null;handoffState=null;boundary=false;
  epoch++;base=null;steps=[];result=null;busy=false;held=false;
  render();if(rerender)opts.update();
 }
 function reset(){clearEvidence();epoch++;base=null;steps=[];result=null;busy=false;held=false;closed=null;invalidBase=null;boundary=false;drawJournal=[];handoffResult=null;handoffState=null;archive=[];render()}
 function append(tag,text,parent=el('hybridBody')){
  const n=document.createElement(tag);n.textContent=text;parent.append(n);return n;
 }
 function button(label,fn,parent=el('hybridBody'),disabled=false){
  const b=append('button',label,parent);b.type='button';b.disabled=disabled;b.onclick=fn;return b;
 }
 function name(id){return opts.cards()?.[id]?.[0]||String(id)}
 function candidate(c){
  if(c.zone)return (c.side===0?'自分':'相手')+' '+(c.zone==='leader'?'リーダー':c.zone+' '+(c.slot+1)+' '+name(c.id));
  return Number.isInteger(c.value)&&opts.cards()?.[c.value]?name(c.value):String(c.value);
 }
 async function send(){
  if(!valid()){stop('元の局面・モデルが変更されました');return}
  clearEvidence();const n=++epoch;busy=true;render();
  try{
   const r=await fetch('/vision5',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({before:base,steps,model,capture_audit:!!el('rev12measure')?.checked})});
   const v=await r.json();
   if(n!==epoch)return;
   if(!valid()){stop('元の局面・モデルが変更されました');return}
   if(v.error)throw Error(v.error);
   if(v.verification)window.WBMeasure10?.('hybrid_rank',{formal:false,verification:v.verification,state:v.state});
   result=v;busy=false;if(boundary&&v.status==='ended'){stop('ターン終了：相手ターン中の自分のドローを記録してください');return}render();
  }catch(e){if(n===epoch){busy=false;result={status:'error',reason:String(e),completed:result?.completed??0,state:result?.state??base};render()}}
 }
 function start(){
  if(!opts||busy||active())return;
  const d=opts.state(),live=window.WBLiveCapture?.inspect();
  if((invalidBase&&same(invalidBase,d))||d.mulligan||d.stop||d._sync&&!WBState.inspect(d).ready||live?.kind&&(live.blocked||live.side!=='own')){
   el('hybridStatus').textContent='自分のターン開始局面を確認してから開始してください。';return
  }
  if(!confirm('現在の局面は実際の自分の手番と一致していますか？ 以後は実際に実行した行動だけを反映します。'))return;
  if(closed){archive.push({...copy(closed),drawJournal:copy(drawJournal),handoffResult:copy(handoffResult)});if(archive.length>30)archive.shift()}
  window.WBEventCapture?.bindConfirmed?.(d);
  invalidBase=null;base=copy(d);model=opts.model();steps=[];result=null;held=false;boundary=false;closed=null;drawJournal=[];handoffResult=null;handoffState=null;opts.update();send();
 }
 function showPaths(m,waiting){
  if(!m?.paths)return;
  for(const path of m.paths){
   if(!waiting&&path.length===1&&!path[0].answers.length)continue;
   const label=path.map(s=>{
    const extra=s.answers.map(a=>a.request.kind==='draw'?'ドロー '+name(a.value):'抽選 '+a.value.map(i=>candidate(a.request.candidates[i])).join('、'));
    return [JSON.stringify(s.action),...extra].join(' ');
   }).join(' → ');
   button('映像候補　'+label,()=>{
    if(!valid()||held||busy||matchResult!==m)return;
    if(!confirm('行動順、対象、ドローと抽選結果が全て実際の操作と一致しますか？\n'+label))return;
    if(waiting)steps.pop();
    steps.push(...copy(path));send();
   });
  }
 }
 function act(a){
  if(!valid()||busy||held||result?.status!=='ready')return;
  steps.push({action:copy(a),answers:[]});send();
 }
 function answer(value){
  if(!valid()||busy||held||result?.status!=='waiting')return;
  steps.at(-1).answers.push({request:copy(result.request),value});send();
 }
 function cardPicker(parent,handler,label){
    const input=append('input','',parent);input.placeholder='カード名またはID';
    const list=append('select','',parent);
    const fill=()=>{list.replaceChildren(new Option('カードを選択してください',''));let q=input.value.toLowerCase();for(const [id,c] of Object.entries(opts.cards()||{})){if(!q||id.includes(q)||c[0].toLowerCase().includes(q))list.add(new Option(c[0]+' ('+id+')',id))}};
    input.oninput=fill;fill();
    button(label,()=>{if(list.value)handler(+list.value)},parent);
 }
 async function checkHandoff(){
    if(!canJournal()||busy)return;
    const n=++epoch,source=copy(opts.state()),journal=copy(drawJournal);busy=true;handoffResult=null;handoffState=null;render();
    try{
      const r=await fetch('/vision5',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({operation:'handoff',before:closed.before,steps:closed.steps,draws:journal,observed:source,model:opts.model()})});
      const v=await r.json();if(n!==epoch)return;busy=false;
      if(!same(source,opts.state())||!same(journal,drawJournal)){render();return}
      handoffResult=v;handoffState=source;render();
    }catch(e){if(n===epoch){busy=false;handoffResult={error:String(e)};render()}}
 }
 function journalUI(body){
    if(!canJournal())return;
    append('p','相手ターン・次ターン開始時に自分が引いたカードのみ、引いた順に記録。',body);
    const phase=append('select','',body);phase.add(new Option('相手ターン中','opponent'));phase.add(new Option('次の自分ターン開始時','start'));if(drawJournal.at(-1)?.phase==='start')phase.value='start';
    cardPicker(body,id=>{if(busy||drawJournal.length>=64)return;if(drawJournal.at(-1)?.phase==='start'&&phase.value==='opponent')return;drawJournal.push({id,phase:phase.value});handoffResult=null;handoffState=null;render()},'ドローを記録');
    append('p',drawJournal.map((x,i)=>`${i+1}. ${x.phase==='opponent'?'相手ターン':'開始時'} ${name(x.id)}`).join(' / ')||'記録なし',body);
    if(drawJournal.length)button('最後のドロー記録を取り消す',()=>{if(busy)return;drawJournal.pop();handoffResult=null;handoffState=null;render()},body);
    const auto=window.WB12?.draws(closed.state,opts.state());
    if(!drawJournal.length&&auto)button('増えた1枚を開始ドローとして照合　'+name(auto[0].id),()=>{
     if(!same(auto,window.WB12.draws(closed.state,opts.state())))return;
     drawJournal=auto;checkHandoff();
    },body,busy);
    button('次ターンの取り込み局面と手札を照合',checkHandoff,body,busy);
    if(!handoffResult)return;
    if(handoffResult.error){append('p',handoffResult.error,body);return}
    if(!same(handoffState,opts.state())){append('p','局面変更：再照合してください',body);return}
    append('p',`手札候補: ${handoffResult.hand.map(h=>name(h.id)+'（'+h.cost+'）').join('、')} / 山札 ${handoffResult.deck_size}`,body);
    append('p',handoffResult.warning,body);
    if(handoffResult.mismatches.length)append('p','不一致: '+handoffResult.mismatches.join('、'),body);
    else if(handoffResult.unverified.length)append('p','映像側の要確認項目: '+handoffResult.unverified.join('、'),body);
    else if(handoffResult.status==='candidate')button('手札候補を編集局面へ（要確認）',()=>{
      if(!same(handoffState,opts.state()))return;
      if(!confirm('既存の手札は同じ個体・同じ順番で、他の手札・山札への干渉がなかったことを確認しましたか？ 候補を取り込み、未確認属性は状態確認パネルに残します。'))return;
      const identities=handoffResult.identities;
      const links=identities&&window.WB12?WB12.alignBoard(handoffState,closed.state,identities,(side,i,id,options)=>{
       const promptText=(side?'相手':'自分')+'の現在の場 '+(i+1)+'番 '+name(id)+' は前ターンから残った個体ですか？';
       if(options.length===1)return confirm(promptText+' 前の位置 '+(options[0].slot+1)+'番。再登場・不明はキャンセル。')?options[0].id:null;
       const n=prompt(promptText+' 前の位置を入力してください（'+options.map(x=>x.slot+1).join('、')+'）。再登場・不明は空欄。');
       return options.find(x=>x.slot+1===Number(n))?.id;
      }):[];
      opts.importHand?.(handoffResult.hand,identities,links);handoffResult=null;handoffState=null;render();
    },body);
 }
 function render(){
  if(!opts||!el('hybridBody'))return;
  const body=el('hybridBody');body.replaceChildren();
  el('hybridStart').disabled=active()||!opts.cards();
  el('hybridStop').disabled=!active();
  el('hybridExport').disabled=!active()&&!closed;
  if(!active()){el('hybridStatus').textContent=closed?.reason||'停止中：局面の確認後に開始';journalUI(body);return}
  el('hybridStatus').textContent=held?'映像の手番が不明：確認待ち':busy?'再実行中':result?.status==='waiting'?'実行済み行動の結果を入力':result?.status==='ended'?'自分のターン処理終了：次の映像同期を待つ':result?.status==='ready'?'シミュレーター推定状態（実行確認済みの行動に基づく）':result?.reason||'開始中';
  if(result?.state){
   const s=result.state;
   const ids=result.instances?.at(-1);
   if(ids)append('p','個体ID　手札 '+ids.hand.join('、')+' ／ 自場 '+ids.own.join('、')+' ／ 相手場 '+ids.opp.join('、'));
   append('p',`処理済み ${result.completed}手 / PP ${s.players[0].pp} / HP ${s.players[0].hp} : ${s.players[1].hp} / 手札 ${s.hand.length}`);
   append('small','手札：'+s.hand.map(h=>name(h.id)+'（'+h.cost+'）').join('、'));
  }
  if(busy||held)return;
  if(result?.status==='ready'){
   if(discrepancy.length){
    el('hybridStatus').textContent='映像と状態が連続して不一致のため推奨を保留中';
    for(const x of discrepancy)append('p',x.key+'　計算 '+JSON.stringify(x.expected)+' ／ 映像 '+JSON.stringify(x.observed));
    button('計算状態を目視確認して再開',()=>{if(confirm('計算状態が実際の画面と一致していますか？')){clearEvidence();render()}});
    button('再同期する',()=>stop('不一致のため再同期してください'));
    append('p','実行済みで未記録の行動があれば選択してください。');
    const m=matchResult;
    if(m?.error)append('p','照合保留　'+m.error);
    if(m?.matches){
     append('p','最大3手の映像候補 '+(m.paths||m.matches).length+' 件（推定）'+(m.incomplete?'　未探索・未確定の分岐あり':''));
     if(m.evaluated>1)append('p','比較できた '+m.evaluated+' 件の次の合法手は'+(m.same_legal?'一致':'異なります')+' ／ 方策1位は'+(m.same_top?'一致':'異なります'));
    }
    showPaths(m,false);
    for(const [i,a] of result.actions.entries()){
      const label=result.rows?.find(row=>row[2]===i)?.[0]||JSON.stringify(a);
      const hit=m?.matches?.some(x=>same(x,a));
      button((hit?'【映像候補】':'')+label+' '+JSON.stringify(a)+' を記録',()=>act(a));
    }
    return;
   }
   if(result.lethal?.length)append('p','確定リーサル（確認済み開始状態・エンジンに基づく）：'+result.lethal.length+'手。先頭の推奨手を実行してください。');
   if(result.replay_only){
     append('p','既存モデルの語彙外のカードがあります。手動記録のみ利用できます。');
     for(const a of result.actions)button(JSON.stringify(a)+' を実行済み',()=>act(a));
   }
   for(const [label,p,index] of result.rows??[]){
    button(`${label} (${(100*p).toFixed(1)}%) を実行済み`,()=>act(result.actions[index]));
   }
  }else if(result?.status==='waiting'){
   showPaths(matchResult,true);
   const r=result.request;
   if(r.kind==='draw'){
    append('p','実際に引いたカードを選択してください。未観測のカードは選ばないでください。');
    const input=append('input','');input.placeholder='カード名またはID';
    const list=append('select','');
    const fill=()=>{list.replaceChildren(new Option('カードを選択してください',''));let q=input.value.toLowerCase();for(const [id,c] of Object.entries(opts.cards()||{})){if(!q||id.includes(q)||c[0].toLowerCase().includes(q))list.add(new Option(c[0]+' ('+id+')',id))}};
    input.oninput=fill;fill();
    button('ドロー結果を確定',()=>{if(list.value)answer(+list.value)});
   }else{
    append('p',`ランダム結果を発生順に ${r.count}件選択してください。`);
    const chosen=[];const label=append('p','未選択');
    const group=append('div','');
    r.candidates.forEach((c,i)=>button(candidate(c),()=>{if(chosen.length<r.count&&!chosen.includes(i)){chosen.push(i);label.textContent=chosen.map(j=>candidate(r.candidates[j])).join(' → ')}},group));
    button('選択を消去',()=>{chosen.length=0;label.textContent='未選択'});
    button('結果を確定',()=>{if(chosen.length===r.count)answer(chosen.slice())});
   }
  }else if(result?.status==='ended'&&result.state.stop==='ターン終了'){
   button('相手ターンのドロー記録へ',()=>stop('ターン終了：相手ターン中の自分のドローを記録してください'));
  }else if(result?.status==='blocked'||result?.status==='error'){
   append('p','安全に処理できません：'+result.reason);
   append('small','実行済みなら局面を再取得してください。仮の結果は反映しません。');
  }
  if(steps.length&&!boundary)button('入力訂正・最後の行動からやり直す',()=>{
   if(confirm('最後の記録を取り消します。実ゲームは巻き戻りません。実際の行動・結果を再入力してください。')){steps.pop();send()}
  });
 }
 function sync(o){
  opts=o;
  if(active()&&!valid())stop('局面・モデル変更：再同期してください',false);
  if(invalidBase&&!same(invalidBase,opts.state()))invalidBase=null;
  render();return active()||!!invalidBase
 }
 function monitor(side){
  if(!active())return false;
  if(side==='opp'||boundary){
    if(endAction()&&(busy||result?.status==='waiting')){
      if(!boundary||held){boundary=true;held=false;render()}return false;
    }
    stop(result?.status==='ended'?'ターン終了：相手ターン中の自分のドローを記録してください':'相手ターンに移行：再同期が必要',false);return false
  }
  const next=side!=='own';
  if(next)pendingDiff=null;
  if(next!==held){held=next;render()}
  return true;
 }
 function init(o){
  opts=o;
  el('hybridStart').onclick=start;
  el('hybridStop').onclick=()=>{if(confirm('現在の実対戦状態を再同期しますか？'))stop('停止：実戦局面を再同期してください')};
  el('hybridExport').onclick=()=>opts.download('wb-hybrid-turn.json',{archive,active:active()?{before:base,steps,result,boundary,discrepancy}:null,closed:closed?{...closed,drawJournal,handoffResult}:null});
  render()
 }
 return {init,sync,reset,stop,active,monitor,observe,inspect:()=>({active:active(),discrepancy:copy(discrepancy),held,busy,steps:copy(steps),result:copy(result),boundary,closed:copy(closed),drawJournal:copy(drawJournal),handoffResult:copy(handoffResult),archive:copy(archive)})}
})();
