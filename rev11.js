window.WB11=(()=>{
 const el=id=>document.getElementById(id),out=el('r11out');
 const model=()=>+el('model').value;
 let last=null,prior=null,version=0;
 async function post(body){
  const res=await fetch('/rev11',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  if(!res.ok)throw Error('通信失敗 '+res.status);
  const r=await res.json();if(r.error)throw Error(r.error);return r;
 }
 function line(parent,tag,label){
  const node=document.createElement(tag);node.textContent=label;parent.append(node);return node;
 }
 function current(x){return model()===x.model&&WBState.eq(x.state,d)}
 function refresh(){
  if(last&&!current(last)){last=null;version++;out.replaceChildren();el('r11save').disabled=true}
  const r=WBState.inspect(d);
  el('r11summary').textContent='Rev13　方策入力の確認　'+(!d._sync?'手入力・未検証':r.ready?'追跡項目を確認済み':'要確認 '+r.issues.length+' 件');
 }
 function show(r){
  out.replaceChildren();
  line(out,'small','診断対象は編集欄です。実行確認シミュレーターの途中経過は含みません。');
  line(out,'p','直前の相手プレイ '+r.history_size+' 件 ／ 記録の欠落 '+r.gaps+' 件。履歴が空でも無行動とは限りません。');
  const labels={unverified:'未確認',reviewed:'確認済み',ordered:'順序付き記録と一致',conflict:'履歴記録と矛盾',not_applicable:'対象外'};
  line(out,'p','相手第'+r.opponent_turn+'ターン　'+labels[r.history_status]);
  if(['unverified','conflict'].includes(r.history_status))line(out,'button','相手履歴を確認').onclick=()=>{
   const field=el('p4history');for(let n=field;n;n=n.parentElement)if(n.tagName==='DETAILS')n.open=true;
   field.scrollIntoView();field.focus();
  };
  const f=r.fingerprint;
  if(f){
   const w=f.widths;
   line(out,'p',(r.ready?'確認済み状態':'参考値')+'　状態 '+w.state+' ＋ 履歴 '+w.history+' ＋ 行動 '+w.move+' → API '+w.api+' → 第1層 '+w.linear+' ／ 合法手 '+f.legal.length+' 件');
   if(prior?.model===model()){
    const diff=['legal','state','history','moves','api','linear'].filter(k=>!WBState.eq(f[k],prior.f[k]));
    line(out,'p',diff.length?'前回から変化　'+diff.join('、'):'前回と合法手・入力が一致');
   }
   prior={model:model(),f};
  }else line(out,'p','入力の計算を保留　'+r.unavailable);
  for(const [name,rows] of Object.entries(r.groups)){
   const pending=rows.filter(x=>x.status!=='confirmed');
   const box=line(out,'details','');box.open=!!pending.length&&!!d._sync;
   line(box,'summary',name+'　確認済み '+(rows.length-pending.length)+' / '+rows.length);
   for(const x of [...pending,...rows.filter(x=>x.status==='confirmed')]){
    const p=line(box,'div',x.path+'　'+JSON.stringify(x.value)+'　'+x.status+' ('+x.source+') ');
    p.style.overflowWrap='anywhere';
    if(r.issues.some(i=>i.path===x.path))line(p,'button','確認へ').onclick=()=>{
     const sel=el('syncField');sel.value=x.path;
     if(sel.value){sel.onchange();el('syncPanel').open=true;sel.scrollIntoView();el('syncValue').focus()}
    };
   }
  }
 }
 el('r11audit').onclick=async()=>{
  const x=last={model:model(),state:structuredClone(d)},id=++version;
  out.textContent='入力を照合中';el('r11save').disabled=true;
  try{
   const r=await post({...x,op:'audit'});
   if(id!==version||!current(x))return;
   x.report=r;show(r);el('r11save').disabled=false;
  }catch(e){if(id===version)out.textContent=e.message}
 };
 el('r11save').onclick=()=>{if(last?.report&&current(last))downloadAudit('wb-rev11-audit.json',{model:el('model').selectedOptions[0].textContent,...last.report})};
 function apply(r,before,source){
  const next=WBState.begin(r);WBState.review(next,WBState.fields(next),source);
  window.WBLiveCapture?.manual();accBase=null;accSteps=null;accClear();resetTurn();
  undoStack.push({state:before,example,text:'初期化'});d=next;example=false;render();el('r11audit').click();
 }
 el('r11recover').onclick=async()=>{
  try{
   const camera=window.WBEventCapture,session=camera.session(),observed=camera.recentOpening();
   if(!observed||WBHybrid.active())throw Error('実行確認を停止し、先攻1手後の画面を連続取得で2回続けて読み取ってください。');
   const before=structuredClone(d),deck=d.deck||'w_zikkentai.json';
   const r=await post({op:'recover',deck,observed});
   if(!WBState.eq(before,d)||WBHybrid.active()||camera.session()!==session||!WBState.eq(observed,camera.recentOpening()))throw Error('観測が変化しました。再確認してください。');
   const name=i=>meta.cards[i][0];
   if(!confirm([deck+' 先攻1ターン目 PP 0/1','実行したのは '+name(observed['players.0.board'][0])+' のプレイだけですか？','現在の手札 '+observed.hand.map(name).join('、'),'初期5枚の元の並びは不明です。現在の局面が一致する場合だけ連続取得と記録をリセットして確定します。'].join('\n')))return;
   apply(r,before,'reviewed_first_play');
  }catch(e){out.textContent=e.message}
 };
 el('r11start').onclick=async()=>{
  try{
   const second=d.seat===1&&d.history.length>0;
   if(example||WBHybrid.active()||d.hand.length!==5||(!second&&d.history.length)||d.players.some((p,i)=>p.turn>1||((!i||!second)&&(p.board.length||p.combo>0||p.played_cards?.length))))throw Error('自分の初回ドロー直後・未行動で使用してください。');
   const before=structuredClone(d),ids=d.hand.map(h=>h.id),deck=d.deck||'w_zikkentai.json';
   if(d.seat&&!second&&!confirm('相手の先攻1ターン目は何もせず終了しましたか？ 不明ならキャンセルしてください。'))return;
   const r=await post({op:second?'second':'opening',deck,seat:d.seat,hand:ids.slice(0,4),draw:ids[4],pass_confirmed:!second,history:d.history});
   if(second){
    const board=r.players[1].board;
    if(d.players[1].board.length&&!WBState.eq(d.players[1].board.map(x=>x.id),board.map(x=>x.id)))throw Error('相手の場と再生結果が一致しません。');
    const summary=r.history.map(h=>meta.cards[h.id][0]+' '+h.form+' '+h.pp+'PP').join(' → ');
    if(!confirm(['相手の行動はこれで全てですか？',summary,'相手の場 '+(board.map(h=>meta.cards[h.id][0]).join('、')||'空'),'相手の手札 '+r.players[1].hand_size+'枚、残りPP '+r.players[1].pp,'非公開の手札・山札に依存する効果や追加操作があればキャンセルしてください。'].join('\n')))return;
   }
   if(!WBState.eq(before,d)||WBHybrid.active())throw Error('局面が更新されました。再確認してください。');
   if(r.hand.some((h,i)=>d.hand[i].cost!=null&&d.hand[i].cost!==h.cost))throw Error('手札コストが初期値と異なります');
   const names=ids.map(i=>meta.cards[i][0]);
   if(!confirm([deck,d.seat?'後攻':'先攻','交換後 '+names.slice(0,4).join('、'),'初回ドロー '+names[4],'初回ドロー直後で未行動ですか？ 連続取得と以前の記録をリセットし、初期値を確認済みにします。'].join('\n')))return;
   if(second)WBHistory.replaceTurn(r,1,1,r.history);
   apply(r,before,second?'reviewed_opponent_opening':'reviewed_opening');
  }catch(e){out.textContent=e.message}
 };
 return {post,refresh};
})();
