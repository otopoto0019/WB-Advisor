// Read only the visible portion of one player's log. No screenshot leaves the browser.
const BattleLog=(()=>{
  'use strict'
  const types={stats:'詳細情報',played:'プレイしたカード（累計）',dead:'破壊されたカード（累計）',
    last:'相手の直前ターンのプレイ',entered:'場に出たフォロワー（全件）'}
  const labels={experiments:'実験体累計',rally:'連携',combo:'コンボ',faith:'信仰'}
  const vocabulary=[...PortalMatch.aliases].filter(([n,id])=>n.length>=2&&id).sort((a,b)=>b[0].length-a[0].length)
  const clean=PortalMatch.normalize
  let worker,seq=0,category='stats',side=0,region,saveBox,report,reverse=false,partial=false,busy=false
  function stop(){seq++;busy=false}
  // For noisy Japanese OCR accept one changed character only in a unique long name.
  function approximate(line){
    const name=clean(line.replace(/[×xX*]\d+$|\d+(?:枚|回|体)$/,''))
    if(name.length<5)return []
    const hits=vocabulary.filter(([key])=>{
      if(key.length!==name.length)return false
      let diff=0
      for(let i=0;i<key.length;i++)if(name[i]!==key[i]&&++diff>1)return false
      return true
    })
    return new Set(hits.map(e=>e[1])).size===1?hits:[]
  }
  function historyOptions(){return {aliases:PortalMatch.aliases,cards:PortalIndex.cards,normalize:clean,meta:WBLogMeta}}
  function parseHistory(text,rev=false){return WBLog6.parse(text,{...historyOptions(),reverse:rev})}
  function historyConsensus(a,b){return WBLog6.consensus(parseHistory(a),parseHistory(b),historyOptions())}
  function parse(text,type,rev=false){
    if(type==='last')return parseHistory(text,rev);
    const raw=text.normalize('NFKC').split(/\r?\n/).map(x=>x.replace(/\s/g,'')).filter(Boolean)
    const result={stats:{},cards:[],unknown:[]}
    for(let j=0;j<raw.length;j++){
      const line=raw[j]
      if(type==='stats'){
        const tag=/実験体/.test(line)?'experiments':/連携/.test(line)?'rally':/コンボ/.test(line)?'combo':/信仰/.test(line)?'faith':null
        let value=line.match(/(\d{1,3})(?:枚|回|体|点)?$/)
        if(tag&&!value&&/^\d{1,3}(枚|回|体|点)?$/.test(raw[j+1]||''))value=raw[++j].match(/(\d+)/)
        if(tag&&value&&+value[1]<=99&&!(tag in result.stats))result.stats[tag]=+value[1]
        else result.unknown.push(line)
        continue
      }
      const norm=clean(line)
      const explicit=line.match(/(?:^|#)(\d{8})(?!\d)/)?.[1]
      const exact=explicit?+explicit:PortalMatch.resolve(line.replace(/[×xX*]\d+$|\d+(?:枚|回|体)$/,''))
      if(!exact&&/^(?:未判定|合計|全体)/.test(line)){result.unknown.push(line);continue}
      let candidates=exact?[['',exact]]:vocabulary.filter(([key])=>norm.includes(key))
      let fuzzy=false
      if(!candidates.length){candidates=approximate(line);fuzzy=true}
      const [token,id]=candidates[0]||[]
      if(!id||!PortalIndex.cards[id]||candidates.some(([k,i])=>i!==id&&!token.includes(k))){
        result.unknown.push(line);continue
      }
      const [name,cost,kind,supported]=PortalIndex.cards[id]
      if(type==='dead'&&kind===4||type==='entered'&&kind!==1){result.unknown.push(line);continue}
      const pp=line.match(/(?:PP[:=]?([0-9]{1,2})|([0-9]{1,2})PP)/i)
      const countToken=line.match(/[×xX*](\d{1,3})|(?:^|\D)(\d{1,3})(?:枚|回|体)$/)
      let count=countToken?Number(countToken[1]||countToken[2]):1
      if(!countToken&&/^(?:[×xX*])?\d{1,2}(?:枚|回|体)?$/.test(raw[j+1]||''))count=Number(raw[++j].match(/\d+/)[0])
      if(count<1||count>99){result.unknown.push(line);continue}
      const form=/アクセラレート/.test(line)?'accelerate':/結晶/.test(line)?'crystallize':/エンハンス/.test(line)?'enhance':'normal'
      result.cards.push({id,name,fuzzy,count,kind,supported,pp:pp?Number(pp[1]||pp[2]):cost,form,ppExplicit:!!pp,formExplicit:/通常|アクセラレート|結晶|エンハンス/.test(line)})
    }
    if(rev)result.cards.reverse()
    return result
  }
  const names17={normal:'通常',accelerate:'アクセラレート',crystallize:'結晶',enhance:'エンハンス'};
  function prepare17(text,rev,video){
    const parsed=parseHistory(text,rev);
    if(parsed.unknown.length)throw Error('未判定行を修正してください：'+parsed.unknown.join(' ／ '));
    const link=WBLog6.reconcile(video,parsed,WBLogMeta);
    const rows=parsed.cards.map((c,i)=>{
      const pair=link.matched.find(x=>x.log===i);
      const candidates=WBLog6.formCandidates(c.id,WBLogMeta,null);
      const forms=[...new Set(candidates.map(a=>a.form))];
      const form=c.form??(forms.length===1?forms[0]:null);
      const net=pair?.netPP;
      const hint=pair&&!pair.checks.includes('capture_gap')&&Number.isInteger(net)&&net>=0&&net<=11?net:null;
      return {id:c.id,name:c.name,forms,form,pp:c.pp,hint,candidates};
    });
    return {rows,link};
  }
  function checked17(rows){
    if(rows.length>250)throw Error('履歴が250件を超えています。');
    return rows.map((r,i)=>{
      if(!Number.isInteger(r.pp)||r.pp<0||r.pp>11||!Object.hasOwn(names17,r.form))
        throw Error((i+1)+'件目の形態と実消費PPを確認してください。');
      const x=parseHistory('#'+r.id+' '+names17[r.form]+' PP:'+r.pp);
      if(x.unknown.length||x.cards.length!==1||x.cards[0].id!==r.id)throw Error((i+1)+'件目のカード・形態・実消費PPが不一致です。');
      return {id:r.id,form:r.form,pp:r.pp};
    });
  }
  const text17=rows=>rows.map(r=>'#'+r.id+' '+names17[r.form]+' PP:'+r.pp).join('\n');
  function open17(text='',reverseOrder=false,write=null){
    const box=document.createElement('dialog');
    box.style.cssText='width:min(650px,91vw);max-height:88vh;overflow:auto;padding:18px;border-radius:12px';
    const el=(tag,label,parent=box)=>{
      const n=document.createElement(tag);n.textContent=label;parent.append(n);return n;
    };
    const base=d,turn=base.players[1].turn;
    const video=window.WBOppHistoryCapture?.previous17?.(base);
    el('h3','相手 第'+turn+'ターンのバトルログ');
    el('p','プレイしたカードを1行ずつ入力してください。カード名または #ID に、形態と実消費PPも追記できます。');
    const input=el('textarea','');input.rows=4;input.style.width='100%';
    input.placeholder='例　#10931110 通常 PP:2';input.value=text;
    const lab=el('label',''),reverse=el('input','',lab);reverse.type='checkbox';reverse.checked=reverseOrder;
    lab.append(' 新しい順のログを反転　');
    const build=el('button','行を照合');
    const from=el('button','映像候補を読み込む');from.disabled=!video?.events?.length;
    const status=el('p','');status.setAttribute('role','status');
    const list=el('div','');const err=el('p','');err.setAttribute('role','alert');
    const submit=el('button',write?'読取欄へ戻す':'全件を確認して反映');
    const empty=el('button','プレイ0件を確認');empty.hidden=!!write;
    el('button','閉じる').onclick=()=>box.close();
    let controls=[],version=0;
    function clear(){
      version++;list.replaceChildren();controls=[];status.textContent='';err.textContent='';
      submit.disabled=true;empty.disabled=!!input.value.trim();
    }
    input.oninput=reverse.onchange=clear;
    function fill(){
      clear();
      try{
        const {rows,link}=prepare17(input.value,reverse.checked,video);
        if(!rows.length){status.textContent='行がありません。未取得とプレイ0件は区別します。';return}
        status.textContent='古い順 '+rows.length+'件。'+(video?'映像との対応 '+link.matched.length+'件、映像のみ '+link.unmatchedEvents.length+'件。':'')+
          'PP差は参考値です。回復やコスト変更を確認してください。';
        rows.forEach((r,i)=>{
          const row=el('div','',list);row.style.cssText='padding:8px 0;border-bottom:1px solid #8886';
          el('b',(i+1)+'　'+r.name+'　',row);
          const select=el('select','',row);select.setAttribute('aria-label',(i+1)+'件目の形態');
          select.add(new Option('形態を選択',''));
          for(const f of r.forms)select.add(new Option(names17[f],f));
          select.value=r.form??'';
          row.append(' 実消費PP ');
          const pp=el('input','',row);pp.type='number';pp.min='0';pp.max='11';pp.step='1';pp.value=r.pp??'';
          pp.style.width='4em';pp.setAttribute('aria-label',(i+1)+'件目の実消費PP');
          const tip=el('small','',row);
          const refresh=()=>{
            const costs=r.candidates.filter(x=>x.form===select.value).map(x=>x.printedPP);
            tip.textContent=(costs.length?' 表示コスト '+costs.join('/'):'')+(r.hint!=null?' ／ 映像のPP差 '+r.hint:'');
          };
          select.onchange=refresh;refresh();
          if(r.hint!=null&&r.pp==null)el('button','PP差を使う',row).onclick=()=>{pp.value=r.hint};
          controls.push(()=>({id:r.id,form:select.value,pp:pp.value===''?null:pp.valueAsNumber}));
        });
        submit.disabled=false;
      }catch(e){err.textContent=e.message}
    }
    build.onclick=fill;
    from.onclick=()=>{
      if(input.value.trim()&&!confirm('編集中のログを映像候補で置き換えますか？'))return;
      input.value=video.events.map(e=>e.id?'#'+e.id:'未判定').join('\n');reverse.checked=false;fill();
    };
    async function finish(zero){
      try{
        if(zero&&input.value.trim())throw Error('入力行が残っています。');
        const rows=checked17(zero?[]:controls.map(fn=>fn()));
        if(!zero&&!rows.length)throw Error('行を照合してください。');
        if(write){write(text17(rows));box.close();return}
        if(!base._sync||base._sync.mode!=='observed')throw Error('先に対戦画面を反映してください。');
        const rev=base._sync.revision,stamp=version;
        const valid=()=>box.open&&base===d&&d._sync?.revision===rev&&stamp===version&&
          WBHistory.target17(d,window.WBLiveCapture?.inspect().side)===turn;
        if(!valid())throw Error('局面が変わりました。開き直してください。');
        const response=await p4request({operation:'history',rows});
        if(!valid()||!WBState.eq(rows,controls.map(fn=>fn())))throw Error('入力または局面が変わりました。再確認してください。');
        if(!confirm('相手第'+turn+'ターンの全'+rows.length+'件を確認しましたか？\n'+text17(rows)))return;
        const next=WBHistory.commit17(d,turn,response.rows,WBState,d._sync.reference);
        WBHistory.attachLog(next,'last',1,{cards:response.rows},true);
        undoStack.push({state:structuredClone(d),example,text:'Rev17 相手ターン履歴'});
        d=next;example=false;latest=null;
        window.WBOppHistoryCapture?.historyUpdated17?.(base,next);
        box.close();render();
      }catch(e){err.textContent=e.message}
    }
    submit.onclick=()=>finish(false);empty.onclick=()=>finish(true);
    box.onclose=()=>box.remove();document.body.append(box);box.showModal();fill();
  }

  function differences17(old,next){
    const changes=[];
    for(const [i,p] of next.players.entries()){
      for(const [k,title] of Object.entries({...labels,played_costs:'元コスト',destroyed:'破壊',dead_amulets:'破壊アミュレット'})){
        const v=old.players[i][k],w=p[k];
        const show=x=>x==null?'未取得':JSON.stringify(x);
        if(show(v)!==show(w))changes.push((i?'相手':'自分')+' '+title+' '+show(v)+' → '+show(w));
      }
    }
    return changes;
  }
  function grouped(rows){
    const totals=new Map()
    for(const c of rows)totals.set(c.id,(totals.get(c.id)||0)+c.count)
    return [...totals].map(([id,count])=>({id,count}))
  }
  function merge(old,items,part){
    return [...(part?old.filter(c=>!items.some(a=>a.id===c.id)):[]),...items]
  }
  function update(state,parsed,type,who,part=false){
    const next=structuredClone(state),p=next.players[who],items=grouped(parsed.cards)
    if(type==='stats'){
      if(!Object.keys(parsed.stats).length)throw Error('累計の項目名と数値を確認してください。')
      Object.assign(p,parsed.stats)
    }else{
      if(!items.length||items.some(c=>c.count>99)||items.reduce((n,c)=>n+c.count,0)>250)
        throw Error('カードの件数または枚数を確認してください。')
      if(type==='entered'){
        if(parsed.unknown.length)throw Error('全件を集計する前に未判定行を修正してください。')
        const count=items.reduce((n,c)=>n+c.count,0)
        if(count>99)throw Error('連携が入力範囲を超えます。')
        p.rally=count
        p.experiments=items.find(c=>c.id===10931110)?.count||0
      }else if(type==='last'){
        if(parsed.unknown.length||parsed.cards.some(c=>!c.supported||c.fuzzy||c.count!==1||!c.formExplicit||!c.ppExplicit||!Number.isInteger(c.pp)||c.pp<0||c.pp>11))throw Error('直前ターンの全行・使用形態・実消費PPを明記してください。')
        next.history=parsed.cards.flatMap(({id,count,form,pp})=>Array.from({length:count},()=>({id,form,pp})))
      }else if(type==='dead'){
        const known=items.filter(c=>PortalIndex.cards[c.id][3])
        p.destroyed=merge(p.destroyed,known.filter(c=>PortalIndex.cards[c.id][2]===1),part)
        const amulets=known.filter(c=>[2,3].includes(PortalIndex.cards[c.id][2]))
        p.dead_amulets=[...(part?(p.dead_amulets||[]).filter(id=>!amulets.some(c=>c.id===id)):[]),
          ...amulets.flatMap(c=>Array(c.count).fill(c.id))]
        p.other_destroyed=merge(p.other_destroyed||[],items.filter(c=>!PortalIndex.cards[c.id][3]),part)
      }else if(type==='played'){
        p.played_cards=merge(p.played_cards||[],items,part)
        p.played_costs=[...new Set([...(part?p.played_costs||[]:[]),...p.played_cards.map(c=>PortalIndex.cards[c.id][1])])].sort((a,b)=>a-b)
      }
    }
    return next
  }
  function lines(parsed){
    const a=Object.entries(parsed.stats).map(([key,n])=>labels[key]+' '+n)
    for(const c of parsed.cards)a.push((c.fuzzy?'［近似］':'')+c.name+' ×'+c.count+(category==='last'?'　'+(c.pp??'未確認')+' PP / '+(c.form??'形態未確認'):'')+(c.supported?'':'（モデル対象外）'))
    return a
  }
  function review(){
    const parsed=parse($('logText').value,category,reverse)
    const rows=lines(parsed)
    $('logPreview').textContent=rows.join('\n')||'認識された項目はありません。'
    $('logUnknown').textContent=parsed.unknown.length?'未判定 '+parsed.unknown.length+'行　'+parsed.unknown.join(' ／ '):''
    $('capSummary').textContent=(side?'相手':'自分')+'　'+types[category]+'　'+rows.length+'件'
    $('capApply').disabled=busy||!rows.length
    return parsed
  }
  let grid=null,saveGrid
  function boxKey(){return 'log_'+category+'_'+side}
  function mount(where,layout,save,msg){
    stop()
    report=msg
    region=layout.boxes[boxKey()]
    saveGrid=value=>{
      layout.grids??={}
      if(value)layout.grids[boxKey()]=value
      else delete layout.grids[boxKey()]
      save()
    }
    saveBox=r=>{if(r)layout.boxes[boxKey()]=r;else delete layout.boxes[boxKey()];save()}
    where.innerHTML='<div class="logTools"><label>対象 <select id="logSide"><option value="0">自分</option><option value="1">相手</option></select></label>'+
      '<select id="logKind" aria-label="履歴の種類">'+Object.entries(types).map(([k,t])=>'<option value="'+k+'">'+t+'</option>').join('')+'</select></div>'+
      '<p id="logHelp"></p><div class="logTools"><button id="logRead">再読み取り</button><button id="logIcon">絵柄を1枚追加</button><button id="logClear">枠を解除</button></div>'+
      '<details id="iconGrid"><summary>絵柄が等間隔の一覧をまとめて読む</summary>'+
      '<div class="logTools"><label>列 <input type="number" id="gridCols" min="1" max="10" value="4"></label>'+
      '<label>行 <input type="number" id="gridRows" min="1" max="12" value="1"></label>'+
      '<button id="gridPick">範囲指定</button></div><small>絵柄だけの一覧を囲みます。1枠を1枚とし、左上から行順に読んで入力欄を置き換えます。重なりや枚数表記は手直ししてください。</small></details>'+
      '<p><label id="logFlags"><input id="logOption" type="checkbox"><span></span></label></p>'+
      '<small>認識結果を修正できます。1行に1種類、例「没入の実験体 ×3」。</small>'+
      '<textarea id="logText" rows="6" spellcheck="false" aria-label="認識した履歴"></textarea><b>反映する候補</b><div id="logPreview"></div><div id="logUnknown"></div>'
    function refresh(){
      icon=false;stop();region=layout.boxes[boxKey()]
      grid=layout.grids?.[boxKey()]||null
      $('gridCols').value=grid?.cols||4;$('gridRows').value=grid?.rows||1
      $('iconGrid').open=!!grid
      $('logIcon').hidden=$('iconGrid').hidden=category==='stats'
      $('logRows17').hidden=category!=='last';
      $('logKind').value=category
      $('logSide').value=String(side);$('logSide').disabled=category==='last'
      $('logHelp').textContent={
        stats:'「連携 12」「実験体 7」など、項目名と累計が並ぶ部分を囲みます。数字だけなら基本数値から指定できます。',
        dead:'破壊されたカードの名前と枚数を囲みます。消滅や手札に戻ったカードは除きます。',
        played:'プレイしたカードの名前と枚数を囲みます。相手の直前ターンは別欄です。',
        last:'相手が直前ターンにプレイした行だけを囲みます。古い順に登録します。使用形態・実消費PPが明記されない場合は未判定のままにします。「逐行確認・映像と照合」で不足項目を入力してください。',
        entered:'全ターンの登場分を1回ずつ含む一覧がある場合のみ使用します。プレイや破壊の一覧とは異なります。'
      }[category]
      $('logFlags').hidden=!['last','dead','played'].includes(category)
      $('logOption').checked=category==='last'?reverse:partial
      $('logFlags').querySelector('span').textContent=category==='last'?' 新しい順の表示を逆転する':' 今回読んだカードだけ累計を更新'
      $('logText').value=''
      draw();review()
      if(grid)scanGrid(grid)
      else if(region)read()
      else report('左の画像で、選んだ側の項目名と数値または履歴の範囲を囲んでください。')
    }
    const edit=document.createElement('button');
    edit.id='logRows17';edit.textContent='逐行確認・映像と照合';
    $('logText').after(edit);
    edit.onclick=()=>{stop();open17($('logText').value,reverse,raw=>{
      reverse=false;$('logOption').checked=false;$('logText').value=raw;review();
    })};
    $('logSide').onchange=e=>{side=+e.target.value;refresh()}
    $('logKind').onchange=e=>{category=e.target.value;if(category==='last')side=1;refresh()}
    $('logOption').onchange=e=>{if(category==='last')reverse=e.target.checked;else partial=e.target.checked;review()}
    $('logText').oninput=()=>{stop();review()}
    $('logRead').onclick=()=>read()
    $('logClear').onclick=()=>{stop();icon=false;region=grid=null;saveBox(null);saveGrid(null);draw();review()}
    $('gridPick').onclick=()=>{
      stop()
      if(!$('gridCols').checkValidity()||!$('gridRows').checkValidity()||!+$('gridCols').value||!+$('gridRows').value){
        report('列数は1〜10、行数は1〜12の整数を入力してください。',true);return
      }
      icon='grid';review();report('カード一覧を左上から右下までまとめて囲んでください。')
    }
    $('logIcon').onclick=()=>{stop();icon=true;review();report('追加するカードの絵柄を1枚だけ囲んでください。')}
    icon=false
    refresh()
  }
  let icon=false
  function gridCells({r,cols,rows}){
    const [x,y,w,h]=r
    return Array.from({length:cols*rows},(_,j)=>[x+(j%cols)*w/cols,y+Math.floor(j/cols)*h/rows,w/cols,h/rows])
  }
  function scanGrid(g){
    const output=[]
    for(const [j,r] of gridCells(g).entries()){
      const hit=PortalMatch.recognize($('capImage'),r,'icon')
      output.push(hit?PortalIndex.cards[hit.id][0]+' #'+hit.id+' ×1':'未判定 '+(j+1)+'枠目')
    }
    $('logText').value=output.join('\n');draw();review()
    report('絵柄一覧を読みました。枠のずれ、未判定、同じカードの枚数を確認してください。')
  }
  function draw(r){
    $('capRects').replaceChildren()
    $('capHint').textContent='対象の文字列を囲むと自動で読み取ります。枠は種類・対象ごとに保存されます。'
    for(const area of r?[r]:grid?gridCells(grid):region?[region]:[]){
      const el=document.createElement('div');el.className='hot'
      const [left,top,width,height]=area.map(v=>100*v+'%')
      Object.assign(el.style,{left,top,width,height});$('capRects').append(el)
    }
  }
  function select(r){
    if(icon==='grid'){
      icon=false
      const cols=+$('gridCols').value,rows=+$('gridRows').value
      if(!Number.isInteger(cols)||!Number.isInteger(rows)||cols<1||cols>10||rows<1||rows>12)return
      grid={r,cols,rows};region=null;saveBox(null);saveGrid(grid)
      scanGrid(grid)
    }else if(icon){
      icon=false
      const hit=PortalMatch.recognize($('capImage'),r,'icon')
      if(hit){
        $('logText').value+=($('logText').value?'\n':'')+PortalIndex.cards[hit.id][0]+' #'+hit.id+' ×1'
        report('絵柄から1枚を追加しました。名前と枚数を確認してください。')
      }else report('絵柄を判定できませんでした。名前を入力してください。',true)
      draw();review()
    }else{if(grid){grid=null;saveGrid(null)}region=r;saveBox(r);draw();read()}
  }
  async function getWorker(){
      if(!worker)worker=Tesseract.createWorker('jpn',1,{
        workerPath:location.origin+'/ocr/worker.min.js',corePath:location.origin+'/ocr/tesseract-core-lstm.wasm.js',
        langPath:location.origin+'/ocr',workerBlobURL:false,cacheMethod:'none'
      }).catch(err=>{worker=null;throw err})
      const engine=await worker
      return engine
  }
  // Phase 3: two local views of each line. Do not accept disagreement as
  // a definite name or number. The scroll reader can still use a visual ID.
  function ocrView(image,threshold=false){
    const c=document.createElement('canvas');
    c.width=image.width*2;c.height=image.height*2;
    const ctx=c.getContext('2d',{willReadFrequently:true});
    ctx.drawImage(image,0,0,c.width,c.height);
    const p=ctx.getImageData(0,0,c.width,c.height),a=p.data;
    let sum=0;
    for(let i=0;i<a.length;i+=4)sum+=(a[i]+2*a[i+1]+a[i+2])/4;
    const invert=sum/(a.length/4)<128;
    let hist=new Uint32Array(256);
    for(let i=0;i<a.length;i+=4){
      const y=Math.round((a[i]+2*a[i+1]+a[i+2])/4),v=invert?255-y:y;
      hist[v]++;a[i]=a[i+1]=a[i+2]=v;
    }
    // Otsu threshold for the second view; first preserves antialiasing.
    let n=a.length/4,all=0,w=0,acc=0,best=-1,t=127;
    for(let i=0;i<256;i++)all+=i*hist[i];
    for(let i=0;i<256;i++){
      w+=hist[i];acc+=i*hist[i];if(!w||w===n)continue;
      const between=w*(n-w)*(acc/w-(all-acc)/(n-w))**2;
      if(between>best){best=between;t=i}
    }
    for(let i=0;i<a.length;i+=4){
      const v=threshold?(a[i]>t?255:0):Math.max(0,Math.min(255,(a[i]-128)*1.45+128));
      a[i]=a[i+1]=a[i+2]=v;
    }
    ctx.putImageData(p,0,0);return c;
  }
  const compactOCR=t=>String(t??'').normalize('NFKC').replace(/\s/g,'').trim();
  function agreeOCR(a,b){
    const x=compactOCR(a),y=compactOCR(b);
    if(!x||!y)return '';
    // Numeric text must agree exactly; punctuation can be part of an ID.
    if(x===y)return x;
    const ax=PortalMatch.resolve(x),by=PortalMatch.resolve(y);
    return ax&&by&&ax===by?PortalIndex.cards[ax][0]:'';
  }
  let lineQueue=Promise.resolve();
  function lineOCR(image){
    const job=lineQueue.then(async()=>{
      const engine=await getWorker();
      await engine.setParameters({tessedit_pageseg_mode:'7'});
      if(!WBPhase3.enabled.value)return (await engine.recognize(image)).data.text;
      const a=(await engine.recognize(ocrView(image,false))).data.text;
      const b=(await engine.recognize(ocrView(image,true))).data.text;
      return agreeOCR(a,b);
    });
    lineQueue=job.catch(()=>{});
    return job;
  }
  async function read(){
    icon=false
    if(grid){scanGrid(grid);return}
    if(!region){report('画像上で読み取り範囲を囲んでください。',true);return}
    const id=++seq
    busy=true;review();report('日本語を読み取り中…')
    try{
      const src=$('capImage'),edge=Math.max(src.width*region[2],src.height*region[3])
      const cropped=CaptureVision.crop(src,region,Math.min(2400,Math.max(200,Math.round(edge*2))))
      const g=cropped.getContext('2d'),p=g.getImageData(0,0,cropped.width,cropped.height),a=p.data
      let mean=0
      for(let i=0;i<a.length;i+=4)mean+=a[i+1]
      const invert=mean/(a.length/4)<128
      for(let i=0;i<a.length;i+=4){
        const y=(a[i]+a[i+1]*2+a[i+2])/4
        a[i]=a[i+1]=a[i+2]=((invert?255-y:y)-128)*1.5+128
      }
      g.putImageData(p,0,0)
      const engine=await getWorker()
      if(id!==seq)return
      await engine.setParameters({tessedit_pageseg_mode:'6'})
      let suggestions=[];
      if(category==='last'){
        // Two independent preprocessed views; no fuzzy substitutions or dropped rows.
        const a=await engine.recognize(ocrView(cropped,false));
        if(id!==seq)return;
        const b=await engine.recognize(ocrView(cropped,true));
        if(id!==seq)return;
        const r=historyConsensus(a.data.text,b.data.text);
        suggestions=r.suggestions||[];
        $('logText').value=r.text;
      }else{
        const result=await engine.recognize(cropped)
        if(id!==seq)return
        $('logText').value=result.data.text.trim()
      }
      report('認識した名前・枚数・対象を確認してください。未判定行は反映しません。'+(suggestions.length?' 補助候補（未確定）：'+suggestions.map(x=>x.line+'行目 '+x.name+' #'+x.id).join(' ／ '):''))
    }catch(e){if(id===seq)report('文字を読み取れませんでした。入力欄で修正できます。'+e.message,true)}
    finally{if(id===seq){busy=false;review()}}
  }
  function apply(){
    const parsed=review()
    const part=partial&&['dead','played'].includes(category)
    if(category==='last'&&parsed.cards.some(c=>!Number.isInteger(c.pp)||c.pp<0||c.pp>99))
      throw Error('支払PPを確認してください。')
    if(parsed.unknown.length)throw Error('未判定行を修正してください。');
    if(parsed.cards.some(c=>c.fuzzy))throw Error('近似候補は正しいカード名またはIDに修正してください。');
    const turn=category==='last'?WBHistory.target17(d,window.WBLiveCapture?.inspect().side):null;
    if(['dead','played','entered'].includes(category)&&new Set(parsed.cards.map(c=>c.id)).size!==parsed.cards.length)
      throw Error('累計は同名カードを1行にまとめてください。');
    let next=update(d,parsed,category,side,part)
    const note=turn!=null?'相手第'+turn+'ターンの全件を順序・形態・実消費PPまで確認して登録':category==='stats'?'表示された項目を更新':part?'該当カードの累計だけを上書き':'選んだ種類の記録を置き換え'
    if(!confirm($('capSummary').textContent+'\n'+lines(parsed).join('\n')+'\n'+$('logUnknown').textContent+'\n'+differences17(d,next).join('\n')+'\n'+note+'しますか？'))return false
    next=WBState.capture(d,next,WBState.logEvidence(category,side,parsed,!part&&category!=='last'),{sameState:true});
    next._sync.reference=!!d._sync?.reference;
    if(turn!=null)next=WBHistory.commit17(next,turn,next.history,WBState,d._sync?.reference);
    WBHistory.attachLog(next,category,side,parsed,!part);
    undoStack.push({state:structuredClone(d),example,text:$('capSummary').textContent})
    d=next;example=false;latest=null
    return true
  }
  return {differences17,prepare17,checked17,text17,open17,mount,select,draw,stop,apply,parse,parseHistory,historyConsensus,update,lineOCR,agreeOCR,ocrView}
})()
