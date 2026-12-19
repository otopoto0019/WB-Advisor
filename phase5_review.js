/* Exception-only review. No game automation or guessed confirmation. */
(function(root){'use strict';
const $=id=>document.getElementById(id), el=(tag,text)=>{const x=document.createElement(tag);if(text!==undefined)x.textContent=text;return x};
const Z=['hand','players.0.board','players.1.board'];
const bool=new Set('extra evolved acted evidence_acted experiment_storm crest_pp face last_face heal_penalty_used crest_evolved orca_given rush storm bane granted_ward drain fused fused_this_turn hidden last_words lost_ward aura intimidate spell_used barrier attack_locked fresh spent silenced double_attack vanish_at_end used mulligan'.split(' '));
const arrays=new Set('history materials played_costs artifacts faith_cards destroyed dead_amulets crests'.split(' '));
const optional=new Set('materials fusion_turn temporary rush storm bane granted_ward discount fused fused_this_turn drain crest_pp face last_face heal_penalty_used crest_evolved orca_given inquiry_step evo_faith enhance_faith gold_mode played_costs artifacts faith_cards dead_amulets buff_turn double_attack orca_bonus vanish_at_end silenced'.split(' '));
const enums={fusion:[[0,'未融合'],[1,'融合済み'],[2,'今ターン融合済み']],evo:[[0,'未進化'],[1,'進化'],[2,'超進化']],seat:[[0,'先攻'],[1,'後攻']]};
const labels={seat:'先後',mulligan:'マリガン',hand:'手札一覧',board:'盤面一覧',history:'相手直前ターン履歴',id:'カードID',hp:'体力',max_hp:'最大体力',pp:'PP',maxpp:'最大PP',ep:'EP',sep:'SEP',turn:'ターン',cost:'現在コスト',boosts:'スペルブースト',fusion:'融合状態',materials:'融合素材ID',fusion_turn:'融合ターン',atk:'攻撃力',evo:'進化区分',fresh:'今ターン登場',spent:'攻撃済',attacks:'攻撃回数',attack_limit:'攻撃上限',experiments:'実験体累計',crests:'クレスト',rally:'連携',shadows:'墓場',deck_size:'山札枚数',hand_size:'手札枚数',destroyed:'破壊履歴',drain:'ドレイン',storm:'疾走',rush:'突進',granted_ward:'守護付与',lost_ward:'守護喪失'};
let ctx=null,key=null,rows=[],started=0,records=[],report=null,busy=false,nonce=0;
const kOf=p=>p.split('.').at(-1);
function name(d,p){const a=p.split('.');let prefix=a[0]==='hand'?'手札':a[0]==='players'?(a[1]==='0'?'自分':'相手'):'';
 const match=p.match(/^(hand\.\d+|players\.[01]\.board\.\d+)\./);
 if(match){const obj=match[1].split('.').reduce((o,k)=>o?.[k],d);prefix+=' '+(Number(match[1].split('.').at(-1))+1)+' '+(ctx.cards()?.[obj?.id]?.[0]||obj?.id||'');}
 return (prefix?prefix+'：':'')+(labels[kOf(p)]||kOf(p))+' ('+p+')'}
function localSpec(p){let k=kOf(p);return {kind:Z.includes(p)?'zone':k==='id'?'card':bool.has(k)?'boolean':arrays.has(k)?'array':'integer',optional:optional.has(k)||k==='cost'}}
function setText(id,v){$(id).textContent=v}
function status(){return ctx?.state()?._sync}
function same(snapshot,model){return WBState.eq(snapshot,ctx.state())&&model===ctx.model()}
async function call(body){const res=await fetch('/phase5',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});const v=await res.json();if(v.error)throw Error(v.error);return v}
function draw(d,r){
 const host=$('p5fields');host.replaceChildren();rows=[];
 const all=(r.issues||[]).filter(x=>x.status!=='identity_unresolved');
 const issues=[...new Map(all.map(x=>[x.path,x])).values()].sort((a,b)=>(a.priority??1)-(b.priority??1));
 const candidates=r.candidates||[];
 setText('p5status',!d._sync?'手動編集モード（実戦同期の保証なし）':r.ready?'確認済み：追加確認なし':r.mode!=='observed'?'実対戦に戻ってから確認してください':`未確認 ${issues.length}項目 / 個体候補 ${candidates.length}件`);
 $('p5panel').hidden=!d._sync&&!window.WBLiveCapture?.inspect().kind;
 $('p5apply').disabled=r.mode!=='observed'||!issues.length;
 $('p5impact').disabled=r.mode!=='observed'||!issues.length;
 $('p5metrics').textContent=`確認操作 ${records.length}回 / ${records.reduce((n,x)=>n+x.fields.length,0)}項目`;
 const cand=$('p5identities');cand.replaceChildren();
 for(const c of candidates){const row=el('div');row.className='p5row';row.append(el('b',name(d,c.path)),el('small',c.reason||'同名個体の候補'));const sel=el('select');sel.append(new Option('個体を選択',''));for(const v of c.possible||[])sel.append(new Option(v==='new'?'新しい個体':v,v));const b=el('button','個体を確認');b.disabled=true;sel.onchange=()=>b.disabled=!sel.value||r.mode!=='observed';b.onclick=()=>{try{const entry={at:Date.now(),ms:Math.round(performance.now()-started),fields:[c.path],identity:sel.value,revision:d._sync.revision};ctx.resolve(c.path,sel.value);records.push(entry);setText('p5metrics',`確認操作 ${records.length}回 / ${records.reduce((n,x)=>n+x.fields.length,0)}項目`)}catch(e){setText('p5message',e.message)}};row.append(sel,b);cand.append(row)}
 for(const x of issues){
  const p=x.path,sp=x.spec||localSpec(p),v=x.value===undefined?WBState.value(d,p):x.value;
  const row=el('div');row.className='p5row';row.append(el('b',name(d,p)),el('small',`${x.status} / 現在候補: ${JSON.stringify(v)}`));
  const opts=enums[kOf(p)];const check=el('input');check.type='checkbox';check.setAttribute('aria-label',p+' を確認');const inp=el(opts||sp.kind==='boolean'||sp.kind==='zone'||sp.kind==='card'?'select':sp.kind==='array'?'textarea':'input');
  inp.setAttribute('aria-label',p);inp.dataset.path=p;
  if(opts){inp.append(new Option('選択してください',''),...opts.map(([n,t])=>new Option(t,String(n))))}
  else if(sp.kind==='boolean'){inp.append(new Option('選択してください',''),new Option('はい','true'),new Option('いいえ','false'));if(sp.optional)inp.append(new Option('属性なし（確認済み）','null'))}
  else if(sp.kind==='zone'||sp.kind==='card'){inp.append(new Option('選択してください',''),new Option('表示された候補と一致',JSON.stringify(v)));row.append(el('small','カードの変更は左側の局面編集で行います。'))}
  else{inp.value='';inp.placeholder=sp.kind==='array'?'JSON配列（空なら []）':sp.optional?'数値 / 属性なしなら null':'数値';if(sp.kind==='array')inp.rows=2;}
  const use=el('button','候補を使用');use.type='button';use.onclick=()=>{inp.value=JSON.stringify(v);check.checked=true;};inp.oninput=()=>check.checked=inp.value!=='';
  const wrap=el('label');wrap.append(check,document.createTextNode(' 確認して反映'));row.append(inp,use,wrap);host.append(row);rows.push({path:p,check,inp});
 }
}
function render(c){
 ctx=c;const d=c.state();const r=WBState.inspect(d);const next=JSON.stringify([d._sync?.mode,d._sync?.revision,d._sync?.fields,d._sync?.candidates,r.issues,d.seat,d.mulligan,c.model(),window.WBLiveCapture?.inspect().kind,window.WBLiveCapture?.blocked()]);
 if(key===next)return;if(rows.some(x=>x.check.checked||x.inp.value))setText('p5message','局面が変化したため入力候補を更新しました。必要な値を再確認してください。');key=next;report=null;started=performance.now();setText('p5auto','');setText('p5impactResult','');draw(d,r);
 if(d._sync?.mode==='observed'){
  const token=++nonce;const snapshot=WBState.clone(d),model=c.model();
  call({operation:'inspect',state:snapshot}).then(v=>{if(token!==nonce||!same(snapshot,model)||!Array.isArray(v.issues))return;report=v;
    // Never replace drafts already being edited.
    if(!rows.some(x=>x.check.checked||x.inp.value))draw(d,v);
    if(v.auto_domains?.length&&!window.WBLiveCapture?.blocked()){
      setText('p5auto','少数の候補についてNNへの影響を自動検査中…');
      call({operation:'sensitivity',state:snapshot,model,domains:v.auto_domains}).then(r=>{
        if(token!==nonce||!same(snapshot,model)||!Array.isArray(r.variants))return;
        const msg=r.same_input&&r.same_legal?'検査候補の合法手・NN入力は同じです。':r.same_top?'検査候補で最大logitの行動は同じですが、入力は異なります。':'候補によって判断が変化、または検査不能です。';
        setText('p5auto',msg+' 正式推論・リーサルは状態確認後に実行。');
      }).catch(()=>{if(token===nonce)setText('p5auto','自動候補検査は実施できませんでした。')});
    }
  }).catch(()=>{});
 }
}
async function apply(){
 if(busy||!ctx)return;
 const snapshot=WBState.clone(ctx.state()),model=ctx.model(),revision=snapshot._sync?.revision;
 try{
  if(snapshot._sync?.mode!=='observed')throw Error('実対戦状態のみ確認できます');
  const changes=rows.filter(x=>x.check.checked).map(x=>({path:x.path,value:JSON.parse(x.inp.value)}));
  if(!changes.length)throw Error('確認する項目を選択してください');
  busy=true;$('p5apply').disabled=true;
  const v=await call({operation:'apply',state:snapshot,revision,changes});
  if(!same(snapshot,model))throw Error('局面が変化しました。再確認してください');
  if(!v.state||v.state._sync?.revision!==revision+1)throw Error('確認応答不正');
  records.push({at:Date.now(),ms:Math.round(performance.now()-started),fields:changes.map(x=>x.path),changes,revision});
  ctx.commit(v.state,snapshot);setText('p5message','確認を反映しました。状態が確定すれば自動再推論します。');
 }catch(e){setText('p5message',e.message)}finally{busy=false;$('p5apply').disabled=status()?.mode!=='observed'||!rows.length;}
}
async function impact(){
 if(busy||!ctx)return;
 const snapshot=WBState.clone(ctx.state()),model=ctx.model();
 try{const domains=JSON.parse($('p5domains').value);busy=true;const v=await call({operation:'sensitivity',state:snapshot,model,domains});if(!same(snapshot,model))throw Error('局面変更：結果を破棄');
  if(!Array.isArray(v.variants))throw Error('応答不正');
  setText('p5impactResult',`参考検査のみ / ${v.variants.length}組合せ\n合法手・入力同一: ${v.same_input?'はい':'いいえ'}\n最大logitの行動同一: ${v.same_top?'はい':'いいえ'}\n検査外の未確認項目: ${v.other_unknown.length}\n`+JSON.stringify(v.variants,null,2));
 }catch(e){setText('p5impactResult',e.message)}finally{busy=false}
}
function init(){ $('p5capture').onclick=()=>document.getElementById('importPosition').click(); $('p5apply').onclick=apply;$('p5impact').onclick=impact;$('p5export').onclick=()=>ctx.download('wb-phase5-review.json',{version:1,records,trainingEligible:false,purpose:'manual state corrections, not verified image labels'});}
function reset(){records=[];key=null;nonce++;report=null;}
root.WBReview={render,init,reset,records:()=>WBState.clone(records)};
})(globalThis);
