// One import session, from still frames or a user-scrolled window.
const ScrollCapture=(()=>{
  'use strict'
  const title={played:'プレイ累計',dead:'破壊累計',last:'相手の直前ターン',stats:'詳細情報'}
  const card=id=>PortalIndex.cards[id]?.[0]||String(id)
  const keyName=f=>(f.type==='last'?'':f.side?'相手の':'自分の')+title[f.type]
  const gap=(a,b)=>Math.sqrt(a.reduce((s,v,i)=>s+(v-b[i])**2,0)/a.length)
  function align(a,b){
    // The scrollbar estimates the shift. Shared entries refine it to the nearest row.
    const expected=(b.pos-a.pos)*(a.bottom-a.top+1)/((a.length+b.length)/2)
    const matches=[]
    for(const x of a.rows)for(const y of b.rows){
      if(x.role!==y.role)continue
      const offset=x.y-y.y
      if(Math.abs(offset-expected)>Math.min(58,24+expected*.08))continue
      if(x.id&&y.id&&x.id!==y.id)continue
      if(!['enemy','own'].includes(x.role)&&gap(x.sig,y.sig)>3.5)continue
      matches.push(offset)
    }
    matches.sort((x,y)=>x-y)
    const shift=matches.length?matches[Math.floor(matches.length/2)]:expected
    return {shift,linked:matches.length>0||expected<35}
  }
  function combine(frames){
    const sorted=[...frames].sort((a,b)=>a.pos-b.pos)
    const first=sorted[0],last=sorted.at(-1),type=first.type
    let shift=0,allLinked=true
    const entries=[],breaks=[]
    for(const [i,f] of sorted.entries()){
      if(i){
        const step=align(sorted[i-1],f)
        if(!step.linked){
          allLinked=false
          breaks.push(shift+sorted[i-1].bottom)
        }
        shift+=step.shift
      }
      for(const r of f.rows){
        const at=r.y+shift
        const same=entries.find(x=>Math.abs(x.at-at)<22&&x.role===r.role)
        if(same){
          if(same.id&&r.id&&same.id!==r.id){same.conflict17=true;same.id=null}
          if(!same.id&&r.id&&!same.conflict17)Object.assign(same,r)
          if(same.n==null&&r.n!=null)same.n=r.n
          continue
        }
        entries.push({...r,at})
      }
    }
    entries.sort((x,y)=>x.at-y.at)
    const result={key:first.key,type,side:first.side,label:keyName(first),pages:sorted.length,
      complete:first.atStart&&last.atEnd&&allLinked,lines:[],fuzzy:[],costs:null,unread:0}
    result.note=[!first.atStart?'上端が未撮影':'',!last.atEnd?'下端が未撮影':'',!allLinked?'途中の重なり不足':''].filter(Boolean).join('・')
    if(type==='last'){
      const start=entries.filter(r=>r.role==='enemy').at(-1)
      const end=entries.find(r=>r.role==='own'&&(!start||r.at>start.at))
      const low=start?.at??-Infinity,high=end?.at??Infinity
      const interrupted=breaks.some(p=>p>=low&&p<=high+60)
      result.complete=!!start&&!!end&&!interrupted&&last.atEnd
      result.note=[!start?'相手ターン開始が未撮影':'',!end?'自分ターン開始が未撮影':'',interrupted?'途中の重なり不足':'',!last.atEnd?'下端が未撮影':''].filter(Boolean).join('・')
      for(const r of entries){
        if(r.at<=low||r.at>=high||r.role!=='play')continue
        if(!r.id)result.unread++
        const read=r.raw&&r.id?BattleLog.parseHistory(r.raw).cards[0]:null;
        const tag=read?.id===r.id&&read.formExplicit&&read.ppExplicit?BattleLog.text17([read]):null;
        result.lines.push(tag||(r.id?card(r.id):'未判定 '+(r.raw||'プレイ')))
        if(r.fuzzy)result.fuzzy.push(card(r.id))
      }
    }else if(type==='stats'){
      const fields=new Map()
      for(const r of entries){
        if(r.tag==='コスト'){
          const costs=sorted.find(f=>f.costs&&f.costs.length===r.n)?.costs
          if(costs)result.costs=costs
        }else if(r.tag&&r.n!=null)fields.set(r.tag,r.n)
        else if(r.tag){result.lines.push(r.tag+' 要確認');result.unread++}
      }
      for(const [tag,n] of fields){
        if(frames.some(f=>f.rows.some(r=>r.tag===tag&&r.n!=null&&r.n!==n))){
          result.lines.push(tag+' 要確認');result.unread++;
        }else result.lines.push(tag+' '+n);
      }
    }else{
      // Counts are cumulative for a card ID. Re-reading an overlapping row is idempotent.
      const byId=new Map(),conflicts=new Set()
      for(const f of frames)for(const row of f.rows)if(row.id){
        const old=byId.get(row.id)
        if(old?.n!=null&&row.n!=null&&old.n!==row.n)conflicts.add(row.id);
        if(!old||row.n!=null)byId.set(row.id,row)
      }
      const seen=new Set()
      for(const r of entries){
        if(!r.id){result.lines.push('未判定 '+(r.raw||'カード'));result.unread++;continue}
        if(seen.has(r.id))continue
        seen.add(r.id)
        const best=conflicts.has(r.id)?null:byId.get(r.id)
        if(!best?.n)result.unread++
        result.lines.push(card(r.id)+' ×'+(best?.n||'?'))
        if(best?.fuzzy)result.fuzzy.push(card(r.id))
      }
    }
    return result
  }
  let frames=[],serial=0,busy=0,queue=Promise.resolve(),sections=[],active=false
  const drafts=new Map(),excluded=new Set()
  let batch=false
  function reset(){
    ++serial;frames=[];busy=0;active=false;batch=false;sections=[]
    drafts.clear();excluded.clear()
  }
  function same(a,b){
    return a.key===b.key&&Math.abs(a.pos-b.pos)<=2&&Math.abs(a.length-b.length)<=3&&
      a.rows.length===b.rows.length&&a.rows.every((r,i)=>r.role===b.rows[i].role&&Math.abs(r.y-b.rows[i].y)<4&&gap(r.sig,b.rows[i].sig)<2.1)
  }
  function render(){
    if(!active)return
    const panel=$('capEditor'),scroll=panel.scrollTop
    const groups=new Map()
    for(const f of frames){
      if(!f.done)continue
      if(!groups.has(f.key))groups.set(f.key,[])
      groups.get(f.key).push(f)
    }
    sections=[...groups.values()].map(combine)
    const msg=$('capMsg')
    msg.className=''
    msg.textContent=batch||busy?'ログを読み取り中　'+(frames.length-busy)+' / '+frames.length+' 画面':
      '同じ一覧は1行以上重ねてスクロールしてください。重複した行を自動でまとめます。'
    $('capTabs').replaceChildren()
    panel.replaceChildren()
    const make=(tag,text,cls,parent=panel)=>{
      const el=document.createElement(tag)
      el.textContent=text
      if(cls)el.className=cls
      parent.append(el);return el
    }
    const tools=make('div','','logTools')
    make('b','読み取り結果　'+frames.length+'画面','',tools)
    const clear=make('button','最初から','',tools)
    clear.id='scrollReset'
    clear.onclick=()=>{
      if(!confirm('今回まとめているログを消去しますか？'))return
      reset();active=true;render()
    }
    if(!sections.length)make('p','画面共有でゆっくりスクロールするか、複数の画像を追加してください。')
    for(const s of sections){
      const part=make('div','','scanResult')
      const head=make('label','','',part)
      const toggle=make('input','','',head)
      toggle.type='checkbox';toggle.checked=!excluded.has(s.key)
      head.append(' '+s.label+'　'+s.pages+'画面')
      toggle.onchange=()=>{toggle.checked?excluded.delete(s.key):excluded.add(s.key);summary()}
      const full=s.complete&&!s.unread
      const status=full?(s.type==='last'?'ターンの区切りを確認':s.type==='stats'?'表示された数値を更新':'上下端を確認'):
        [s.note,s.unread?s.unread+'行を要確認':''].filter(Boolean).join(' ／ ')
      make('div',status,full?'readOK':'readWarn',part)
      if(!s.complete&&['dead','played'].includes(s.type))make('small','見えているカードだけ更新します。','',part)
      if(s.type==='last')make('small','古い順。実消費PPと形態を確認してください。','',part)
      if(s.costs)make('div','プレイした元コスト　'+s.costs.join('・'),'readOK',part)
      if(s.fuzzy.length)make('div','近似候補　'+s.fuzzy.join('、'),'readWarn',part)
      const field=make('textarea','','',part)
      field.value=drafts.get(s.key)??s.lines.join('\n')
      field.setAttribute('aria-label',s.label);field.dataset.result=s.key
      field.rows=Math.min(7,Math.max(1,s.lines.length))
      field.disabled=busy>0||batch
      field.oninput=()=>{drafts.set(s.key,field.value);summary()}
      if(s.type==='last'){
        const edit=make('button','逐行確認・映像と照合','',part);
        edit.disabled=busy>0||batch||!s.complete;
        edit.onclick=()=>BattleLog.open17(field.value,false,raw=>{field.value=raw;field.oninput()});
      }
      if(drafts.has(s.key)){
        const restore=make('button','読取結果に戻す','',part)
        restore.onclick=()=>{drafts.delete(s.key);render()}
      }
      if(!s.lines.length&&!s.costs)make('small','認識できた行がありません。未選択にするか、手入力してください。','readWarn',part)
    }
    panel.scrollTop=scroll
    $('capHint').textContent='一覧は上端から下端まで。時系列ログは相手のターン開始から自分のターン開始までを含めます。'
    $('capNote').textContent='確定するまで追加入力できます。別の対戦は「最初から」で分けてください。'
    $('capInfo').textContent='スクロール読取　'+frames.length+'画面'
    summary()
  }
  function summary(){
    const rows=sections.filter(s=>!excluded.has(s.key))
    $('capSummary').textContent=rows.length+'項目を選択　'+(busy||batch?'読取中':'確認して反映')
    $('capApply').disabled=busy>0||batch||!rows.length
  }
  function add(f){
    active=true
    if(!f||frames.some(other=>same(other,f))){render();return false}
    drafts.delete(f.key)
    ScrollReader.prepare(f)
    const current=serial
    frames.push(f);busy++;render()
    queue=queue.then(async()=>{
      if(current!==serial)return
      try{await ScrollReader.read(f,()=>current===serial)}
      catch(e){f.error=String(e)}
      if(current!==serial)return
      f.done=true;busy--;render()
      if(f.error)$('capMsg').textContent='一部の文字を読み取れませんでした。結果を確認してください。'
    })
    return true
  }
  function apply(){
    if(busy||batch)return false
    let next=structuredClone(d)
    const confirmLines=[],evidence={};let turn17=null
    // Apply detail cost markers after the played list, independently of file order.
    const selected=sections.filter(s=>!excluded.has(s.key))
    selected.sort((a,b)=>Number(a.type==='stats')-Number(b.type==='stats'))
    for(const s of selected){
      const raw=drafts.get(s.key)??s.lines.join('\n')
      const parsed=BattleLog.parse(raw,s.type)
      if(/未判定|要確認|[?？]/.test(raw)||parsed.unknown.length)
        throw Error(s.label+' の未判定行を修正するか、この項目のチェックを外してください。')
      if(parsed.cards.some(c=>c.fuzzy))throw Error('近似候補を正しい名前またはIDに修正してください。');
      if(s.type==='last')turn17=WBHistory.target17(d,window.WBLiveCapture?.inspect().side);
      if(s.type==='last'&&!s.complete)
        throw Error('相手の直前ターンの範囲が未確定です。追加撮影するか、この項目のチェックを外してください。')
      if(s.type==='stats'&&s.costs&&!Object.keys(parsed.stats).length){
        // A detail page may show only the cost markers.
      }else{
        if(s.type==='played'||s.type==='dead'){
          const ids=parsed.cards.map(c=>c.id)
          if(new Set(ids).size!==ids.length)throw Error(s.label+' に同名カードが複数あります。累計を1行にまとめてください。')
        }
        next=BattleLog.update(next,parsed,s.type,s.side,!s.complete)
      }
      if(s.costs){
        const p=next.players[s.side]
        p.played_costs=[...new Set([...(p.played_costs||[]).filter(v=>v<1||v>8),...s.costs])].sort((a,b)=>a-b)
      }
      Object.assign(evidence,WBState.logEvidence(s.type,s.side,parsed,s.complete&&s.type!=='last'));
      WBHistory.attachLog(next,s.type,s.side,parsed,s.complete);
      if(s.costs)evidence['players.'+s.side+'.played_costs']='estimated';
      confirmLines.push((s.type==='last'?'相手第'+turn17+'ターンの全件・順序・形態・実消費PPを確認　':'')+s.label+(!s.complete?'（表示分のみ）':'')+'\n'+raw+(s.costs?'\n元コスト '+s.costs.join('・'):''))
    }
    confirmLines.push(...BattleLog.differences17(d,next));
    if(!confirmLines.length||!confirm(confirmLines.join('\n\n')+'\n\n選択した履歴を反映しますか？'))return false
    next=WBState.capture(d,next,evidence,{sameState:true});
    next._sync.reference=!!d._sync?.reference;
    if(turn17!=null)next=WBHistory.commit17(next,turn17,next.history,WBState,d._sync?.reference);
    undoStack.push({state:structuredClone(d),example,text:'スクロール読取　'+frames.length+'画面'})
    d=next;example=false;latest=null
    return true
  }
  return {reset,add,render,apply,combine,same,hide(){active=false},has:f=>frames.some(old=>same(old,f)),
    batching(b){batch=b;if(active)render()},get size(){return frames.length}}
})()
