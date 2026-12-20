/* Browser screenshot import. Only explicit ORB verification sends bounded crops to loopback Python. */
(() => {
  'use strict'
  const cv=CaptureVision, dialog=$('scan'), image=$('capImage'), frame=$('capFrame')
  const audit18=WBRev18.attach($,downloadAudit)
  const tabs={num:'基本数値',hand:'手札',own:'自分の場',opp:'相手の場'}
  const zones=['hand','own','opp']
  const basics=[
    [0,'hp','自分の体力',1,99],[1,'hp','相手の体力',1,99],
    [0,'pp','自分のPP',0,11],[0,'maxpp','自分の最大PP',0,10],
    [1,'pp','相手のPP',0,11],[1,'maxpp','相手の最大PP',0,10],
    [0,'turn','自分のターン',1,99],[1,'turn','相手のターン',0,99],
    [1,'hand_size','相手の手札枚数',0,9],
    ...[0,1].flatMap(i=>[['deck_size','山札'],['shadows','墓場'],['ep','EP'],['sep','SEP'],['experiments','実験体累計'],['rally','連携'],['combo','コンボ'],['faith','信仰']]
      .map(([k,t])=>[i,k,(i?'相手':'自分')+'の'+t,0,99]))
  ].map(([seat,key,title,min,max])=>({id:'n'+seat+key,seat,key,title,min,max}))
  const storeKey='wb.capture.1'
  function restore(){
    try{
      const v=JSON.parse(localStorage.getItem(storeKey))
      if(v&&v.layouts&&Array.isArray(v.examples))return v
    }catch{}
    return {layouts:{},examples:[]}
  }
  let db=restore(), layout, tab, active, rects, counts, fields, edits, drag, stream
  let handEvidence=null,mode='manual',seat=null,rows=[],handView={},observed=[],shot=0,manualMode=null
  let lastHand=null,snapSerial=0,crestObs={}
  const opening=()=>mode==='opening'
  const kindOf=z=>opening()?'opening':z==='hand'?'hand':'board'
  const defaultNote=$('capNote').textContent
  let temporary=false, generation=0, ready=false
  const video=document.createElement('video')
  video.muted=true;video.playsInline=true
  const nativeCanvas=document.createElement('canvas');nativeCanvas.width=1920;nativeCanvas.height=1080;
  const nativeCtx=nativeCanvas.getContext('2d');
  let nativeClosing=Promise.resolve(),nativeToken=null,nativeCursor=0,nativeLastAt=null,nativeAbort=null,nativeValid=false,nativeMissed=0;
  const liveImage=()=>liveKind==='native'?nativeCanvas:video;
  const liveWidth=()=>liveKind==='native'?nativeCanvas.width:video.videoWidth;
  const liveHeight=()=>liveKind==='native'?nativeCanvas.height:video.videoHeight;
  const liveReady=()=>liveKind==='native'?nativeValid:video.readyState>=2;
  const nativeRequest=(path,data,opts={})=>fetch('/native/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data),cache:'no-store',...opts});
  function nativeRelease(){
    nativeAbort?.abort();nativeAbort=null;const token=nativeToken;nativeToken=null;nativeValid=false;nativeCursor=0;nativeLastAt=null;
    if(token)nativeClosing=nativeRequest('stop',{token},{keepalive:true}).catch(()=>{});
  }
  async function nativeConnect(epoch){
    await nativeClosing;if(epoch!==liveEpoch||liveKind!=='native')return false;
    const r=await nativeRequest('start',{});if(!r.ok)throw Error('native HTTP '+r.status);
    const x=await r.json();if(!x.token)throw Error(x.error||'native start failed');
    if(epoch!==liveEpoch||liveKind!=='native'){nativeRequest('stop',{token:x.token},{keepalive:true}).catch(()=>{});return false;}
    nativeToken=x.token;nativeCursor=0;nativeLastAt=null;nativeValid=false;nativeMissed=0;return true;
  }
  function nativeGap(reason,at){
    reset14();evo13.reset();nativeValid=false;gate.invalidate(reason);eventTracker.gap(reason,at);oppGap(reason,at);
    if(d._sync?.mode==='observed')WBHistory.gap(d,reason);
    window.WBHybrid?.stop('ネイティブ映像欠落：再同期',false);
    regionWindows.reset();numericCache.reset();regionStatus={};blockLive('ネイティブ映像欠落：再同期待ち');
  }
  async function nativePump(epoch){
    if(epoch!==liveEpoch||livePaused||!nativeToken)return;
    const token=nativeToken,after=nativeCursor,latest=!$('oppHistoryEnable').checked;
    const ac=new AbortController();nativeAbort=ac;const begin=performance.now();
    const timer=setTimeout(()=>ac.abort(),2000);
    try{
      const r=await nativeRequest('frame',{token,after,latest},{signal:ac.signal});
      if(!r.ok)throw Error('native HTTP '+r.status);
      const header=r.headers.get('X-WB-Frame');
      if(!header){const x=await r.json();if(epoch!==liveEpoch)return;if(x.status==='error')throw Error(x.error);if(!['timeout','stale'].includes(x.status))throw Error('unexpected native response');if(x.status==='stale'||(nativeLastAt!==null&&performance.now()-nativeLastAt>500))nativeGap('native_stale',performance.now());}
      else{
        const m=JSON.parse(header),raw=new Uint8Array(await r.arrayBuffer()),now=performance.now();
        if(epoch!==liveEpoch||token!==nativeToken||livePaused)return;
        if(m.status!=='ok'||m.width!==1920||m.height!==1080||raw.length!==1920*1080*3||!Number.isSafeInteger(m.seq)||m.seq<=after||m.missed!==m.seq-after-1||!Number.isFinite(m.age_ms)||m.age_ms<0)throw Error('invalid native frame');
        const age=m.age_ms+now-begin,at=now-age;
        nativeCursor=m.seq;nativeMissed+=m.missed;
        if(m.missed||nativeLastAt!==null&&(at<nativeLastAt||at-nativeLastAt>500))nativeGap('native_sequence_gap',now);
        if(age>250){nativeGap('native_old_frame',now);}
        else{
          const rgba=nativeCtx.createImageData(1920,1080);for(let i=0,j=0;i<raw.length;i+=3,j+=4){rgba.data[j]=raw[i];rgba.data[j+1]=raw[i+1];rgba.data[j+2]=raw[i+2];rgba.data[j+3]=255;}
          nativeCtx.putImageData(rgba,0,0);nativeValid=true;nativeLastAt=at;
          processFrame(epoch,++liveSeq,at);
        }
      }
    }catch(e){if(epoch===liveEpoch&&token===nativeToken){endLive('ネイティブ取得失敗：'+e.message);return;}}
    finally{clearTimeout(timer);if(nativeAbort===ac)nativeAbort=null;}
    if(epoch===liveEpoch&&!livePaused&&token===nativeToken)liveTimer=setTimeout(()=>nativePump(epoch),10);
  }
  const msg=(s,error=false)=>{ $('capMsg').className=error?'error':''; $('capMsg').textContent=s }
  const esc=s=>String(s).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';')
  function info(){
    $('capInfo').textContent=(temporary?'一時保存のみ ／ ':'')+
      '公式 '+PortalIndex.records.length+'画像　追加 '+db.examples.length+'件'
  }
  function save(){
    try{localStorage.setItem(storeKey,JSON.stringify(db));temporary=false}
    catch{temporary=true}
    info()
  }
  let watchTimer=null,pendingView=null
  function pauseWatch(){
    clearInterval(watchTimer);watchTimer=null;pendingView=null
    $('capWatch').textContent='ログ連続撮影'
  }
  function startWatch(){
    if(!stream||watchTimer)return
    $('capWatch').textContent='連続撮影を一時停止'
    watchTimer=setInterval(()=>{
      if(!stream||video.readyState<2)return
      const view=ScrollReader.detect(video)
      if(!view||ScrollCapture.has(view)){pendingView=null;return}
      if(pendingView&&ScrollCapture.same(pendingView,view)){
        pendingView=null
        load(video,video.videoWidth,video.videoHeight,view)
      }else pendingView=view
    },300)
    msg('ゲーム側でゆっくりスクロールし、1行以上重ねて各位置で約1秒止めてください。')
  }
  $('capWatch').onclick=()=>{if(watchTimer){pauseWatch();msg('連続撮影を一時停止しました。')}else startWatch()}
  function stop(){
    ++snapSerial;$('capNext').disabled=false
    pauseWatch();$('capWatch').hidden=true
    if(stream)stream.getTracks().forEach(t=>t.stop())
    stream=null;video.srcObject=null
    $('capNext').hidden=$('capStop').hidden=true
    $('capShare').hidden=false
  }
  function close(force=false){
    reset22()
    clearEvidence()
    ScrollCapture.reset();BattleLog.stop();$('logMode').hidden=true; ++generation;if(!liveKind||force===true)stop();else pauseWatch();ready=false;drag=null
    shot=0;manualMode=null;lastHand=null;handView={};observed=[];crestObs={}
    mode='manual';$('capMode').hidden=true;$('capNote').textContent=defaultNote
    image.width=image.height=1
    $('exportFrame').hidden=true;
    frame.hidden=true;$('capStart').hidden=false
    $('capSize').textContent=''
    $('capRects').replaceChildren();$('capEditor').replaceChildren()
    edits={};fields=[];rects={};counts={};constraintReport={issues:[],rankings:{}}
    if(dialog.open)dialog.close()
  }
  const slotId=(zone,i)=>zone+counts[zone]+'_'+i
  function slotFields(z,i){
    const base=slotId(z,i), title=tabs[z]+(i+1)
    const list=[{id:base,z,i,title,card:true}]
    if(opening()){
      list[0].title='初手'+(i+1)+' ・ '+(['交換枠','キープ枠'][rows[i]]||'位置確認')
      return list
    }
    const amulet=z!=='hand'&&meta.cards[edits[base]?.value]?.[6]!=null
    if(amulet&&meta.cards[edits[base].value][7]===true)return list;
    for(const [key,label,min] of z==='hand'?[['cost','現コスト',0]]:
          amulet?[['count','カウント',0]]:[['atk','攻撃力',0],['hp','体力',1]]){
      list.push({id:base+'_'+key,z,i,key,title:title+' '+label,label,min,max:99})
    }
    return list
  }
  function allFields(){
    if(opening())return [0,1,2,3].map(i=>slotFields('hand',i)[0])
    return [...basics,...zones.flatMap(z=>Array.from({length:counts[z]||0},(_,i)=>slotFields(z,i)).flat())]
  }
  const fieldBy=id=>fields.find(f=>f.id===id)
  function cardValid(z,id){
    const c=meta.cards[id]
    return !!c&&(z==='hand'||c[2]==='フォロワー'||c[6]!=null)
  }
  const cardName=id=>meta.cards[id]?.[0]+' #'+id
  let searchFrameAt=null, v8LiveFrame=null;
  let extraIconModel=null,extraIconCandidate=null;
  function extraIconRead(){
    extraIconCandidate=null;
    if(!extraIconModel||mode!=='battle'||image.width!==1920||image.height!==1080||!WBScreen.hasHud(image)||WBScreen.activeSide(image)!=='own'||WBScreen.detailOverlay(image))return;
    try{extraIconCandidate=WBExtra8.predict(extraIconModel,WBExtra8.sample(image,extraIconModel.rect))}catch(e){extraIconCandidate=null}
  }
  function iconPreview(){
    const c=$('v8iconPreview');c.width=c.height=1;
    try{const [x,y,w,h]=WBExtra8.rect($('v8iconRect').value.split(',').map(x=>x.trim()===''?NaN:Number(x)));if(!ready||image.width!==1920||image.height!==1080)return;c.width=w;c.height=h;c.getContext('2d').drawImage(image,x,y,w,h,0,0,w,h)}catch{}
  }
  function iconStatus(){
    $('v8iconStatus').textContent=extraIconModel?`登録枠 ${extraIconModel.rect.join(',')} ／ 見本 使用可 ${extraIconModel.yes.length}／不可 ${extraIconModel.no.length}：`+(typeof extraIconCandidate?.value==='boolean'?(extraIconCandidate.value?'使用可':'使用不可')+'候補（未確定）':extraIconCandidate?.reason||'未判定'):'見本未登録';
    iconPreview();
  }
  function teachExtra(label){try{
    if(!dialog.open||!ready||mode!=='battle'||image.width!==1920||image.height!==1080||!WBScreen.hasHud(image)||WBScreen.activeSide(image)!=='own'||WBScreen.detailOverlay(image))throw Error('自分の手番の新しいフルHD通常対戦画像が必要です');
    const r=WBExtra8.rect($('v8iconRect').value.split(',').map(x=>x.trim()===''?NaN:Number(x)));
    if(extraIconModel&&JSON.stringify(r)!==JSON.stringify(extraIconModel.rect))throw Error('枠変更時は見本を消去してください');
    if(!confirm('この画像の指定枠の追加PPは'+(label?'使用可':'使用不可／使用済')+'ですか？'))return;
    extraIconModel??=WBExtra8.create(r);const added=WBExtra8.add(extraIconModel,label,WBExtra8.sample(image,r));extraIconRead();iconStatus();if(!added)msg('ほぼ同じ見本です。別の画像を撮影してください。',true);
  }catch(e){msg(e.message,true)}}
  $('v8iconRect').oninput=iconPreview;
  $('v8iconYes').onclick=()=>teachExtra(true);$('v8iconNo').onclick=()=>teachExtra(false);
  $('v8iconClear').onclick=()=>{extraIconModel=null;extraIconCandidate=null;iconStatus()};
  let automaticRead=false, constraintReport={issues:[],rankings:{}}, learnedNumber=null;
  function priorIDs(){
    // Position continuity is only a soft cue, and only within a live observed match.
    if(!liveKind||!liveSeenBattle||d._sync?.mode!=='observed'||!WBState.inspect(d).ready||liveSide!==WBScreen.activeSide(image))return null;
    return {hand:d.hand.map(x=>x.id),own:d.players[0].board.map(x=>x.id),opp:d.players[1].board.map(x=>x.id)};
  }
  function constraintPass(){
    constraintReport={issues:[],rankings:{}};
    if(WBConstraints8.getMode()!=='off')constraintReport=WBConstraints8.apply({scene:mode,fields,edits,counts,cards:meta.cards,prior:mode==='battle'?priorIDs():null});
    if(learnedNumber&&!automaticRead)for(const f of fields.filter(f=>!f.card&&rects[f.id]&&edits[f.id]?.value==null)){
      const family=f.z==='hand'?'hand_cost':f.z?'badge_'+f.key:f.id;
      const hit=WBConstraints8.suggest(learnedNumber,family,WBPhase3.gray(cv.crop(image,rects[f.id])),f.min,['ep','sep'].includes(f.key)?2:f.max);
      if(hit&&edits[f.id])edits[f.id].learnedCandidate=hit;
    }
    $('vision8Status').textContent='制約矛盾 '+constraintReport.issues.length+'件'+(learnedNumber?' ／ 数字見本 '+learnedNumber.rows.length+'件':'');
  }
  $('vision8Mode').onchange=e=>{WBConstraints8.setMode(e.target.value);numericCache.reset();msg('制約方式は次回撮影から有効です。');};
  $('vision8Load').onclick=()=>$('vision8Model').click();
  $('vision8Model').onchange=async e=>{try{const f=e.target.files[0];if(!f)return;if(f.size>2000000)throw Error('ファイル上限2MB');learnedNumber=WBConstraints8.validateModel(JSON.parse(await f.text()));msg('数字見本を読み込みました。次の撮影から参考候補のみ表示します。');}catch(err){msg(err.message,true)}finally{e.target.value='';}};
  $('vision8Clear').onclick=()=>{learnedNumber=null;msg('数字見本を解除しました。次回撮影から反映します。');};
  const combat14=new WBLive.Combat14();
  let handBase14=null,handAt14=0;
  function reset14(){combat14.reset();handBase14=null}
  function track14(scene,at,frame){
    if(scene?.scene!=='battle'||scene.side!=='own'||constraintReport.issues.some(x=>x.hard)){
      reset14();return '';
    }
    const direct=id=>edits[id]?.conflict||edits[id]?.estimated?null:edits[id]?.value;
    const hand=Number.isInteger(counts.hand)?Array.from({length:counts.hand},(_,i)=>direct(slotId('hand',i))):null;
    const board=z=>snapshot?.[z]?.every(o=>direct(o.key)===o.id)?snapshot[z].map(o=>({
      id:o.id,unit:o.unit,evo:o.evo,light:o.light,fresh:o.fresh,
      atk:direct(o.key+'_atk'),hp:direct(o.key+'_hp')
    })):null;
    const cur={turn:turn13(),hp:direct('n1hp'),pp:direct('n0pp'),own:board('own'),opp:board('opp'),
      hand:hand?.every(Boolean)?JSON.stringify(hand):null};
    const flags=combat14.read(cur,at,frame),notes=[];
    flags.forEach((f,i)=>{
      const e=edits[slotId('own',i)];
      for(const k of ['fresh','spent','evo'])if(f[k]!=null&&!e.manualFlags?.includes(k))e[k]=f[k];
      if(f.spent)notes.push('攻撃済み '+(i+1));
      if(f.fresh)notes.push('登場 '+(i+1));
    });
    if(handBase14===d&&at-handAt14<=6000&&cur.hand){
      const mapped=WBLive.hand14(d.hand,hand.map((id,i)=>({id,cost:direct(slotId('hand',i)+'_cost')})));
      const n=mapped.filter(j=>j!=null).length;
      if(n)notes.push('手札継続候補 '+n+'枚');
    }
    if(handBase14===d&&at-handAt14<=6000){
      const n=[cur.own,cur.opp].reduce((sum,row,i)=>{
        if(!row)return sum;
        const old=d.players[i].board.map(o=>({...o,unit:!('count' in o)}));
        return sum+WBLive.board15(old,row).filter(j=>j!=null).length;
      },0);
      if(n)notes.push('盤面継続候補 '+n+'枚');
    }
    const digits=Object.values(edits).filter(e=>e?.methods?.split15!=null&&!e.conflict&&e.methods.legacy==null&&e.methods.calibrated==null).length;
    if(digits)notes.push('数字補完 '+digits+'件');
    return notes.length?'推定：'+notes.join('、'):'';
  }
  const window13=new WBLive.FrameWindow13(),evo13=new WBLive.Evolution13();
  let request13=0,opponentFrames13=0,turnChanged13=false;
  let model23=null;
  function install23(){
    const data=meta?.rev23;
    try{
      if(data)model23=WBRev23.create(data.model,WBRev21,WBPhase3.refs.number);
    }catch{model23=null}
    $('use23').disabled=!model23;
    $('use23').checked=!!model23;
    $('status23').textContent=model23?(data.local?'個人用':'同梱版')+' ／ 追加見本 '+data.model.refs.length+'件':'追加モデルなし';
  }
  $('use23').onchange=()=>{
    numericCache.reset();window13.reset();retry19.reset();
    msg('Rev23の変更は次回の撮影から有効です。');
  };
  window.install23=install23;
  if(meta)install23();
  let cnn21=null;
  try{cnn21=WBRev21.create(WBWeights21)}
  catch{
    $('cnn21').value='off';$('cnn21').disabled=true;
    $('cnn21status').textContent='数字モデル読込失敗・従来方式で続行';
  }
  $('cnn21').onchange=()=>{
    numericCache.reset();window13.reset();retry19.reset();
    $('cnn21status').textContent='次回の撮影から有効';
  };
  const numericCache=new WBLive.ExactCropCache(64,2000);
  function read(f,keepLabel=false){
    // Numeric-only cache: card identity depends on surrounding geometry/art.
    // All layout and scene detection still run on the current frame.
    if(!automaticRead||f.card||!rects[f.id])return readUncached(f,keepLabel);
    const r=rects[f.id], crop=cv.crop(image,r);
    const px=crop.getContext('2d').getImageData(0,0,crop.width,crop.height).data;
    const key=JSON.stringify([$('use23').checked,$('cnn21').value,WBNumberSearch.getMode(),autoCostBox(f),mode,f.id,f.key,f.min,f.max,r,crop.width,crop.height,
      f.z?edits[slotId(f.z,f.i)]?.value:null,!!layout.boxes[f.id],WBPhase3.enabled.value,
      cv.format(image.width,image.height),f.z&&WBScreen.boardRects.has(rects[slotId(f.z,f.i)]),f.z&&WBScreen.geometryRects.has(rects[slotId(f.z,f.i)])]);
    const now=performance.now(), cached=numericCache.get(key,px,now);
    if(cached!==null){edits[f.id]=cached;return}
    readUncached(f,keepLabel);
    if(edits[f.id]?.value!=null&&!edits[f.id].conflict)numericCache.put(key,px,edits[f.id],now);
  }
  function autoCostBox(f){
    return f.z==='hand'&&f.key==='cost'&&image.width===1920&&image.height===1080&&
      !layout.boxes[f.id]&&!!handView[slotId('hand',f.i)];
  }
  function readUncached(f,keepLabel=false){
    const r=rects[f.id]
    if(!r){delete edits[f.id];return}
    if(keepLabel&&f.card&&edits[f.id]?.teach)return
    const img=cv.crop(image,r)
    let value,numberCandidates,ranked=[],methods={},conflict=false,stage3=null
    if(f.card){
      const kind=kindOf(f.z),sig=cv.signature(img)
      const same=e=>e[2]===kind&&cardValid(f.z,e[0])
      const custom=db.examples.filter(same)
      const bundled=mode==='manual'?[]:WBScreen.examples.filter(same)
      // An explicitly taught correction takes precedence over the bundled example.
      value=cv.match(sig,custom,1.5)
      const taught=value!=null;
      if(value==null&&mode==='battle'&&kind==='board'){
        const face=WBScreen.boardRects.get(r)??cv.match(sig,WBScreen.faces,2.45)
        if(face!=null&&(cardValid(f.z,face)||PortalIndex.cards[face]))value=face
      }
      if(value==null){
        const auto=handView[f.id]&&!layout.boxes[f.id]
        const {hit:found,list}=auto?PortalMatch.visibleHand(image,handView[f.id]):PortalMatch.inspect(image,r,kind,f.id)
        ranked=list
        if(found)value=found.id
        else value=cv.match(sig,[...custom,...bundled],mode==='manual'?4.1:2.9)
      }
      if(!taught&&cv.format(image.width,image.height)==='full'&&mode!=='manual'){
        const calibrated=WBPhase3.card(image,r,kind,handView[f.id]);
        methods={legacy:value??null,calibrated:calibrated??null};
        if(calibrated!=null&&(cardValid(f.z,calibrated)||PortalIndex.cards[calibrated])){
          if(value!=null&&value!==calibrated){conflict=true;value=null}else value=calibrated;
        }
      }
      if(WBCardSearch.getMode()==='fusion'&&!taught&&value==null&&mode!=='manual'){
        if(model23&&$('use23').checked){
          const learned=model23.card(sig,kind);
          if(learned!=null&&cardValid(f.z,learned))methods.learned23=learned;
        }
        stage3=WBCardSearch.inspect(img,kind,ranked);
        stage3.patch=WBPatchSearch.inspect(img,kind);
        methods={...methods,stage3:stage3.hit,patch:stage3.patch.hit};
        if(stage3.hit!=null&&stage3.patch.hit!=null&&stage3.hit!==stage3.patch.hit)conflict=true;
      }
      if(WBCardSearch.getMode()==='patch'&&!taught&&mode!=='manual'&&value==null){
        const patch=WBPatchSearch.inspect(img,kind);
        methods={...methods,patch:patch.hit};
        stage3={patch,originalConflict:conflict};
        // Existing disagreement remains unresolved. A patch match is only an extra selectable candidate.
        if(!conflict&&patch.hit!=null&&(cardValid(f.z,patch.hit)||PortalIndex.cards[patch.hit]))value=patch.hit;
      }
      if(['shadow','conservative'].includes(WBCardSearch.getMode())&&!taught&&mode!=='manual'){
        const hv=handView[f.id],auto=hv&&!layout.boxes[f.id];
        const official=ranked.length?ranked:(auto?PortalMatch.visibleHand(image,hv):PortalMatch.inspect(image,r,kind,f.id)).list;
        stage3=WBCardSearch.inspect(img,kind,official);
        stage3.legacy=value??null;
        // Never rescue an existing disagreement between the established readers.
        if(!conflict){
          const next=WBCardSearch.decide(value??null,stage3);
          value=next.value;conflict=next.conflict;
          if(conflict)ranked=official;
        }
        methods={...methods,stage3:stage3.hit};
      }
    }else if(mode==='battle'&&f.z!=='hand'&&f.z&&
      (WBScreen.boardRects.has(rects[slotId(f.z,f.i)])||WBScreen.geometryRects.has(rects[slotId(f.z,f.i)]))&&!layout.boxes[f.id]){
      if(!edits[slotId(f.z,f.i)]?.value){edits[f.id]={value:null,source:'カード種別未確定'};return}
      const old=WBScreen.badgeNumber(img,f.key),calibrated=WBPhase3.numeric(img,'badge_'+f.key,f.min,f.max);
      methods={legacy:old??null,calibrated:calibrated??null};
      conflict=old!=null&&calibrated!=null&&old!==calibrated;
      value=conflict?null:calibrated??old;
      if(!conflict&&WBPhase3.enabled.value&&['atk','hp'].includes(f.key)&&
         image.width===1920&&image.height===1080&&(value==null||value<10)){
        const split=cv.badge15(img,f.min,f.max);
        if(split!=null){
          methods.split15=split;
          if(value==null)value=split;
          else if(split>=10){value=null;conflict=true}
        }
      }
      if(WBPhase3.enabled.value&&f.key==='count'&&image.width===1920&&image.height===1080&&typeof WBHud10!=='undefined'){
        const kind=[90001210,11003210].includes(edits[slotId(f.z,f.i)]?.value)?'evidence':'count';
        const d={conflict,methods};value=WBHud10.merge(value,WBHud10.crop(image,r),kind,f.min,f.max,d);methods=d.methods;
      }
    }else {
      const detail={};
      value=mode==='battle'?WBScreen.number(img,f.z==='hand'&&WBPhase3.enabled.value&&cv.format(image.width,image.height)==='full'&&!layout.boxes[f.id]?'hand_cost':f.id,f.min,f.max,detail):cv.number(img,f.min,f.max);
      // hand_cost retains legacy cost family because its key ends in _cost.
      if(mode==='battle'&&WBPhase3.enabled.value&&image.width===1920&&image.height===1080&&!layout.boxes[f.id]&&typeof WBHud10!=='undefined')
        value=WBHud10.merge(value,WBHud10.crop(image,r),f.id,f.min,f.max,detail);
      methods=detail.methods||{};conflict=!!detail.conflict;
    }
    const numberMode=WBNumberSearch.getMode();
    if(!f.card&&mode==='battle'&&cv.format(image.width,image.height)==='full'&&
       numberMode!=='off'&&WBNumberSearch.family(f)&&
       (numberMode!=='cost'||(autoCostBox(f)&&value==null&&!conflict))){
      const result=WBNumberSearch.inspect(img,f);methods={...methods,numberTemplate:result.hit};
      if(!automaticRead)numberCandidates=result.ranked.map(([id,error])=>({id,error}));
      value=WBNumberSearch.decide(value,conflict,result);
    }
    if(!f.card&&value==null&&!conflict&&mode==='battle'&&image.width===1920&&image.height===1080&&
       WBPhase3.enabled.value&&!layout.boxes[f.id]&&typeof WBHud10!=='undefined'&&WBHud10.reviewedNumber){
      const key=f.z==='hand'?(f.key==='cost'&&handView[slotId('hand',f.i)]?.compact?'cost':null):
        f.z?(f.key==='hp'?'unitHP':f.key==='atk'?'unitATK':null):f.id;
      if(key){
        const hit=WBHud10.reviewedNumber(WBHud10.crop(image,r),key,f.min,f.max);
        if(hit!=null){value=hit;methods={...methods,reviewed123:hit}}
      }
    }
    if(!f.card&&cnn21&&$('cnn21').value!=='off'&&mode==='battle'&&!layout.boxes[f.id]&&
       WBPhase3.enabled.value&&cv.format(image.width,image.height)==='full'){
      const key=WBRev21.family(f);
      if(key){
        const gray=WBPhase3.gray(img);
        const result=cnn21.inspect(gray,key,f.min,f.max,WBPhase3.refs.number);
        if(result){
          const merged=WBRev21.merge($('cnn21').value,value,conflict,result);
          methods.cnn21={...result,before:value??null,filled:!!merged.filled};
          value=merged.value;conflict=merged.conflict;
        }
        if(model23&&$('use23').checked&&result?.hit==null&&value==null&&!conflict){
          const bonus=model23.number(gray,key,f.min,f.max);
          if(bonus?.hit!=null){
            methods.cnn23={...bonus,filled:$('cnn21').value==='assist'};
            if(methods.cnn23.filled)value=bonus.hit;
          }
        }
      }
    }
    if(f.card&&value!=null&&!cardValid(f.z,value)){
      // A recognized official card outside the simulator vocabulary is useful
      // evidence, but must never become a valid engine action or input card.
      edits[f.id]={value:null,observedId:value,ranked,methods,stage3,conflict:false,
        text:(PortalIndex.cards[value]?.[0]||'未対応カード')+' #'+value,source:'対象外'};
      return;
    }
    // For equivalent reprints, use the selected experiment deck's matching ID.
    // Never override a manual example or collapse different effects.
    if(value&&f.card&&f.z==='hand'&&(d.deck||'w_zikkentai.json')==='w_zikkentai.json'&&
        !meta.quick.includes(value)&&!db.examples.some(e=>e[0]===value&&e[2]===kindOf(f.z))){
      const printed=JSON.stringify(meta.cards[value])
      const equivalent=meta.quick.filter(id=>JSON.stringify(meta.cards[id])===printed)
      if(equivalent.length===1)value=equivalent[0]
    }
    edits[f.id]={value,numberCandidates,ranked,methods,stage3,conflict,source:conflict?'認識不一致':value==null?'未判定':'候補'}
  }
  function rank20(f,e){
    const hand=f.z==='hand',cost=edits[f.id+'_cost'];
    const deck=d.deck||'w_zikkentai.json';
    const path=hand?'hand':'players.'+sideNumber(f.z)+'.board';
    const prev=d._sync?.fields?.[path+'.'+f.i+'.id'];
    const row=hand?d.hand:d.players[sideNumber(f.z)].board;
    const prior=mode==='battle'&&liveKind&&liveSeenBattle&&liveSide==='own'&&!turnChanged13&&
      d._sync?.mode==='observed'&&prev?.status==='confirmed'&&row.length===counts[f.z]&&
      row[f.i]?.id===prev.value?prev.value:null;
    return WBRev20.rank({official:e.ranked,local:e.stage3,patch:e.stage3?.patch,orb:e.stage3orb,
      methods:e.methods,cards:meta.cards,valid:id=>cardValid(f.z,id),hand,
      deck:meta.decks?.[deck]||[],cost:!cost?.estimated&&!cost?.conflict?cost?.value:null,prior});
  }
  function fuse20(){
    const recovered=new Set();
    for(const f of fields){
      const e=edits[f.id];
      if(!f.card||!e?.stage3?.patch||e.value!=null||e.teach||e.observedId!=null)continue;
      e.ranking20=rank20(f,e);
      if(f.z==='hand')e.methods.deck20=d.deck||'w_zikkentai.json';
      // Correction templates may reorder manual choices, never change automatic acceptance.
      const automatic=e.methods.learned23==null?e.ranking20:
        rank20(f,{...e,methods:{...e.methods,learned23:null}});
      const id=WBRev20.decide(e,automatic);
      if(id==null)continue;
      e.value=id;e.methods.fusion20=id;e.source='候補';
      if(f.z!=='hand')recovered.add(f.id);
    }
    if(recovered.size){
      fields=allFields();
      for(const f of fields)if(!f.card&&f.z&&recovered.has(slotId(f.z,f.i)))read(f);
    }
  }
  function readAll(){
    fields=allFields()
    for(const f of fields.filter(f=>f.card))read(f)
    fields=allFields()
    for(const f of fields.filter(f=>!f.card))read(f)
    if(WBCardSearch.getMode()==='fusion')fuse20()
  }
  // Keep only public observations, scoped to this edit session / applied position.
  // Cancel, undo, a simulated move, or a new match cannot inherit the wrong trace.
  const accepted=new WeakMap()
  let trace=null,groundNow={},autoEmpty=[],teachEmpty={},snapshot=null
  const tracked=['fresh','spent','evo','granted_ward','bane']
  const sideNumber=z=>z==='own'?0:1
  function clearEvidence(){
    trace=null;snapshot=null;autoEmpty=[];teachEmpty={};groundNow={}
  }
  function examineGround(preset){
    groundNow={};autoEmpty=[];teachEmpty={}
    if(mode!=='battle'||!WBScreen.hasHud(image)||!WBScreen.activeSide(image))return
    for(const z of ['own','opp']){
      const v=groundNow[z]=WBScreen.ground(image,z)
      if(preset.counts?.[z]==null&&WBScreen.isVacant(v,z,db.ground?.[z])){
        counts[z]=0;autoEmpty.push(z)
      }
    }
  }
  function observation(){
    const active=WBScreen.activeSide(image),s={active,clock:[],hp:[]}
    for(const z of ['own','opp']){
      const i=sideNumber(z)
      s.clock[i]=edits['n'+i+'maxpp']?.value
      s.hp[i]=edits['n'+i+'hp']?.value
      if(counts[z]==null)continue
      const row=[]
      for(let j=0;j<counts[z];j++){
        const key=slotId(z,j),e=edits[key],r=rects[key]
        if(!e?.value||!WBScreen.boardRects.has(r)||WBScreen.boardRects.get(r)!==e.value)break
        const unit=meta.cards[e.value][6]==null
        row.push({id:e.value,key,unit,hp:edits[key+'_hp']?.value,atk:edits[key+'_atk']?.value,
          ...(unit?WBScreen.cuesFor(image,r):{})})
      }
      if(row.length===counts[z])s[z]=row
    }
    return s
  }
  function damageSeen(prev,cur,z){
    const other=z==='own'?'opp':'own',j=sideNumber(other)
    if(prev.hp[j]!=null&&cur.hp[j]!=null&&prev.hp[j]>cur.hp[j])return true
    if(!prev[other]||!cur[other])return false
    if(prev[other].length>cur[other].length)return true
    return prev[other].some((o,i)=>o.hp!=null&&cur[other][i]?.id===o.id&&
      cur[other][i].hp!=null&&cur[other][i].hp<o.hp)
  }
  function infer(prev,cur){
    const valid=prev?.active&&cur.active&&!cur.clock.some((v,i)=>v!=null&&prev.clock[i]!=null&&
      (v<prev.clock[i]||v>prev.clock[i]+1))
    const same=valid&&prev.active===cur.active&&cur.clock.every((v,i)=>v==null||prev.clock[i]==null||v===prev.clock[i])
    for(const z of ['own','opp']){
      if(!cur[z])continue
      const rows=cur[z],old=valid?prev[z]:null,acting=z===cur.active
      const reset=acting&&!same
      const hits=[]
      for(const [i,o] of rows.entries()){
        if(!o.unit)continue
        const prior=old?.filter(t=>t.id===o.id)||[],now=rows.filter(t=>t.id===o.id)
        const samePower=prior.filter(t=>t.atk!=null&&o.atk===t.atk&&o.evo===t.evo)
        const match=prior.length===1&&now.length===1?prior[0]:
          samePower.length===1&&now.filter(t=>t.atk===o.atk).length===1?samePower[0]:
          old?.length===rows.length&&old.every((t,j)=>t.id===rows[j].id)?old[i]:null
        const printed=meta.cards[o.id][5].split('\n')
        o.granted_ward=o.ward&&!printed.includes('【守護】')
        o.bane=o.bane&&!printed.includes('【必殺】')
        if(match&&same&&match.bane&&!o.bane)o.bane=true
        if(match&&match.evo>0&&o.evo===0)continue
        if(match&&(!reset&&(same||!acting))){
          o.fresh=match.fresh;o.spent=match.spent
        }
        if(acting&&old&&prior.length===0){o.fresh=true;o.spent=false}
        if(acting&&old&&match&&reset){o.fresh=false;o.spent=false}
        if(acting&&same&&prior.length&&now.length>prior.length&&old.every((t,j)=>rows[j]?.id===t.id)&&i>=old.length){
          o.fresh=true;o.spent=false
        }
        if(acting&&o.light){
          o.spent=false
          if(o.light==='gold'&&!printed.includes('【疾走】'))o.fresh=true
          if(o.light==='green'&&!printed.includes('【疾走】')&&o.fresh==null)o.fresh=false
        }
        // A damage flash can hide leader HP for one capture. Wait one more
        // frame for the exact HP delta; never use the vanished glow alone.
        const j=1-sideNumber(z)
        if(acting&&same&&match&&match.light&&!o.light&&o.evo===match.evo){
          if(damageSeen(prev,cur,z))hits.push(o)
          else if(prev.hp[j]!=null&&cur.hp[j]==null&&match.atk>0){
            o.pending=prev.hp[j]-match.atk
            delete o.spent
          }else delete o.spent
        }
        if(valid&&match&&match.pending!=null&&prev.active===z&&cur.hp[j]===match.pending&&!o.light)
          o.spent=true
      }
      // Don't assign an attack to one of several cards losing their glow together.
      const enemy=1-sideNumber(z)
      const lost=prev?.hp[enemy]!=null&&cur.hp[enemy]!=null?prev.hp[enemy]-cur.hp[enemy]:0
      const exact=hits.filter(o=>lost>0&&o.atk===lost)
      if(hits.length>1)for(const o of hits)delete o.spent
      if(exact.length===1)exact[0].spent=true
      else if(hits.length===1&&lost<=0)hits[0].spent=true
    }
    return cur
  }
  function observeBoard(){
    snapshot=null
    if(mode==='opening'){trace=null;return}
    if(mode!=='battle'||!Object.keys(groundNow).length)return
    const s=infer(trace,observation())
    for(const z of ['own','opp'])for(const o of s[z]||[])if(o.unit){
      const e=edits[o.key]
      for(const k of tracked)if(o[k]!=null)e[k]=o[k]
      e.seen=true; if(s.active===z&&typeof o.light==='string')e.attackGlow=o.light!=='';
    }
    if(s.active){snapshot=s;trace=s}
  }
  function correctedSnapshot(){
    if(!snapshot)return null
    const s=structuredClone(snapshot)
    for(const z of ['own','opp']){
      if(counts[z]===0){s[z]=[];continue}
      if(!s[z]||s[z].length!==counts[z]||s[z].some(o=>edits[o.key]?.value!==o.id)){delete s[z];continue}
      for(const o of s[z])if(o.unit){
        for(const k of tracked)o[k]=edits[o.key][k]
        o.hp=edits[o.key+'_hp']?.value
      }
    }
    return s
  }
  $('exportFrame').onclick=()=>{
    if(!dialog.open||frame.hidden||!ready||!image.width)return;
    const a=document.createElement('a');
    a.download='WB-Frame-'+Date.now()+'.png';
    image.toBlob(blob=>{
      if(!blob){msg('画像を保存できませんでした',true);return}
      a.href=URL.createObjectURL(blob);a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
    },'image/png');
  };
  function load(src,w,h,view,again=false,automatic=false){
    searchFrameAt=null;extraIconCandidate=null;
    if(!(w>=80&&h>=60)||w*h>36000000)throw Error('画像サイズを確認してください。最大3,600万画素です。')
    const [sx,sy,sw,sh]=cv.viewport(src)
    w=sw;h=sh
    if(!automatic){audit18.reset();reset22()}
    image.width=w;image.height=h
    image.getContext('2d').drawImage(src,sx,sy,w,h,0,0,w,h)
    frame.style.maxWidth='min(100%, '+(60*w/h)+'vh)'
    $('exportFrame').hidden=automatic;
    frame.hidden=false;$('capStart').hidden=true
    $('capSize').textContent='撮影 '+(++shot)+' 回目　'+w+' × '+h+(cv.format(w,h)==='full'?'　16:9 基準':sy?'　上端 '+sy+' px 補正':'')
    const hint=WBScreen.sceneHint(image);
    if(automatic&&hint)return {scene:hint};
    if(automatic&&WBScreen.detailOverlay(image))return {scene:'detail_candidate'};
    const hudVisible=WBScreen.hasHud(image)
    const log=view||((automatic||!hudVisible)&&ScrollReader.detect(image))
    $('capMode').hidden=false
    if(log){observed=[];lastHand=null;if(automatic)return {scene:'log'};configure('scroll',log);return}
    observed=WBScreen.locateHand(image)
    const detected=WBScreen.detect(image,observed,hudVisible)
    if(automatic&&!['opening','battle'].includes(detected))return {scene:'unknown'}
    if(mode==='scroll'&&ScrollCapture.size&&(!again||!detected)){
      msg('この画像からログを検出できません。前の読取結果を保持しています。',true);return
    }
    // A confirmed change of game phase wins over a saved manual override.
    const type=detected||(again&&manualMode)||(mode==='log'?'log':'manual')
    if(detected&&detected!==manualMode)manualMode=null
    const keepHand=again&&tab==='hand'&&!['log','scroll'].includes(type)
    configure(type,null,keepHand,automatic)
    if(!automatic&&detected==='battle'&&WBScreen.hasHud(image)&&WBScreen.activeSide(image)==='own'&&!WBScreen.detailOverlay(image))searchFrameAt=Date.now();
    if(automatic)return {scene:type,side:type==='opening'?'own':WBScreen.activeSide(image),key:observationKey(type)}
    if(type==='battle'){
      const keys=Array.from({length:counts.hand||0},(_,i)=>edits[slotId('hand',i)]?.value)
      const known=keys.length>0&&keys.every(Boolean)
      const current=known?keys.join(','):null
      const same=again&&current&&current===lastHand
      const total=counts.hand
      if(total==null)msg('手札枚数を検出できません。「手札」で枚数を選んでください。',true)
      else if(total>0&&!rects[slotId('hand',0)])msg('手札の位置を検出できません。ゲーム内で手札を中央に展開して再撮影するか、手札の枠を指定してください。',true)
      else if(handView.hand4_0?.compact)msg('右下の縮小手札4枚を検出しました。カード名と現コストを確認してください。')
      else if(same)msg('再撮影しました。手札のカード名と順番は前回と同じです。映像が止まっている場合は共有元を確認してください。')
      else msg('通常対戦 ／ 手札 '+total+' 枚を読み取りました。カード名と数値を確認して反映してください。')
      lastHand=current
    }else{
      lastHand=null
      if(again&&type==='manual'&&counts.hand==null)msg('通常対戦を判別できません。ゲーム画面を確認し、上部で「通常対戦」を選択してください。',true)
    }
  }
  function configure(type,view,keepHand=false,automatic=false){
    searchFrameAt=null;extraIconCandidate=null;
    const began18=performance.now()
    if(!automatic){audit18.reset();reset22()}
    BattleLog.stop()
    if(type!=='scroll'){ScrollCapture.hide();pauseWatch()}
    mode=type;crestObs={};$('capMode').value=type;$('logMode').hidden=false
    const category=cv.format(image.width,image.height)==='full'?
      'fullhd:'+type:String(Math.round(image.width/image.height*50))
    const preset=opening()?WBScreen.openingLayout(image):mode==='battle'?WBScreen.battleLayout(image,observed):{}
    handEvidence=preset.handEvidence??null;
    handView=preset.hand||{}
    rows=preset.rows||[];seat=preset.seat??null
    const compact=!!handView.hand4_0?.compact;
    const key=compact?category+':compact4':opening()?'opening:'+category+':'+rows.map(x=>x??'x').join(''):category
    if(compact&&!db.layouts[key]){
      const base=db.layouts[category];
      const other=o=>Object.fromEntries(Object.entries(o||{}).filter(([k])=>!k.startsWith('hand')));
      db.layouts[key]={boxes:other(base?.boxes),counts:other(base?.counts)};
    }
    layout=db.layouts[key]??={boxes:{},counts:{}}
    // Auto boxes and counts are transient. Only user corrections are saved.
    rects={...preset.boxes,...layout.boxes}
    counts={...layout.counts,...preset.counts}
    if(handEvidence!=null&&counts.hand!==handEvidence)delete counts.hand;
    examineGround(preset)
    if(type==='battle'&&WBScreen.hasHud(image)&&WBScreen.activeSide(image))
      for(const z of ['own','opp'])crestObs[z]=WBPhase3.crestRow(image,z);
    edits={};drag=null;ready=true;tab=(opening()||keepHand)?'hand':'num'
    active=tab==='hand'?(counts.hand?slotId('hand',0):'row'):basics[0].id
    if(mode==='scroll'){
      tab='scroll';active=null;fields=[];counts={};rects={}
      $('capRects').replaceChildren()
      ScrollCapture.add(view||ScrollReader.detect(image))
      return
    }
    if(mode==='log'){
      tab='log';active='log';fields=[];counts={}
      $('capTabs').replaceChildren()
      $('capNote').textContent='対象と累計・直前ターンの区別を確認してください。未判定の行は反映されません。'
      BattleLog.mount($('capEditor'),layout,save,msg);info()
      return
    }
    automaticRead=automatic;
    if(!automatic)numericCache.reset();
    try{readAll();constraintPass()}finally{automaticRead=false}
    if(!automatic){
      audit18.start(mode,fields,edits,rects,counts,performance.now()-began18);
      if(cnn21)$('cnn21status').textContent=summary21();
    }
    if(automatic)trace=null
    observeBoard();extraIconRead();if(!automatic)iconStatus();
    const pair=mode==='battle'&&WBScreen.hasHud(image)&&WBScreen.activeSide(image)==='own'&&
      estimateTurns(edits.n0maxpp?.value,edits.n1maxpp?.value)
    if(mode==='battle'){
      const hints=WBLive.earlyEstimates({mode,side:WBScreen.activeSide(image),edits,counts,seat:d.seat,players:d.players});
      for(const [id,value] of Object.entries(hints))
        edits[id]={...edits[id],value,estimated:true,source:'序盤のルールから推定',early:true};
    }
    if(pair&&edits.n0turn?.value==null&&edits.n1turn?.value==null){
      pair.forEach((value,i)=>edits['n'+i+'turn']={value,source:'推定',estimated:true})
    }
    if(mode==='battle'&&liveKind&&evo13.used&&evo13.key===turn13()&&WBScreen.activeSide(image)==='own')
      edits.turnEvo13={value:true,estimated:true};
    $('capNote').textContent=opening()?'新規対戦として初手4枚と先後を反映します。前の局面には「1手戻す」で戻れます。':defaultNote
    if(edits.n0turn?.estimated)$('capNote').textContent='最大PPからターンを推定しました。PPブーストがある場合は基本数値で修正してください。'
    msg(opening()?'マリガン ／ 先後と左から4枚の名前を確認してください。上段・下段は現在の配置です。':
      mode==='battle'?'通常対戦 ／ 数値・手札・場の候補を確認してください。状態の候補と未判定を確認してください。':
      Object.keys(rects).length?'保存した枠で再判定しました。枚数と候補を確認してください。':
      '数字や絵柄を囲むか「ログを手動指定」を選んでください。')
    if(!automatic)renderPanel(true)
  }
  WBNumberSearch.setMode($('vision4NumberMode').value);
  $('vision4NumberMode').onchange=e=>{WBNumberSearch.setMode(e.target.value);numericCache.reset();msg('数字認識方式を変更しました。次回の撮影から有効です。');};
  $('vision4Mode').onchange=e=>{WBPosition.setMode(e.target.value);msg('位置認識方式を変更しました。次回の撮影から有効です。');};
  WBCardSearch.setMode($('vision3Mode').value);
  $('vision3Mode').onchange=e=>{
    WBCardSearch.setMode(e.target.value);
    msg('カード検索方式を変更しました。次回の撮影・読取から有効です。');
  };
  $('vision3Orb').onclick=async()=>{
    if(!ready||!dialog.open||!['opening','battle'].includes(mode)){msg('対戦画像を先に取り込んでください。',true);return}
    const button=$('vision3Orb'),snapshot=edits,serial=shot,seq=generation;
    const requested=fields.filter(f=>f.card&&rects[f.id]&&edits[f.id]).map(f=>{
      const crop=cv.crop(image,rects[f.id],200);
      return {key:f.id,kind:kindOf(f.z),png:crop.toDataURL('image/png').split(',')[1],ref:edits[f.id],before:JSON.stringify(edits[f.id]),rect:JSON.stringify(rects[f.id])};
    }).filter(x=>x.png.length<=350000);
    if(!requested.length){msg('照合できるカード枠がありません。',true);return}
    button.disabled=true;
    try{
      const body={items:requested.map(({key,kind,png})=>({key,kind,png}))};
      const resp=await fetch('/vision3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}),result=await resp.json();
      if(result.error||!Array.isArray(result.results))throw Error(result.error||'照合応答不正');
      if(!dialog.open||snapshot!==edits||serial!==shot||seq!==generation)return;
      let n=0;
      for(const r of result.results){
        const q=requested.find(x=>x.key===r.key);
        if(!q||edits[r.key]!==q.ref||JSON.stringify(edits[r.key])!==q.before||JSON.stringify(rects[r.key])!==q.rect)continue;
        edits[r.key].stage3orb=r; // candidate evidence only; never change value or confirmation
        if(r.hit!=null)n++;
      }
      renderPanel();msg('局所特徴照合：'+n+'件の候補。カード名や対象外表示を確認してください。');
    }catch(e){if(dialog.open&&snapshot===edits)msg('局所特徴照合を実行できません：'+e.message,true)}
    finally{button.disabled=false}
  };
  $('logMode').onclick=()=>configure('log')
  $('capMode').onchange=e=>{
    manualMode=['battle','opening'].includes(e.target.value)?e.target.value:null
    configure(e.target.value,null,tab==='hand')
  }
  let fileQueue=Promise.resolve()
  function openFiles(items){
    const files=Array.from(items||[]).filter(f=>f.type.startsWith('image/'))
    if(!files.length)return
    if(liveKind)endLive('静止画像入力へ切替');
    if(stream){++generation;stop()}
    const seq=generation
    fileQueue=fileQueue.then(async()=>{
      if(seq!==generation)return
      ScrollCapture.batching(true)
      let failed=0
      try{
        for(const file of files){
          if(seq!==generation)return
          try{
            if(!/^image\/(png|jpeg|webp|bmp)$/i.test(file.type)||file.size>32*1024*1024){failed++;continue}
            const bitmap=await createImageBitmap(file)
            try{
              if(seq!==generation)return
              const view=files.length>1?ScrollReader.detect(bitmap):null
              if(files.length>1&&!view){failed++;continue}
              load(bitmap,bitmap.width,bitmap.height,view)
            }finally{bitmap.close()}
          }catch(e){failed++}
        }
      }finally{
        if(seq===generation){
          ScrollCapture.batching(false)
          if(failed)msg(failed+'枚を読み取れませんでした。複数選択はバトルログ画像のみ対応します。',true)
        }
      }
    })
  }
  async function snap(again=false){
    if(!stream||video.readyState<2){msg('映像が届いていません。ゲームを表示して、もう一度撮影してください。',true);return}
    const token=++snapSerial,source=stream
    if(again){
      $('capNext').disabled=true
      // Let the next decoded frame arrive. Static windows may not emit new frames.
      try{
        if(video.requestVideoFrameCallback){
          await new Promise(resolve=>{
            const callback=video.requestVideoFrameCallback(()=>{clearTimeout(timer);resolve()})
            const timer=setTimeout(()=>{video.cancelVideoFrameCallback?.(callback);resolve()},350)
          })
        }
      }finally{if(token===snapSerial)$('capNext').disabled=false}
      if(token!==snapSerial||stream!==source||video.readyState<2)return
    }
    load(video,video.videoWidth,video.videoHeight,null,again)
  }
  $('capShare').onclick=async()=>{
    if(liveKind){endLive('手動共有へ切替')}

    if(!navigator.mediaDevices?.getDisplayMedia){
      msg('このブラウザでは画面共有が使えません。スクリーンショットを貼り付けてください。',true);return
    }
    const seq=++generation
    $('capShare').disabled=true
    try{
      const selected=await navigator.mediaDevices.getDisplayMedia({
        video:{width:{ideal:cv.reference.width},height:{ideal:cv.reference.height}},
        audio:false
      })
      if(seq!==generation){selected.getTracks().forEach(t=>t.stop());return}
      stream=selected
      stream.getVideoTracks()[0].onended=()=>{
        if(stream===selected){stop();msg('共有を停止しました。取り込んだ画像は引き続き使えます。')}
      }
      $('capWatch').hidden=$('capNext').hidden=$('capStop').hidden=false
      $('capShare').hidden=true
      video.srcObject=stream
      await video.play()
      if(seq===generation&&stream===selected){await snap();if(mode==='scroll')startWatch()}
    }catch(e){
      if(seq===generation){stop();msg('画面を取得できませんでした。ウィンドウを選び直すか、画像を貼り付けてください。',true)}
    }finally{$('capShare').disabled=false}
  }
  $('capNext').onclick=async()=>{try{await snap(true)}catch(e){msg(e.message,true)}}
  $('capStop').onclick=()=>{if(liveKind)endLive('共有を停止しました');else{++generation;stop()}msg('共有を停止しました。')}
  $('capClose').onclick=$('capCancel').onclick=close
  dialog.oncancel=e=>{e.preventDefault();close()}
  window.addEventListener('pagehide',()=>{endLive('ページ終了');close(true)})
  $('capFile').onclick=()=>$('capPick').click()
  $('capPick').onchange=e=>{openFiles(e.target.files);e.target.value=''}
  document.addEventListener('paste',e=>{
    if(!meta)return
    const f=Array.from(e.clipboardData?.files||[]).find(f=>f.type.startsWith('image/'))
    if(f){e.preventDefault();if(!dialog.open)open();openFiles(e.clipboardData.files)}
  })
  dialog.ondragover=e=>{e.preventDefault();$('capStage').classList.add('over')}
  dialog.ondragleave=()=>$('capStage').classList.remove('over')
  dialog.ondrop=e=>{e.preventDefault();$('capStage').classList.remove('over');openFiles(e.dataTransfer.files)}
  function open(){
    const nativeReview=liveKind==='native'&&nativeValid&&nativeLastAt!==null&&performance.now()-nativeLastAt<=250;
    if(liveKind)pauseLive("手動確認中");
    if(typeof restoreObserved==='function')restoreObserved();
    clearEvidence();trace=accepted.get(d)||null
    tab='num';active=basics[0].id;edits={};counts={};rects={};fields=basics
    audit18.reset()
    dialog.showModal()
    if(nativeReview||(liveKind&&liveKind!=='native'&&video.readyState>=2)){try{load(liveImage(),liveWidth(),liveHeight(),null,true)}catch(e){msg(e.message,true)};return}
    msg('マリガンまたは自分の手番で、演出が終わった画面を取り込んでください。')
    renderPanel(true)
  }
  $('importPosition').onclick=open
  $('capForget').onclick=()=>{
    if(!confirm('このブラウザに保存した全サイズの枠と登録した絵柄を消去しますか？'))return
    db={layouts:{},examples:[]}
    if(ready&&mode!=='scroll')configure(mode)
    save()
    msg('保存済みの枠と絵柄を消去しました。組み込みの候補は残ります。')
  }
  const zoneFields=()=>fields.filter(f=>(f.z||'num')===tab)
  function paint(){
    const layer=$('capRects')
    layer.replaceChildren()
    function box(r,label,hot){
      const el=document.createElement('div')
      const [x,y,w,h]=r.map(n=>100*n+'%')
      Object.assign(el.style,{left:x,top:y,width:w,height:h})
      if(hot)el.className='hot'
      const tag=document.createElement('span')
      tag.textContent=label
      if(r[1]<.05)tag.style.bottom='0'
      el.append(tag);layer.append(el)
    }
    for(const f of zoneFields())if(rects[f.id]&&(!drag||f.id!==active))
      box(rects[f.id],f.z?(f.i+1)+(f.label||''):f.title,f.id===active)
    if(mode==='log'){BattleLog.draw(drag?region():undefined);return}
    if(drag)box(region(),active==='row'?'列全体':fieldBy(active)?.title||'',true)
    const target=active==='row'?'「'+tabs[tab]+'」の絵柄を左端から右端までまとめて囲む':
      fieldBy(active)?.card?'「'+fieldBy(active).title+'」の絵柄部分を囲む':
      '「'+(fieldBy(active)?.title||'項目')+'」の数字だけを囲む'
    $('capHint').textContent=!ready?'画面共有・画像ファイル・貼り付けに対応':!active?'読み取りたい枚数を選んでください。':target+'　／　ドラッグで枠を指定・再設定'
    document.querySelectorAll('#capEditor [data-target]').forEach(b=>b.classList.toggle('on',b.dataset.target===active))
  }
  function point(e){
    const b=frame.getBoundingClientRect()
    return [Math.min(1,Math.max(0,(e.clientX-b.left)/b.width)),Math.min(1,Math.max(0,(e.clientY-b.top)/b.height))]
  }
  function region(){
    const [[x,y],[u,v]]=drag
    return [Math.min(x,u),Math.min(y,v),Math.abs(x-u),Math.abs(y-v)]
  }
  frame.onpointerdown=e=>{
    if(!active||!ready||e.button!==0||!e.isPrimary)return
    e.preventDefault()
    frame.setPointerCapture(e.pointerId)
    drag=[point(e),point(e)]
  }
  frame.onpointermove=e=>{if(drag&&e.isPrimary){drag[1]=point(e);paint()}}
  frame.onpointercancel=()=>{drag=null;paint()}
  frame.onpointerup=e=>{
    if(!drag||!e.isPrimary)return
    drag[1]=point(e)
    const r=region()
    drag=null
    const n=active==='row'?counts[tab]:1
    if(r[2]*image.width<5*n||r[3]*image.height<6){
      paint();msg('枠が小さすぎます。文字や絵柄を囲むようにドラッグしてください。',true);return
    }
    if(mode==='log'){BattleLog.select(r);return}
    if(active==='row'){
      for(let i=0;i<n;i++){
        const id=slotId(tab,i)
        layout.boxes[id]=rects[id]=[r[0]+r[2]*i/n,r[1],r[2]/n,r[3]]
        read(fieldBy(id),true)
      }
      active=slotId(tab,0)
    }else{
      const f=fieldBy(active)
      invalidateTurnEstimate(active)
      layout.boxes[active]=rects[active]=r;read(f,true)
      const next=zoneFields().find(g=>!rects[g.id]&&g.card===f.card)
      if(next)active=next.id
    }
    save();renderPanel()
    msg('枠を保存しました。黄色の候補は読み取り結果です。誤りがあれば入力欄で直してください。')
  }
  function target(f){
    return '<button class="target" data-target="'+f.id+'">'+esc(f.label||f.title)+
      (rects[f.id]?'<span data-crop="'+f.id+'"></span>':'<small>枠を指定</small>')+'</button>'
  }
  const remove=f=>rects[f.id]?'<button class="del" data-remove="'+f.id+'" title="枠と値を削除" aria-label="'+f.title+'の枠を削除">×</button>':''
  function summary21(){
    if($('cnn21').value==='off')return '';
    const hits=fields.map(f=>edits[f.id]?.methods?.cnn21).filter(r=>r?.hit!=null);
    const same=hits.filter(r=>r.before===r.hit).length;
    const diff=hits.filter(r=>r.before!=null&&r.before!==r.hit).length;
    const extra=fields.filter(f=>edits[f.id]?.methods?.cnn23?.filled).length;
    return [hits.length?'CNN 一致 '+same+' ／ 補完 '+hits.filter(r=>r.filled).length+' ／ 不一致 '+diff:'',
      extra?'Rev23 補完 '+extra+'件':''].filter(Boolean).join(' ／ ');
  }
  function recognitionHint(e){
    if(!e.methods||Object.keys(e.methods).length===0)return '';
    const show=v=>v==null?'未判定':String(v);
    const cnn=e.methods.cnn23||e.methods.cnn21;
    return ' title="'+esc((cnn?'CNN候補 '+cnn.value+'（スコア '+cnn.score.toFixed(3)+'） / ':'')+'従来: '+show(e.methods.legacy)+' / ゲーム画像見本: '+show(e.methods.calibrated)+(e.stage3?.patch?' / パッチ照合: '+show(e.stage3.patch.hit):e.stage3?' / 新検索: '+show(e.stage3.hit):'')+(e.conflict?' / 不一致・保留':''))+'"';
  }
  function numeric(f){
    const e=edits[f.id]||{}
    const cnn=e.methods?.cnn21;
    const bonus=e.methods?.cnn23;
    const label=e.simulation22||e.conflict?e.source:bonus?(bonus.filled?'Rev23補完':'Rev23 '+bonus.hit):cnn?.hit==null?e.source:cnn.filled?'CNN補完':cnn.hit===e.value?'CNN一致':'CNN '+cnn.hit;
    return '<div class="numRow">'+target(f)+'<span class="status"'+recognitionHint(e)+'>'+(label||'')+'</span>'+
      '<input type="number" data-number="'+f.id+'" aria-label="'+f.title+'" min="'+f.min+'" max="'+f.max+
      '" class="'+(e.source==='候補'||e.estimated?'guess':'')+'" value="'+esc(e.value??'')+'" placeholder="'+
      (f.z?'自動':d.players[f.seat][f.key])+'">'+remove(f)+(e.learnedCandidate?'<small>追加見本候補（要確認）：'+esc(e.learnedCandidate.value)+'</small>':'')+'</div>'
  }
  function alternatives(f,e){
    if(WBCardSearch.getMode()==='fusion'&&!e.teach&&e.observedId==null&&
       (e.value==null||e.methods?.fusion20!=null||e.stage3orb)){
      const rows=rank20(f,e).slice(0,5);
      if(rows.length){
        const buttons=rows.map(r=>'<button type="button" data-pick="'+f.id+'" data-hit="'+r.id+'" '+
          (!r.valid||e.value===r.id?'disabled':'')+'>'+esc(meta.cards[r.id]?.[0]||PortalIndex.cards[r.id]?.[0]||r.id)+
          (!r.valid?'（対象外）':e.value===r.id?'（現在）':'')+' <small>'+r.score.toFixed(1)+'点 ／ '+
          esc(r.reasons.join('・'))+'</small></button>').join('');
        return '<details class="nearCards" '+(e.value==null?'open':'')+'><summary>Rev20 総合点（高い順）'+
          (f.z==='hand'?' ／ '+esc(d.deck||'w_zikkentai.json'):'')+'</summary>'+buttons+'</details>';
      }
    }
    if(!e.ranked?.length||e.value!=null)return ''
    const ranked=WBConstraints8.getMode()==='guard'?(constraintReport.rankings[f.id]||e.ranked):e.ranked;
    const buttons=ranked.map(({id,error,reasons})=>{
      const ok=cardValid(f.z,id)
      return '<button type="button" data-pick="'+f.id+'" data-hit="'+id+'" '+(ok?'':'disabled')+'>'+
        esc(PortalIndex.cards[id]?.[0]||meta.cards[id]?.[0]||id)+(ok?'':'（対象外）')+' <small>'+error.toFixed(2)+(reasons?.length?' / '+esc(reasons.join('・')):'')+'</small></button>'
    })
    return '<div class="nearCards"><small>近い絵柄を選択　数字は誤差（小さいほど近い）</small>'+buttons.join('')+'</div>'
  }
  function patchAlternative(f,e){
    if(WBCardSearch.getMode()==='fusion')return '';
    const r=e.stage3?.patch;
    if(!r||r.hit==null||e.value!=null||e.observedId!=null)return '';
    const id=r.hit,name=PortalIndex.cards[id]?.[0]??meta.cards[id]?.[0]??String(id);
    return '<div class="nearCards"><small>パッチ照合候補：'+esc(name)+'（認識不一致は未解消）</small>'+(cardValid(f.z,id)?'<button type="button" data-pick="'+f.id+'" data-hit="'+id+'">候補を確認して選択</button>':'<small>対象外</small>')+'</div>';
  }
  function orbAlternative(f,e){
    const r=e.stage3orb;
    if(!r)return '';
    if(r.hit==null)return '<small>局所特徴：未判定</small>';
    const id=r.hit,c=PortalIndex.cards[id],name=c?.[0]??meta.cards[id]?.[0]??String(id);
    const n=r.ranked?.[0]?.inliers??0;
    const same=e.value===id||e.observedId===id;
    return '<div class="nearCards"><small>局所特徴：'+esc(name)+'（整合点 '+n+'）'+(same?' ／ 現候補と一致':e.value!=null?' ／ 現候補と不一致':'')+'</small>'+
      (!same&&cardValid(f.z,id)?'<button type="button" data-pick="'+f.id+'" data-hit="'+id+'">この候補を選択</button>':!cardValid(f.z,id)?'<small>対象外</small>':'')+'</div>';
  }
  function slot(z,i){
    const [f,...nums]=slotFields(z,i),e=edits[f.id]||{}
    const value=e.text??(e.value?cardName(e.value):'')
    const follower=z!=='hand'&&e.value&&meta.cards[e.value][6]==null
    const unsure=['fresh','spent','evo'].map((k,i)=>e[k]==null?['登場','攻撃','進化'][i]:'').filter(Boolean)
    const flags=follower?'<div class="skillFlags">'+['fresh','spent','granted_ward','bane'].map((k,j)=>
      '<label><input type="checkbox" data-flag="'+k+'" data-slot="'+f.id+'" '+(e[k]?'checked':'')+'>'+['今ターン登場','攻撃済','守護付与','必殺付与'][j]+'</label>').join('')+
      '<select aria-label="進化状態" data-evo="'+f.id+'"><option value="" '+(e.evo==null?'selected':'')+'>未判定</option>'+['未進化','進化','超進化'].map((t,j)=>
        '<option value="'+j+'" '+(e.evo===j?'selected':'')+'>'+t+'</option>').join('')+'</select></div><small>'+(e.seen?'画面・履歴からの候補':'手動確認')+(unsure.length?' ／ 未判定 '+unsure.join('・'):'')+'</small>':''
    return '<div class="slot'+(opening()?' initial':'')+'" data-id="'+f.id+'"><div class="slotHead">'+target(f)+'<span class="status"'+recognitionHint(e)+'>'+(e.source||'未指定')+'</span>'+remove(f)+'</div>'+
      '<input type="text" list="scanNames" autocomplete="off" data-card="'+f.id+'" aria-label="'+f.title+' カード名" placeholder="カード名・ID を入力" class="'+(e.source==='候補'||e.estimated?'guess':'')+'" value="'+esc(value)+'">'+alternatives(f,e)+patchAlternative(f,e)+orbAlternative(f,e)+flags+
      nums.map(numeric).join('')+'</div>'
  }
  function panelZone(){
    const n=counts[tab]
    const keys=[...new Set([...meta.quick,...Object.keys(meta.cards).map(Number)])].filter(id=>cardValid(tab,id))
    if(opening())return '<div class="scanSub"><label>あなたの手番　<select id="capSeat"><option value="">選択してください</option>'+
      ['先攻','後攻'].map((name,i)=>'<option value="'+i+'" '+(seat===i?'selected':'')+'>'+name+'</option>').join('')+
      '</select></label><small>初手 4枚</small></div>'+
      '<datalist id="scanNames">'+keys.map(id=>'<option value="'+esc(cardName(id))+'"></option>').join('')+'</datalist>'+
      [0,1,2,3].map(i=>slot('hand',i)).join('')+
      '<p><small>未判定は名前またはIDで指定します。対象外はシミュレーター未対応です。枠がずれたら絵柄部分を囲み直せます。</small></p>'
    return '<div class="scanSub"><label>枚数　<select id="capCount"><option value="">変更なし</option>'+
      Array.from({length:tab==='hand'?10:6},(_,i)=>'<option value="'+i+'" '+(n===i?'selected':'')+'>'+i+'枚</option>').join('')+
      '</select></label>'+(n?'<button data-target="row">列を等分して指定</button>':'')+'</div>'+
      (n?'<p><small>絵柄は左から順に指定。対象外のカードはこのモデルでは使えません。重なりや傾きは1枚ずつ調整してください。</small></p>'+
        '<datalist id="scanNames">'+keys.map(id=>'<option value="'+esc(cardName(id))+'"></option>').join('')+'</datalist>'+
        Array.from({length:n},(_,i)=>slot(tab,i)).join(''):
        '<p>'+(n===0?'この列を空にします。':'今回取り込む枚数を選んでください。')+'</p>')
  }
  function renderPanel(reset=false){
    const panel=$('capEditor'),scroll=reset?0:panel.scrollTop
    fields=allFields()
    $('capTabs').innerHTML=Object.entries(opening()?{hand:'マリガン　／　初手の確認'}:tabs).map(([id,title])=>'<button data-tab="'+id+'" class="'+(id===tab?'on':'')+'" '+(!ready?'disabled':'')+'>'+title+'</button>').join('')
    panel.innerHTML=!ready?'<p>画像を取り込んだら</p><p>1　項目を選んで数字を囲む</p><p>2　手札と場の枚数を選び、絵柄を囲む</p><p>3　候補を確認して盤面に反映</p><small>必要な項目だけ取り込めます。体力やPPの数字は背景や「/」を含めず、1項目ずつ指定してください。</small>':
      tab==='num'?'<p><small>灰色は現在値です。未判定は手入力できます。'+(mode==='battle'?'ターン数は最大PPとずれる場合があります。':'数字だけを囲みます。')+'</small></p>'+
        (mode==='battle'?'<button id="copyTurns">両者の最大PPをターン数にコピー</button>':'')+basics.map(numeric).join(''):panelZone()
    for(const el of panel.querySelectorAll('[data-crop]')){
      el.append(cv.crop(image,rects[el.dataset.crop],84))
    }
    panel.scrollTop=scroll
    paint();info();summary()
  }
  function missingBoardStats(){
    return fields.filter(f=>(f.z==='own'||f.z==='opp')&&!f.card&&edits[f.id]?.value==null)
  }
  function summary(){
    let selected=basics.filter(f=>edits[f.id]?.value!=null).length
    const changes=zones.filter(z=>counts[z]!=null)
    const unknown=fields.filter(f=>f.card&&!edits[f.id]?.value).length
    const entries=changes.map(z=>tabs[z]+' '+counts[z]+'枚')
    const missing=missingBoardStats()
    const uncertain=fields.filter(f=>f.card&&f.z!=='hand'&&edits[f.id]?.seen&&
      (edits[f.id].fresh==null||edits[f.id].spent==null)).length
    if(uncertain)entries.push('登場・攻撃要確認 '+uncertain+'枚')
    if(Object.values(teachEmpty).some(Boolean))entries.push('反映時に空の背景を登録')
    if(autoEmpty.length)entries.push('空を検出 '+autoEmpty.map(z=>tabs[z]).join('・'))
    const conflicts=fields.filter(f=>edits[f.id]?.conflict).length;
    if(conflicts)entries.push('認識不一致 '+conflicts+'件');
    for(const z of ['own','opp'])if(crestObs[z])entries.push((z==='own'?'自分':'相手')+'クレスト '+(crestObs[z].complete?crestObs[z].items.length+'候補':'未判定'));
    if(missing.length)entries.push('場の数値未判定 '+missing.length+'件')
    $('capSummary').textContent=['数値 '+selected+'件',...entries,...(unknown?['カード未指定 '+unknown+'枚']:[])].join('　')
    if(opening())$('capSummary').textContent=(['先攻','後攻'][seat]||'先後を選択')+'　初手 '+(4-unknown)+' / 4 枚　交換パターン 16通り'
    $('capApply').disabled=!ready||!!unknown||!(selected||changes.length)||(opening()&&seat===null)
  }
  $('capTabs').onclick=e=>{
    const next=e.target.closest('[data-tab]')?.dataset.tab
    if(!next)return
    tab=next;active=zoneFields()[0]?.id
    renderPanel(true)
  }
  const panel=$('capEditor')
  panel.onclick=e=>{
    const b=e.target.closest('button')
    if(!b||mode==='log'||mode==='scroll')return
    if(b.dataset.pick){
      const id=Number(b.dataset.hit),f=fieldBy(b.dataset.pick)
      if(!f||!cardValid(f.z,id))return
      const input=b.closest('.slot').querySelector('[data-card]')
      input.value=cardName(id)
      input.dispatchEvent(new Event('input',{bubbles:true}))
      input.dispatchEvent(new Event('change',{bubbles:true}))
      return
    }
    if(b.id==='copyTurns'){
      for(const i of [0,1]){
        const n=edits['n'+i+'maxpp']?.value
        if(Number.isInteger(n)&&n>=1-i&&n<=10)edits['n'+i+'turn']={value:n,source:'候補'}
      }
      renderPanel()
      msg('最大PPから仮入力しました。PPブーストや10ターン以降は修正してください。')
    }
    if(b.dataset.target){active=b.dataset.target;paint()}
    if(b.dataset.remove){
      invalidateTurnEstimate(b.dataset.remove)
      active=b.dataset.remove;delete layout.boxes[active];delete rects[active];delete edits[active]
      save();renderPanel()
    }
  }
  function invalidateTurnEstimate(key){
    if(/^n[01]maxpp$/.test(key)){
      for(const id of ['n0turn','n1turn'])if(edits[id]?.estimated){
        delete edits[id]
        const input=panel.querySelector('[data-number="'+id+'"]')
        if(input){input.value='';input.classList.remove('guess');input.previousElementSibling.textContent=''}
        $('capNote').textContent='最大PPが変更されました。両者のターンを確認してください。'
      }
    }
  }
  panel.oninput=e=>{
    const el=e.target, a=el.dataset
    if(a.number){
      invalidateTurnEstimate(a.number)
      edits[a.number]={value:el.value===''?null:Number(el.value),source:''}
      el.classList.remove('guess');el.previousElementSibling.textContent='';summary()
    }
    if(a.card){
      const txt=el.value.trim()
      const hits=txt?Object.keys(meta.cards).map(Number).filter(i=>cardValid(tab,i)&&
        (cardName(i)===txt||meta.cards[i][0]===txt||String(i)===txt)):[]
      const alias=PortalMatch.resolve(txt)
      const id=hits.length===1?hits[0]:alias&&cardValid(tab,alias)?alias:null
      edits[a.card]={value:id,text:el.value,source:id?'指定済':'未指定',teach:!!id}
      el.classList.remove('guess')
      el.closest('.slot').querySelector('.status').textContent=edits[a.card].source
      summary()
    }
    if(a.flag&&edits[a.slot]){
      const e=edits[a.slot]
      e[a.flag]=el.checked;(e.manualFlags??=[]).push(a.flag)
      const note=el.closest('.skillFlags')?.nextElementSibling
      if(note){
        const todo=['fresh','spent','evo'].map((k,i)=>e[k]==null?['登場','攻撃','進化'][i]:'').filter(Boolean)
        note.textContent='手動修正'+(todo.length?' ／ 未判定 '+todo.join('・'):'')
      }
      summary()
    }
    if(a.evo&&edits[a.evo]){
      const e=edits[a.evo];
      e.manualFlags=(e.manualFlags||[]).filter(k=>k!=='evo');
      if(el.value==='')delete e.evo;
      else{e.evo=+el.value;e.manualFlags.push('evo')}
    }
  }
  panel.onchange=e=>{
    const el=e.target
    if(el.dataset.number?.endsWith('_cost')&&WBCardSearch.getMode()==='fusion'){
      const f=fieldBy(el.dataset.number.slice(0,-5)),box=el.closest('.slot')?.querySelector('details.nearCards');
      if(f&&box)box.outerHTML=alternatives(f,edits[f.id]||{});
    }
    if(el.id==='capSeat'){
      seat=el.value===''?null:+el.value;summary()
    }else if(el.id==='capCount'){
      const n=el.value===''?null:+el.value
      if(tab!=='hand'){
        teachEmpty[tab]=n===0&&!!groundNow[tab]
        autoEmpty=autoEmpty.filter(z=>z!==tab)
      }
      audit18.countChanged(tab)
      counts[tab]=n
      if(n)layout.counts[tab]=n
      else delete layout.counts[tab]
      fields=allFields()
      for(const f of zoneFields().filter(f=>f.card))if(!edits[f.id])read(f)
      fields=allFields()
      for(const f of zoneFields().filter(f=>!f.card))if(!edits[f.id])read(f)
      active=n?'row':null;save();renderPanel(true)
    }else if(el.dataset.card){
      // Keep other card inputs in the DOM when focus changes.
      const f=fieldBy(el.dataset.card)
      if(!f)return
      fields=allFields()
      const card=edits[f.id]
      if(card?.value)delete card.text
      if(card?.value){
        for(const g of slotFields(f.z,f.i).slice(1))if(!edits[g.id])read(g)
      }
      const current=el.closest('.slot')
      if(current){
        const holder=document.createElement('div')
        holder.innerHTML=slot(f.z,f.i)
        const fresh=holder.firstElementChild
        for(const child of fresh.querySelectorAll('[data-crop]')){
          child.append(cv.crop(image,rects[child.dataset.crop],84))
        }
        current.replaceWith(fresh)
        paint();summary()
      }
    }
  }
  function num(f){
    const value=edits[f.id]?.value
    if(value==null)return null
    if(!Number.isInteger(value)||value<f.min||value>f.max)
      throw Error(f.title+' は '+f.min+'〜'+f.max+' の整数にしてください。')
    return value
  }
  function apply(automatic=false,comparison=false){
    if(mode==='scroll'){
      pauseWatch()
      if(ScrollCapture.apply()){close();render()}
      return
    }
    if(mode==='log'){
      if(BattleLog.apply()){close();render()}
      return
    }
    let next=opening()?blank():structuredClone(d);const examples=[], evidence={};
    if(opening()){
      if(seat===null)throw Error('先攻か後攻を選択してください。')
      next.mulligan=true;next.seat=seat;evidence.seat=automatic?'estimated':'confirmed';evidence.mulligan=automatic?'estimated':'confirmed'
      next.players[0].extra=seat===1;next.players[1].extra=seat===0
      if(d.deck)next.deck=d.deck
    }else if(d.mulligan){
      if(counts.hand==null)throw Error('交換後の手札の枚数と名前を指定してください。')
      next.mulligan=false;evidence.mulligan=automatic?'estimated':'confirmed'
    }
    if(!opening())evidence.mulligan=automatic?'estimated':'confirmed';
    let handOrBoard=false
    for(const f of basics){
      const value=num(f)
      if(value!=null){next.players[f.seat][f.key]=value;evidence['players.'+f.seat+'.'+f.key]=!automatic&&edits[f.id]?.source===''&&!edits[f.id]?.estimated?'confirmed':'estimated'}
    }
    if(mode==='battle'&&WBScreen.activeSide(image)==='own'){
      const turn=next.players[0].turn;
      const used=edits.turnEvo13?.value;
      if(used!=null||turn!==d.players[0].turn||d.mulligan){
        next.players[0].evolved=used===true;
        if(used!=null)evidence['players.0.evolved']='estimated';
      }
    }
    for(const p of next.players)if(p.hp>p.max_hp)
      throw Error('体力が最大体力を超えています。最大体力は元の入力画面で変更できます。')
    for(const z of zones){
      if(counts[z]==null)continue
      handOrBoard=true
      const items=[],path=z==='hand'?'hand':'players.'+(z==='own'?0:1)+'.board';evidence[path]='estimated'
      for(let i=0;i<counts[z];i++){
        const [f,...nums]=slotFields(z,i)
        const e=edits[f.id],id=e?.value
        if(!id||!cardValid(z,id))throw Error(f.title+' の名前を選択してください。')
        add(items,z==='hand'?'hand':'board',id)
        const item=items.at(-1),prefix=path+'.'+i;evidence[prefix+'.id']=!automatic&&e.teach?'confirmed':'estimated'
        for(const g of nums){
          const value=num(g)
          if(value!=null){item[g.key]=value;evidence[prefix+'.'+g.key]=!automatic&&!edits[g.id]?.estimated&&edits[g.id]?.source===''?'confirmed':'estimated'}
        }
        if(z!=='hand'&&!('count' in item)){
          Object.assign(item,{spent:!!e.spent,attacks:e.spent?1:0,fresh:!!e.fresh,evo:e.evo||0,
            granted_ward:!!e.granted_ward,bane:!!e.bane})
          for(const k of ['spent','fresh','evo','granted_ward','bane'])if(e[k]!=null)evidence[prefix+'.'+k]=!automatic&&e.manualFlags?.includes(k)?'confirmed':'estimated'
          if(e.spent!=null)evidence[prefix+'.attacks']='estimated'
          // Do not copy last turn's attack lock or summoning sickness into this turn.
          if(automatic&&z==='own'&&WBScreen.activeSide(image)==='own'&&
             (next.players[0].turn!==d.players[0].turn||(!livePaused&&turnChanged13))){
            if(e.spent==null)evidence[prefix+'.spent']=evidence[prefix+'.attacks']='estimated';
            if(e.fresh==null)evidence[prefix+'.fresh']='unknown';
          }
          if(item.evo&&nums.some(g=>num(g)==null))throw Error(f.title+' の進化後の攻撃力と体力を入力してください。')
        }
        if(!automatic&&e.teach&&rects[f.id]){
          examples.push([id,cv.signature(cv.crop(image,rects[f.id])),kindOf(z)])
        }
      }
      if(z==='hand')next.hand=items
      else next.players[z==='own'?0:1].board=items
    }
    if(mode==='battle')for(const z of ['own','opp']){
      const obs=crestObs[z],idx=z==='own'?0:1;
      if(obs?.complete&&obs.items.every(c=>meta.crests[c.id])){
        next.players[idx].crests=structuredClone(obs.items);
        // Even complete image matches remain estimated, not confirmed.
        evidence['players.'+idx+'.crests']='estimated';
      }
    }
    if(next.mulligan&&next.hand.length!==4)throw Error('マリガン時の手札は4枚です。')
    if(next.stop||handOrBoard||basics.some(f=>f.key==='deck_size'&&num(f)!=null)){
      delete next.stop
      for(const p of next.players)delete p._deck
      if(handOrBoard)next.draws=[]
    }
    const continuity15=automatic&&!livePaused&&mode==='battle'&&handBase14===d&&performance.now()-handAt14<=6000&&
      WBScreen.activeSide(image)==='own'&&next.players[0].turn===d.players[0].turn;
    const board15={};
    if(continuity15)for(const [i,z] of ['own','opp'].entries()){
      const path='players.'+i+'.board',row=next.players[i].board;
      if(counts[z]!==row.length||!row.every((o,j)=>{
        const e=edits[slotId(z,j)];
        return e?.value===o.id&&!e.conflict&&!e.estimated;
      }))continue;
      const signature=(o,j,prior)=>{
        const r={id:o.id,unit:!('count' in o)};
        for(const k of ['atk','hp','count','evo']){
          const field=path+'.'+j+'.'+k;
          const status=prior?d._sync?.fields[field]?.status:evidence[field];
          if(['confirmed','estimated'].includes(status))r[k]=o[k];
        }
        return r;
      };
      board15[path]=WBLive.board15(d.players[i].board.map((o,j)=>signature(o,j,true)),
                                 row.map((o,j)=>signature(o,j,false)));
    }
    const link14=continuity15&&counts.hand===next.hand.length&&next.hand.every((h,i)=>{
        const k=slotId('hand',i);
        return [k,k+'_cost'].every(key=>edits[key]?.value!=null&&!edits[key].estimated&&!edits[key].conflict);
      });
    next=WBState.capture(d,next,evidence,{reset:opening(),unobservedGap:!opening(),
      board15,hand14:link14?WBLive.hand14(d.hand,next.hand):null});
    if(comparison)return next;
    next=WBHistory.observe(d,next,evidence,{reset:opening(),side:opening()?null:WBScreen.activeSide(image),at:liveKind==='video'?video.currentTime*1000:Date.now()});
    const rows=basics.filter(f=>num(f)!=null).map(f=>f.title+' '+num(f))
    const inferred22=fields.filter(f=>edits[f.id]?.simulation22);
    if(inferred22.length)rows.unshift('Rev22の推定を含みます。'+inferred22.map(f=>f.title).join('、'));
    if(edits.n0turn?.estimated||edits.n1turn?.estimated)
      rows.unshift('最大PPからの推定を含みます。自分'+next.players[0].turn+'・相手'+next.players[1].turn+'ターンで正しいか確認してください。')
    if(mode==='battle')for(const z of ['own','opp'])if(crestObs[z]?.complete)
      rows.push((z==='own'?'自分':'相手')+' クレスト候補：'+(crestObs[z].items.map(c=>meta.crests[c.id]).join('、')||'なし'));
    if(mode==='battle'&&num(fieldBy('n0turn'))==null)rows.unshift('自分のターンは現在の入力値（'+next.players[0].turn+'）のままです。')
    for(const z of zones)if(counts[z]!=null){
      const items=z==='hand'?next.hand:next.players[z==='own'?0:1].board
      rows.push(tabs[z]+'　'+(items.map(o=>meta.cards[o.id][0]+('spent' in o?' '+o.atk+'/'+o.hp:o.count!=null?' 残り'+o.count:'')).join('、')||'空にする'))
    }
    const missing=missingBoardStats()
    if(missing.length)rows.unshift('場の数値が未入力です。既知の候補は保持し、未確認として扱います。\n'+missing.map(f=>f.title).join('、'))
    const unknownFlags=fields.filter(f=>f.card&&f.z!=='hand'&&edits[f.id]?.seen&&
      (edits[f.id].fresh==null||edits[f.id].spent==null)).map(f=>f.title)
    if(unknownFlags.length)rows.unshift('登場・攻撃の未判定は確定扱いしません。'+unknownFlags.join('、'))
    if(Object.values(teachEmpty).some(Boolean))rows.unshift('手動で0枚を選んだ列を、今後の空の場の見本に登録します。')
    if(autoEmpty.length)rows.unshift('空の場を検出したため消去します。'+autoEmpty.map(z=>tabs[z]).join('・'))
    const note=opening()?'新規対戦として'+(seat?'後攻':'先攻')+'で初手4枚を評価します。前の盤面と履歴はリセットされます。':
      '選択した列を更新し、未観測の属性は保持候補または未確認として管理します。'+(handOrBoard?'仮ドロー指定は解除します。':'')+
      (d.mulligan?'マリガンを解除します。':'')+
      (counts.own?'\n今ターン登場・攻撃済・進化状態を確認してください。':'')
    if(hintText())rows.unshift(hintText());
    if(!automatic&&!confirm(rows.join('\n')+'\n\n'+note+
        (examples.length?'\n絵柄の特徴をこのブラウザに登録します。':'')+'\n盤面に反映しますか？'))return
    for(const [id,sig,kind] of examples){
      db.examples=db.examples.filter(e=>!(e[2]===kind&&e[1].every((v,i)=>v===sig[i])))
      db.examples.push([id,sig,kind])
    }
    db.examples=db.examples.slice(-600)
    if(!automatic){
      // Only manually corrected values from a user-approved frame become
      // training candidates. Do not silently fit from predictions.
      db.corrections??=[];
      for(const f of fields){
        const e=edits[f.id],r=rects[f.id];
        if(!r||!e||e.value==null)continue;
        if(f.card&&!e.teach||!f.card&&e.source!=='')continue;
        const crop=cv.crop(image,r);
        const family=f.card?kindOf(f.z):f.z==='hand'?'hand_cost':f.z?'badge_'+f.key:f.id;
        const feature=f.card?cv.signature(crop):WBPhase3.gray(crop);
        const item={kind:f.card?'card':'number',family,value:e.value,feature,field:f.id,rect:r.slice(),width:image.width,height:image.height,at:Date.now(),source:'manual'};
        db.corrections.push(item);
      }
      // Preserve manual ability/evolution corrections even if the card ID
      // itself was not edited. This is a labeled candidate, not auto-training.
      for(const f of fields.filter(f=>f.card&&f.z!=='hand')){
        const e=edits[f.id],r=rects[f.id];
        if(!r||!e?.manualFlags?.length)continue;
        const box=[r[0]-r[2]*.25,r[1]-r[3]*.55,r[2]*1.5,r[3]*2.15];
        if(box[0]<0||box[1]<0||box[0]+box[2]>1||box[1]+box[3]>1)continue;
        const feature=WBPhase3.desc(cv.crop(image,box),16,18);
        for(const flag of new Set(e.manualFlags)){
          if(!['fresh','spent','evo','granted_ward','bane'].includes(flag)||e[flag]==null)continue;
          db.corrections.push({kind:'flag',family:flag,value:e[flag],feature,field:f.id,rect:box,
            width:image.width,height:image.height,at:Date.now(),source:'manual'});
        }
      }
      db.corrections=db.corrections.slice(-600);
    }
    if(mode==='battle'){
      const snap=correctedSnapshot()
      if(snap)accepted.set(next,snap)
      for(const z of ['own','opp'])if(!automatic&&teachEmpty[z]&&counts[z]===0&&groundNow[z]){
        db.ground??={};db.ground[z]=groundNow[z]
      }
    }
    if(!automatic)save()
    undoStack.push({state:structuredClone(d),example,text:opening()?'マリガン入力': '画面入力  ／  攻撃可否・融合・ブースト・付与能力を確認してください'});if(undoStack.length>100)undoStack.shift()
    if(opening()){video17=null;v8clear();window.WBReview?.reset();oppTracker.reset();oppLogDraft=null;$('oppLogDraft').disabled=true;$('oppLogText').value='';$('oppLogResult').textContent='';oppUIKey='';oppUI();}
    d=next;example=false;latest=null
    if(d._sync&&$('allowPreview').checked&&mode==='battle'&&WBScreen.activeSide(image)==='own')d._sync.reference=true;
    if(automatic)return true
    audit18.approve(image,allFields(),edits,rects,counts)
    $('previewInfo').textContent=hintText();
    if(!liveKind){liveBlocked=false;liveReason='手動取得済み'}else if(opening()){liveOpening=true;liveSeenBattle=false;liveAcceptedKey=observationKey('opening')}
    if(liveKind&&livePaused&&mode==='battle'&&WBScreen.activeSide(image)==='own'){
      liveBlocked=false;liveSide='own';liveReason='手動反映した静止画（再開まで固定）';liveUI(liveReason);
    }
    close();render();return true
  }

  // Phase 2. Source acquisition is separate from recognition and state confirmation.
  // No frame is uploaded, no estimated image reading is promoted to confirmed.
  let liveKind=null,livePaused=false,liveBlocked=false,liveReason='',liveEpoch=0,liveHandle=null,liveTimer=null,
      liveWatchdog=null,liveURL=null,liveOpening=false,liveSeenBattle=false,liveSide=null,liveSeq=0,liveLastProbe=0,liveLastEventProbe=0,liveLastSample=0,liveSourceTime=null,liveAcceptedKey=null,liveAcceptedRevision=-1,liveOutsideAt=null,liveSnapshots=[],liveShape=null,
      liveStats={frames:0,probes:0,commits:0,rejected:0,merged:0,agreed:0,disagreed:0},gate=new WBLive.Gate({profile:"simple"}),regionWindows=new WBLive.RegionWindows(),regionStatus={},liveBusy=false;
  const eventTracker=new WBEvents.Tracker();
   const oppTracker=new WBOppHistory.Tracker();
   let video17=null;
   const oppThumb=document.createElement('canvas');oppThumb.width=480;oppThumb.height=270;
   const oppCtx=oppThumb.getContext('2d',{willReadFrequently:true});
   let oppLastRead=-Infinity,oppLogDraft=null,oppUIKey='',oppBoardLast=-Infinity;
   function oppUI(){
     const q=oppTracker.export(),t=q.turns.at(-1);
     const key=JSON.stringify([q.turns.length,q.stats.events,q.stats.gaps,t?.events]);if(key===oppUIKey)return;oppUIKey=key;
     $('oppHistoryStatus').textContent=`相手ターン候補 ${q.turns.length} / カード表示候補 ${q.stats.events} / ID未判定 ${q.stats.unknownID} / 欠落 ${q.stats.gaps}`;
     $('oppHistoryRows').textContent=t?t.events.map(e=>`${e.ordinal+1}. ${e.id?(PortalIndex.cards[e.id]?.[0]||e.id):'未判定'} / PP ${e.ppBefore??'?'}→${e.ppAfter??'?'}（差 ${e.netPP??'?'}） / 形態候補 ${WBLog6.formCandidates(e.id,WBLogMeta,e).map(c=>c.form+'('+c.printedPP+'参考PP)').join(', ')||'不明'} / 実消費PP未確認`).join('\\n'):'';
   }

   let asyncBoardWorker=null,asyncBoardQueue=null,asyncBoardStats=null,asyncBoardFailed=false;
   function resetAsyncBoard(reason,clear=false){
     if(asyncBoardQueue){
       if(asyncBoardQueue.inspect().pending)eventTracker.gap('async_cancel_'+reason);
       asyncBoardQueue.invalidate(reason,false);
       const q=asyncBoardQueue.inspect();asyncBoardStats=mergeAsyncStats(asyncBoardStats,q);
     }
     asyncBoardWorker?.terminate();asyncBoardWorker=null;asyncBoardQueue=null;
     if(clear){asyncBoardStats=null;asyncBoardFailed=false;}
   }
   function mergeAsyncStats(a,b){
     const out={...a,...b};for(const k of ['submitted','completed','dropped','stale','errors','workerMs'])out[k]=(a?.[k]??0)+(b?.[k]??0);
     out.highWater=Math.max(a?.highWater??0,b?.highWater??0);out.pending=b?.pending??0;return out;
   }
   function asyncBoardStatus(){
     return {...mergeAsyncStats(asyncBoardStats,asyncBoardQueue?.inspect()),failed:asyncBoardFailed};
   }
   const asyncBoardMode=()=>['async','async-fast'].includes($('oppBoardStrategy').value);
   function boardSettings(){
     return {db:{examples:db.examples,ground:db.ground},allowed:Object.keys(meta.cards).map(Number).filter(id=>cardValid('own',id)),
       patch:WBCardSearch.getMode()==='patch',position:WBPosition.mode(),phase3:WBPhase3.enabled.value,geometry:WBPhase3.geometryEnabled.value};
   }
   function submitAsyncBoard(at,frameId,regions){
     if(asyncBoardFailed)return;
     try{
       if(!asyncBoardWorker){
         if(typeof Worker==='undefined'||typeof OffscreenCanvas==='undefined')throw Error('Worker unsupported');
         const worker=new Worker('/vision7_worker.js');
         const queue=new WBFrameQueue.Queue({
           send:m=>worker.postMessage(m,[m.pixels]),
           gap:reason=>{eventTracker.gap(reason);eventUI()},
           result:(r,m)=>{
             if(m.epoch!==liveEpoch||liveSide!=='opp'||!liveKind||livePaused||document.hidden||dialog.open||!$('oppHistoryEnable').checked||!$('oppBoardProbe').checked||!asyncBoardMode()){
               eventTracker.gap('async_stale_context');return;
             }
             if(r.snapshot)eventTracker.push(r.snapshot,m.at,m.frameId,m.regions);
             else eventTracker.gap('nonbattle_or_occluded',m.at);
             eventUI();
           }
         });
         asyncBoardWorker=worker;asyncBoardQueue=queue;
         worker.onmessage=e=>{if(asyncBoardWorker===worker)queue.receive(e.data)};
         worker.onerror=e=>{if(asyncBoardWorker===worker){queue.fail('async_worker_failure');resetAsyncBoard('worker_failure');asyncBoardFailed=true;$('oppAsyncStatus').textContent='Worker停止：盤面追加認識は停止しました';}e.preventDefault()};
       }
       const w=liveWidth(),h=liveHeight();if(w*h>2073600)return;
       const c=document.createElement('canvas');c.width=w;c.height=h;
       const g=c.getContext('2d',{willReadFrequently:true});g.drawImage(liveImage(),0,0);
       const pixels=g.getImageData(0,0,w,h).data.buffer;
       const settings=boardSettings();
       asyncBoardQueue.enqueue({type:'board',epoch:liveEpoch,at,frameId,regions:structuredClone(regions),w,h,pixels,settings});
     }catch(e){resetAsyncBoard('async_submit_error');asyncBoardFailed=true;eventTracker.gap('async_submit_error',at);$('oppAsyncStatus').textContent='Worker利用不可：追加認識を停止';}
   }
   $('oppBoardStrategy').onchange=$('oppBoardProbe').onchange=()=>{resetAsyncBoard('board_mode_changed',true);eventTracker.gap('board_mode_changed');oppBoardLast=-Infinity;};
   function oppGap(reason,at=null){resetAsyncBoard(reason);oppBoardLast=-Infinity;oppTracker.gap(reason,at);oppLastRead=-Infinity;oppUI()}
   function offerHistory(t){
     video17={key:t.key,epoch:liveEpoch,turn:null};
     const box=$('r12history');box.replaceChildren();
     if(!t?.events.length){box.textContent='相手プレイ検出0件。無行動の確認は別途必要です。';return}
     const {rows,warnings}=WB12.draft(t,WBLog6,WBLogMeta);
     const button=document.createElement('button');
     button.textContent='直前の映像候補を履歴欄へ　'+rows.length+'件';
     const source=liveEpoch;
     button.onclick=()=>{
      if(liveEpoch!==source||oppTracker.current||oppTracker.turns.at(-1)?.key!==t.key){box.textContent='古い候補です。再取得してください。';return}
      if($('p4history').value.trim()&&!confirm('現在の履歴下書きを置き換えますか？'))return;
      $('p4history').value=JSON.stringify(rows,null,2);
      $('p4result').textContent='PPは前後差の推定です。形態・実消費PP・順序と欠落を確認してください。';
     };
     box.append(button,document.createTextNode(' 形態とPPは推定。'+warnings.join('、')));
   }
   function oppProbe(at,frameId,side){
     if(!$('oppHistoryEnable').checked)return false;
     if(side!=='opp'){if(asyncBoardWorker)resetAsyncBoard('side_changed');const finished=side==='own'&&oppTracker.current;oppTracker.push({at,frame:frameId,side});if(finished&&finished.endsObserved)offerHistory(finished);oppLastRead=-Infinity;oppUI();return false}
     oppCtx.drawImage(liveImage(),0,0,480,270);
     const r=WBOppHistory.locate(oppCtx.getImageData(0,0,480,270).data,480,270);
     let id=null,pp=null;
     // Rank only a detected popup. Use a full-resolution snapshot rather than
     // the downsampled geometry image. Each observation uses its own frame.
     if(r){
       if(at-oppLastRead>=80){const c=document.createElement('canvas');c.width=liveWidth();c.height=liveHeight();c.getContext('2d').drawImage(liveImage(),0,0);id=WBOppHistory.recognize(c,r).id;oppLastRead=at}
     }else{pp=WBOppHistory.readPP(liveImage());oppLastRead=-Infinity}
     oppTracker.push({at,frame:frameId,side,popup:!!r,id,rect:r?.art,pp});oppUI();return !!r
   }
   $('oppHistoryEnable').onchange=()=>{$('r12history').replaceChildren();oppGap('mode_changed')};
   $('oppHistoryExport').onclick=()=>downloadAudit('wb-opponent-history-evidence.json',oppTracker.export());
   $('oppHistoryDraft').onclick=()=>{
     const t=oppTracker.export().turns.at(-1);
     if(!t?.events.length)return;
     $('p4history').value=JSON.stringify(t.events.map(e=>({id:e.id,form:null,pp:null})),null,2);
     $('p4result').textContent='映像候補：実消費PP・形態・欠落行・順序を対戦ログで確認し、全件確認後に反映してください。';
   };
   $('oppLogText').oninput=$('oppLogReverse').onchange=()=>{oppLogDraft=null;$('oppLogDraft').disabled=true;};
   $('oppLogCompare').onclick=()=>{try{
     const text=$('oppLogText').value;if(text.length>20000)throw Error('ログが長すぎます');
     const parsed=BattleLog.parse(text,'last',$('oppLogReverse').checked);
     const t=oppTracker.export().turns.at(-1),r=WBLog6.reconcile(t,parsed,WBLogMeta);
     oppLogDraft=r.draft&&r.draft.length?r.draft:null;$('oppLogDraft').disabled=!oppLogDraft;
     $('oppLogResult').textContent=JSON.stringify(r,null,2);
   }catch(e){oppLogDraft=null;$('oppLogDraft').disabled=true;$('oppLogResult').textContent=e.message}};
   $('oppLogDraft').onclick=()=>{if(oppLogDraft){$('p4history').value=JSON.stringify(oppLogDraft,null,2);$('p4result').textContent='ログ候補：未取得行、順序、形態と実消費PPを確認してください。';}};
   window.WBOppHistoryCapture={export:()=>oppTracker.export(),previous17:state=>{
     const t=oppTracker.export().turns.at(-1);
     return video17&&t&&t.key===video17.key&&!oppTracker.current&&!!liveKind&&
       state.players[1].turn===video17.turn?t:null;
   },historyUpdated17:(before,after)=>{
     if(handBase14===before&&d===after)handBase14=after;
     cancel16();
   
   }};

  function eventUI(){
    const q=eventTracker.export(),names={play_draw_candidate:'プレイとドローの複合候補',turn_transition:'手番変化',hand_change:'手札変化',board_change:'盤面変化',play_or_summon:'プレイ／召喚候補',draw_generate_or_bounce:'ドロー／生成／バウンス候補',play_fuse_or_discard:'プレイ／融合／手札消失候補',summon_or_transform:'召喚／変身候補',destroy_banish_bounce_or_transform:'破壊／消滅／バウンス／変身候補',evolution_change:'進化状態変化',attack_visual_candidate:'攻撃の発光・体力差候補',attack_or_spent_change:'攻撃済み変化',unit_stat_change:'能力値変化',leader_hp_change:'リーダーHP変化',crest_change:'クレスト変化'};
    $('eventStatus').textContent=`自動イベント候補 ${q.stats.changes}件（未確定） / 観測照合 ${q.stats.matched}回 / エンジン照合 ${q.stats.engineAttempts}回`;
    const text=q.records.slice(-4).map(r=>(r.gap?'[観測欠落あり] ':'')+(r.events.map(e=>names[e.kind]||e.kind).join(" / ")||r.changes.map(c=>c.path).join(", ")));
    if(q.engine.length){const e=q.engine.at(-1);text.push('照合 '+e.event+'：'+(e.result?.matches?.map(x=>JSON.stringify(x.action)).join(' / ')||e.result?.reason||e.error||'候補なし'))}
    $('eventRecent').textContent=text.join("\\n");
  }
  let measurements=[];
  function measure(type,detail={}){
    if(!liveKind)return;
    const at=liveKind==='video'?video.currentTime*1000:performance.now();
    measurements.push({at:Math.round(at),type,...detail});
    if(measurements.length>10000)measurements.shift();
  }
  function measureVision(snap){
    if(snap?.side!=='own')return;
    measure('vision',{session:liveEpoch,seenAt:performance.now(),image:WBEvents.fieldPaths(WBEvents.read(snap)),temporal:WBEvents.fieldPaths(eventTracker.stableNow),
      unsupported:Object.values(snap.edits||{}).filter(e=>e?.observedId!=null).map(e=>e.observedId)});
  }
  window.WBMeasure10=measure;
  document.addEventListener('change',ev=>{
    if(ev.isTrusted&&ev.target.closest('#edit,#syncPanel,#scan'))measure('manual_change');
  });
  document.addEventListener('click',ev=>{
    if(ev.isTrusted&&ev.target.closest('#syncConfirm,#syncResolve'))measure('manual_confirm');
  },true);
  $('eventExport').onclick=()=>downloadAudit("wb-event-candidates.json",{...eventTracker.export(),measurements,liveStats});
  const thumb=document.createElement('canvas');thumb.width=160;thumb.height=90;
  const thumbCtx=thumb.getContext('2d',{willReadFrequently:true});
  function liveUI(text){
    $('repairPreview').disabled=$('freezePreview').disabled=!liveKind||livePaused;
    $('liveStatus').textContent='連続取得：'+text;
    $('liveMetrics').textContent=liveKind?`取得 ${liveStats.frames} / 詳細認識 ${liveStats.probes} / 更新 ${liveStats.commits}（補完 ${liveStats.merged}） / 比較一致 ${liveStats.agreed}・不一致 ${liveStats.disagreed} / 保留 ${liveStats.rejected}`+(liveKind==='native'?` / 取得欠落 ${nativeMissed}`:'')+(WBConstraints8.getMode()!=='off'?` / 制約矛盾 ${constraintReport.issues.length}`:''):'';
    $('livePause').disabled=!liveKind||(liveKind==='native'&&!nativeToken&&!livePaused);$('livePause').textContent=livePaused?'再開':'一時停止';$('liveStop').disabled=!liveKind;
  }
  function blockLive(reason){if(liveReason!==reason)measure('blocked',{reason});const changed=!liveBlocked||liveReason!==reason;liveBlocked=true;liveReason=reason;if(changed)update();liveUI(reason)}
  function stopCallbacks(){if(liveHandle!==null)video.cancelVideoFrameCallback?.(liveHandle);liveHandle=null;clearInterval(liveTimer);clearTimeout(liveTimer);liveTimer=null;clearInterval(liveWatchdog);liveWatchdog=null}
  function endLive(reason='切断'){
    retry19.reset();$('status19').textContent='';
    cancel16();reset14();window13.reset();evo13.reset();++request13;opponentFrames13=0;turnChanged13=false;
    $('merge13').textContent='';$('previewInfo').textContent='';
    window.WBHybrid?.stop('映像切断：再同期してください',false);
    eventTracker.gap(reason);eventUI();oppGap(reason);
    if(liveKind&&d._sync?.mode==='observed')WBHistory.gap(d,reason);
    ++liveEpoch;stopCallbacks();nativeRelease();liveBusy=false;livePaused=false;
    if(liveKind){liveKind=null;video.pause();if(stream)stop();video.removeAttribute('src');video.load();if(liveURL)URL.revokeObjectURL(liveURL);liveURL=null;liveSnapshots=[];gate.invalidate('disconnected');regionWindows.reset();numericCache.reset();regionStatus={};blockLive(reason+'：手動入力または再接続が必要')}
    liveUI(liveReason||reason);
  }
  function pauseLive(reason='一時停止'){
    retry19.reset();$('status19').textContent='';
    window.WBHybrid?.stop('映像一時停止：再同期してください',false);
    eventTracker.gap(reason);eventUI();oppGap(reason);
    if(liveKind&&d._sync?.mode==='observed')WBHistory.gap(d,reason);
    if(!liveKind)return;++liveEpoch;stopCallbacks();nativeRelease();livePaused=true;gate.invalidate('paused');regionWindows.reset();numericCache.reset();regionStatus={};if(liveKind==='video')video.pause();blockLive(reason);
  }
  function observationKey(type){
    // Include undefined/unknown markers, zone counts, ordered IDs and all read values.
    // Exclude ranked alternatives, learned templates and geometry jitter.
    return JSON.stringify([type,seat,WBScreen.activeSide(image),edits.turnEvo13?.value??null,zones.map(z=>counts[z]??null),
      fields.map(f=>[f.id,edits[f.id]?.early?['early',edits[f.id].value]:edits[f.id]?.estimated&&!edits[f.id]?.merged13&&!edits[f.id]?.retry19?null:edits[f.id]?.value??null,...(f.card?tracked.map(k=>edits[f.id]?.[k]??null):[])]),
       ['own','opp'].map(z=>crestObs[z]?.complete?crestObs[z].items:null)]);
  }
  function hintText(){
    return fields.filter(f=>edits[f.id]?.early&&edits[f.id].estimated).map(f=>f.title+' '+edits[f.id].value+'（推定）').join('、');
  }
  function liveAssessment(scene){
    return WBLive.assessLive({mode:scene.scene,side:scene.side,seat,counts,fields,edits,
      constraints:constraintReport,guard:WBConstraints8.getMode()==='guard'});
  }
  function missingSummary(check){
    const reasons=check.missing.map(v=>v.title+'（'+v.reason+'）');
    if(handEvidence!=null&&counts.hand==null)reasons.unshift('手札表示 '+handEvidence+'枚、位置を要確認');
    if(mode==='battle'&&counts.hand!==0&&(!counts.hand||!rects[slotId('hand',0)]))
      reasons.unshift('手札を中央に展開してください');
    return '反映保留 '+reasons.length+'件：'+reasons.slice(0,4).join('、')+(reasons.length>4?' ほか'+(reasons.length-4)+'件':'');
  }
  // Rev5: board-only probe. Reuse established position/card readers, not the
  // hand/HUD/number OCR or the normal capture editor state. Candidate data only.
  function opponentBoardSnapshot(src,regions){
    return WBAsyncBoard.read(src,regions,boardSettings());
  }
const retry19=new WBRev19.Retry();
$('enable19').onchange=()=>{
  retry19.reset();window13.reset();$('status19').textContent='';
  if(liveKind&&!livePaused){gate.invalidate('rev19');blockLive('再認識設定を変更：安定待ち')}
};
function retryMissing19(f,r,e,parent,patch,deadline){
  const id=f.id,hv=handView[id],w=image.width,h=image.height;
  const tag=JSON.stringify([parent,r,hv?.x,hv?.y,hv?.angle,hv?.sx,hv?.sy,hv?.cols,hv?.compact]);
  const family=f.z==='hand'?'hand_cost':f.z?'badge_'+f.key:id;
  const compatible=v=>!e.ranking20||[e.stage3?.hit,e.stage3?.patch?.hit].every(id=>id==null||id===v);
  const valid=v=>f.card?cardValid(f.z,v)&&compatible(v):v>=f.min&&v<=(['ep','sep'].includes(f.key)?2:f.max);
  const read=(dx,dy)=>{
    if(performance.now()>=deadline){retry19.deferred++;return NaN}
    const box=[r[0]+dx/w,r[1]+dy/h,r[2],r[3]];
    if(box[0]<0||box[1]<0||box[0]+box[2]>1||box[1]+box[3]>1)return null;
    if(!f.card)return WBPhase3.numeric(cv.crop(image,box),family,f.min,f.max);
    if(hv)return PortalMatch.visibleHand(image,{...hv,x:hv.x+dx*1920/w,y:hv.y+dy*1080/h}).hit?.id;
    return PortalMatch.inspect(image,box,kindOf(f.z),id).hit?.id;
  };
  const prior=window13.rows.get(id)?.at(-1)?.value;
  return retry19.attempt(id,e,tag,patch,read,valid,prior);
}
function integrate13(scene,revision,frame,at){
  $('status19').textContent='';
  if(scene?.scene!=='battle'||scene.side!=='own'){window13.reset();retry19.reset();return []}
  const scope=JSON.stringify([liveEpoch,revision,scene.side,image.width,image.height,counts,edits.n0turn?.value,
    WBCardSearch.getMode(),WBNumberSearch.getMode(),WBConstraints8.getMode(),WBPhase3.enabled.value,d.deck]);
  if(!window13.start(scope,frame,at))return [];
  const used=[];
  const retry=$('enable19').checked&&cv.format(image.width,image.height)==='full'&&
    !constraintReport.issues.some(x=>x.hard)&&retry19.start(scope,frame,at);
  if(!retry)retry19.reset();
  const started=performance.now(),deadline=Math.min(at+700,started+85);
  const isDigit=f=>!f.card&&(f.z||/^n[01](hp|pp|maxpp|ep|sep)$/.test(f.id));
  const cardDeadline=fields.some(f=>isDigit(f)&&edits[f.id]?.value==null)
    ?Math.min(deadline,started+55):deadline;
  const ordered=()=>retry?retry19.order(fields):fields;
  function vote(f){
    const id=f.id,r=rects[id],e=edits[id];
    if(!f.card&&!isDigit(f))return;
    const parent=f.z&&!f.card?edits[slotId(f.z,f.i)]?.value:null;
    if(!r||layout.boxes[id]||(f.z&&!f.card&&!parent)){
      window13.rows.delete(id);retry19.rows.delete(id);return;
    }
    const area=cv.crop(image,r,48);
    const patch=cv.average(area,16,16);
    const tag=JSON.stringify([parent,r.map(x=>Math.round(x*1000)),!!handView[id]?.compact]);
    if(window13.rows.get(id)?.[0]?.patch.tag!==tag)window13.rows.delete(id);
    patch.tag=tag;
    let hit=window13.read(id,e,patch);
    if(retry){
      const until=f.card?cardDeadline:deadline;
      if(hit||!e||e.value!=null||e.conflict||e.observedId!=null||e.estimated||e.teach||
         (!f.card&&!WBPhase3.enabled.value))retry19.rows.delete(id);
      else if(performance.now()>=until){retry19.deferred++;retry19.rows.delete(id)}
      else hit=retryMissing19(f,r,e,parent,patch,until);
    }
    if(!hit||(f.card&&!cardValid(f.z,hit.value)))return;
    edits[id]={...e,...hit};used.push(f.title+(hit.retry19?'（再認識）':''));
  }
  for(const f of ordered())if(f.card)vote(f);
  if(used.length){
    fields=allFields();
    for(const f of fields)if(!f.card&&f.z){
      const owner=edits[slotId(f.z,f.i)],old=edits[f.id];
      if(owner?.merged13||owner?.retry19&&old?.value==null&&!old?.conflict)readUncached(f);
    }
  }
  for(const f of ordered())if(!f.card)vote(f);
  if(retry){
    const {tried,used:filled,deferred}=retry19;
    if(tried||deferred)measure('retry19',{tried,filled,deferred,frame,revision});
    $('status19').textContent='　再試行 '+tried+'件 ／ 補完 '+filled+'件'+(deferred?' ／ 見送り '+deferred+'件':'');
  }
  if(used.length){
    const prior=automaticRead;automaticRead=true;
    try{constraintPass()}finally{automaticRead=prior}
    if(WBConstraints8.getMode()==='off')constraintReport=WBConstraints8.apply({scene:mode,fields,edits,counts,cards:meta.cards,prior:null});
  }
  return used;
}
function turn13(){
  // estimateTurns deliberately returns null once that turn has been applied.
  return WBLive.turn13(edits,d.players[0]);
}
function trackEvolution13(scene,at){
  if(scene?.scene!=='battle')return;
  const value=id=>edits[id]?.conflict||edits[id]?.estimated?null:edits[id]?.value;
  const units=Number.isInteger(counts.own)?Array.from({length:counts.own},(_,i)=>{
    const key=slotId('own',i);return [value(key),edits[key]?.evo];
  }):null;
  evo13.observe({side:scene.side,turn:turn13(),ep:value('n0ep'),sep:value('n0sep'),units,at});
}

// Rev16: run after a stable commit. Never let a late result modify another frame.
let generation16=0;
function cancel16(message=''){
  ++generation16;
  $('restore16Status').title='';
  $('restore16Status').textContent=message;
  $('restore16Options').replaceChildren();
  $('restore16Apply').hidden=true;
  $('restore16Apply').onclick=null;
}
$('restore16Enable').onchange=()=>cancel16($('restore16Enable').checked?'次の局面変化を待っています':'行動復元を停止');
function start16(before,after,epoch,revision,key){
  cancel16();
  if(!$('restore16Enable').checked||!before||!after._sync||before.mulligan||after.mulligan||
     before.players.some((p,i)=>p.turn!==after.players[i].turn))return;
  const token=generation16;let ver=after._sync.revision;
  const current=()=>token===generation16&&liveEpoch===epoch&&gate.revision===revision&&
    gate.committed===key&&gate.state==='stable'&&!gate.stale(performance.now())&&liveKind&&
    !livePaused&&!liveBlocked&&!dialog.open&&!document.hidden&&liveSide==='own'&&
    d===after&&d._sync?.mode==='observed'&&d._sync.revision===ver&&!window.WBHybrid?.active()&&
    $('restore16Enable').checked;
  const status=$('restore16Status'),button=$('restore16Apply');
  status.textContent='直前の局面から行動を照合中';
  const data={operation:'recover16',before:WBState.forInference(before),after:WBState.forInference(after)};
  fetch('/phase4',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})
    .then(r=>r.json()).then(result=>{
      if(!current()){if(token===generation16)cancel16('局面変更のため復元を保留');return}
      if(result.error)throw Error(result.error);
      const reasons={blocked:'手番または入力を確認',unchanged:'観測値に変化なし',
        baseline_mismatch:'開始局面を再現できません',incomplete:'探索上限または再生エラー',
        unobservable:'ドロー・乱数などの情報不足',no_match:'一致する手順なし'};
      if(reasons[result.status]){cancel16('行動復元：'+reasons[result.status]);return}
      const op={play:'プレイ',alternative:'別形態',attack:'攻撃',evo:'進化',super:'超進化',fuse:'融合',fusion:'融合',act:'アクト',extra:'追加PP'};
      const label=a=>(op[a[0]]||a[0])+(Number.isInteger(a[1])?' '+(a[1]+1):'')+
        (a[0]==='attack'?(a[2]===-1?'→リーダー':'→相手の場 '+(a[2]+1)):'');
      const actionText=line=>line.map(a=>label(a)+(a[0]==='fuse'?' ← 素材 '+a.slice(2).map(i=>+i+1).join('・'):'')).join(' → ');
      const example=actionText(result.lines[0]);
      const prefix='復元候補 '+result.matches+'通り'+(result.matches>1?'（例）':'　')+example;
      const names16={experiments:'実験体累計',rally:'連携',combo:'プレイ枚数',evolved:'進化権使用',experiment_storm:'実験体の疾走',
        shadows:'墓場',destroyed:'破壊履歴',played_costs:'使用コスト',extra:'追加PP可',attacks:'攻撃回数',fresh:'今ターン登場',
        spent:'攻撃済み',boosts:'スペルブースト',fusion:'融合状態',materials:'融合素材',fusion_turn:'融合ターン',storm:'疾走',
        rush:'突進',drain:'ドレイン',bane:'必殺',granted_ward:'守護付与',barrier:'バリア',faith:'信仰',used:'使用済み'};
      const describe=changes=>changes.map(p=>{
        const parts=p.path.split('.'),k=parts.at(-1),v=p.value;
        const where=parts[0]==='hand'?'手札'+(+parts[1]+1):(parts[1]==='0'?'自分':'相手')+
          (parts[2]==='board'?'の場'+(+parts[3]+1):'');
        const text=typeof v==='boolean'?(v?'あり':'なし'):k==='materials'&&typeof meta!=='undefined'?
          v.map(i=>meta.cards[i]?.[0]||i).join('・'):JSON.stringify(v);
        return where+' '+(names16[k]||k)+' '+text;
      }).join('、');
      const applyChanges=changes=>{
        if(!current()){cancel16('局面変更のため復元を保留');return false}
        const next=WBState.restore16(after,changes,ver);
        if(!next){cancel16('状態変更のため復元を保留');return false}
        d=after=next;handBase14=d;ver=d._sync.revision;
        render();return true;
      };
      const partial=result.status==='partial',common=result.patches;
      if(!['unique','consensus','partial'].includes(result.status))throw Error('復元結果の形式不正');
      if(!partial&&common.length&&!applyChanges(common))return;
      status.textContent=prefix+(partial?' ／ 未観測分岐 '+result.skipped+'件・自動反映なし':
        common.length?' ／ '+common.length+'項目を推定反映':' ／ 追加反映なし');
      status.title=describe(common);
      if(!partial&&common.length)$('restore16Options').textContent=describe(common.slice(0,4))+(common.length>4?' ほか'+(common.length-4)+'件':'');
      const manual=(changes,name)=>{
        if(applyChanges(changes)){
          cancel16(name+' ／ '+changes.length+'項目を推定反映');
          status.title=describe(changes);
        }
      };
      const area=$('restore16Options');
      if(partial&&common.length){
        button.hidden=false;button.textContent='推定値を反映';
        area.textContent=describe(common);
        button.onclick=()=>manual(common,prefix);
      }
      if(result.choices?.some(c=>c.length)){
        const hint=document.createElement('div');
        hint.textContent='実際の操作を選ぶと追加で推定反映します。番号は操作時の左からの位置です。';
        area.append(hint);
        result.choices.forEach((extra,i)=>{
          if(!extra.length)return;
          const b=document.createElement('button'),name=actionText(result.lines[i]);
          b.textContent=name+' を反映';b.title=describe(extra);
          b.onclick=()=>manual(partial?[...common,...extra]:extra,name);
          area.append(b);
        });
      }
    }).catch(err=>{if(token===generation16)cancel16('行動復元を保留：'+err.message)});
}

function compare13(scene,key,epoch,revision){
  const state=apply(true,true);
  state._sync.reference=true;
  const model=+$('model').value,token=++request13;
  const title={hp:'相手の体力',pp:'相手のPP',ep:'相手のEP',sep:'相手のSEP'}[key];
  blockLive(title+'が未判定のため候補を比較中');
  const current=()=>token===request13&&epoch===liveEpoch&&gate.revision===revision&&
    gate.committed===scene.key&&gate.state==='stable'&&liveKind&&!livePaused&&!dialog.open&&
    !document.hidden&&$('allowPreview').checked&&model===+$('model').value&&!gate.stale(performance.now());
  fetch('/rank',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({...WBState.forInference(state),model,compare13:key})})
    .then(r=>r.json()).then(v=>{
      if(!current())return;
      if(v.error)throw Error(v.error);
      if(!v.agreed){liveStats.disagreed++;blockLive(title+'の候補によって判断が変わるため保留。固定して補正してください');return}
      liveStats.agreed++;
      const msg='参考推論（'+title+'の全'+v.count+'候補で合法手とNNの1位が一致） '+v.label+
        '　選択確率 '+(100*v.low).toFixed(1)+'～'+(100*v.high).toFixed(1)+'% ／ リーサル未評価・局面未反映';
      blockLive(msg);$('previewInfo').textContent=title+'を補正すると通常の推論に戻れます';
    }).catch(e=>{if(current()){gate.retry();blockLive('候補比較を保留：'+e.message)}});
}

  $('model').addEventListener('change',()=>{if(liveKind&&!livePaused){gate.retry();blockLive('モデル変更後の再確認中')}});
  function processFrame(epoch,frameId,at){
    if(epoch!==liveEpoch||!liveKind||livePaused||dialog.open||document.hidden||liveBusy||!liveReady()||!liveWidth())return;
    if(liveKind!=='native'&&at-liveLastSample<90)return;liveLastSample=at;
    liveBusy=true;
    try{
      if(Math.abs(liveWidth()/liveHeight()-16/9)>.015){gate.invalidate('aspect');regionWindows.reset();numericCache.reset();regionStatus={};blockLive('16:9の全画面映像を共有してください');return}
      const shape=liveWidth()+'x'+liveHeight();if(liveShape!==shape){eventTracker.gap('resize',at);oppGap('resize',at);liveShape=shape;reset14();evo13.reset();gate.invalidate('resize');regionWindows.reset();numericCache.reset();blockLive('映像サイズ変更：再同期待ち')}
      thumbCtx.drawImage(liveImage(),0,0,thumb.width,thumb.height);const px=thumbCtx.getImageData(0,0,thumb.width,thumb.height).data;
      const sample={id:frameId,at,pixels:px,w:thumb.width,h:thumb.height};
      regionStatus=regionWindows.sample(sample);
      const result=gate.sample(sample);
       const oppTime=liveKind==='video'?video.currentTime*1000:at;
       const opponentSide=result.status==='black'?null:WBScreen.activeSide(thumb);
       opponentFrames13=opponentSide==='opp'?opponentFrames13+1:0;
       if(opponentFrames13>=2)turnChanged13=true;
       if(opponentSide==='opp'||result.status==='black'){reset14();evo13.reset();window13.reset()}
       if(result.changed||opponentSide==='opp'){retry19.reset();$('status19').textContent=''}
       if(result.changed){cancel16();$('merge13').textContent='';$('previewInfo').textContent=''}
       const popup=oppProbe(oppTime,frameId,opponentSide);
       if($('oppHistoryEnable').checked&&opponentSide==='opp'){
         // Opponent-only mode intentionally skips full-board recognition; a
         // 300+ ms full scan would miss the short play display. Sync again at
         // the next own turn. Keep gate sampling and hybrid boundary handling.
         window.WBHybrid?.monitor('opp');
         if(liveSide!=='opp'){liveSide='opp';gate.invalidate('opponent_history');numericCache.reset();eventTracker.gap('opponent_history',oppTime)}
         // Optional, explicitly lower priority board-only evidence. It cannot commit state.
         if($('oppBoardProbe').checked&&!popup&&!oppTracker.open&&(!oppTracker.after||asyncBoardMode())&&
            at-oppBoardLast>=($("oppBoardStrategy").value==="full"?1200:$("oppBoardStrategy").value==="async-fast"?180:asyncBoardMode()?300:700)&&regionStatus.right_hud?.stable&&
            (regionStatus.own_board?.stable||regionStatus.opponent_board?.stable)){
           oppBoardLast=at;
           if(asyncBoardMode()){
             submitAsyncBoard(oppTime,frameId,regionStatus);
             const q=asyncBoardStatus();$('oppAsyncStatus').textContent=`Worker: 完了 ${q.completed??0} / 待機 ${q.pending??0} / 欠落 ${q.dropped??0}`+(q.failed?' / 停止':'');
           }else{
           const board=document.createElement('canvas');board.width=liveWidth();board.height=liveHeight();
           if(board.width*board.height<=36000000){
             board.getContext('2d').drawImage(liveImage(),0,0);
             let snap=null;
             if($('oppBoardStrategy').value==='full'){
               const bscene=load(board,board.width,board.height,null,true,true);
               if(bscene?.scene==='battle'&&bscene.side==='opp')snap=WBVisionAudit.snapshot();
             }else snap=opponentBoardSnapshot(board,regionStatus);
             if(snap)eventTracker.push(snap,oppTime,frameId,regionStatus);
             else eventTracker.gap('nonbattle_or_occluded',oppTime);
             eventUI();
           }
           }
         }
         liveStats.frames++;blockLive('相手の手番：History専用認識中');return
       }
       if(result.status==='duplicate')return;
      liveStats.frames++;
      if(window.WBHybrid?.active()){
        const side=result.status==='black'?null:WBScreen.activeSide(thumb);
        if(WBHybrid.monitor(side)){
          if(side==='own'&&result.status==='stable'&&at-liveLastEventProbe>=600){
            liveLastEventProbe=at;
            const c=document.createElement('canvas');c.width=liveWidth();c.height=liveHeight();
            if(c.width*c.height>36000000)throw Error('映像が大きすぎます');
            c.getContext('2d').drawImage(liveImage(),0,0);
            const scene=load(c,c.width,c.height,null,true,true);
            const t=liveKind==='video'?video.currentTime*1000:at;
            const snap=scene?.scene==='battle'&&scene.side==='own'&&performance.now()-at<=800?WBVisionAudit.snapshot():null;
            eventTracker.push(snap,t,frameId);
            measureVision(snap);
            WBHybrid.observe(snap,t);
          }
          liveUI(side==='own'?'自分のターン：シミュレーター処理中':'手番を再確認中');
          return;
        }
        if(liveSide!==side){gate.invalidate('hybrid_end');eventTracker.gap('hybrid_end',at);liveSide=side;
        blockLive('相手の手番：映像認識へ切替');}
      }
      if(result.status==='black'){numericCache.reset();eventTracker.gap('black',at)}
      if(result.changed)blockLive(result.status==='black'?'黒画面・遮蔽':'画面変化：安定待ち');
      const fullProbe=result.status==='stable'&&at-liveLastProbe>=retry19.interval(gate.committed);
      const partialProbe=result.status!=='black'&&result.status!=='stable'&&at-liveLastEventProbe>=850&&regionStatus.right_hud?.stable&&Object.entries(regionStatus).some(([k,v])=>k!=='right_hud'&&k!=='modal_center'&&v.stable);
      if(!fullProbe&&!partialProbe){liveUI(liveReason);return}
      if(fullProbe){liveLastProbe=at;liveStats.probes++}
      liveLastEventProbe=at;
      // Retain at most three actual recognition frames. Never upload or persist them.
      const full=document.createElement('canvas');full.width=liveWidth();full.height=liveHeight();if(full.width*full.height>36000000)throw Error('映像が大きすぎます');
      full.getContext('2d').drawImage(liveImage(),0,0);liveSnapshots.push({id:frameId,at,canvas:full});if(liveSnapshots.length>3)liveSnapshots.shift();
      const eventTime=liveKind==='video'?video.currentTime*1000:at;
      const scene=load(full,full.width,full.height,null,true,true);
      // Partial observations are useful even when the full-position gate rejects them.
      if(scene?.scene==='battle'){
        const audit=WBVisionAudit.snapshot();
        const ev=eventTracker.push(audit,eventTime,frameId,fullProbe?null:regionStatus);
        if(fullProbe&&scene.side==='own'){
          measureVision(audit);
          const mark=eventTracker.mark(liveEpoch),raw=WBEvents.read(audit);
          v8LiveFrame=mark&&raw&&['hand','own','opp'].every(k=>JSON.stringify(raw[k])===JSON.stringify(mark.values[k]))
            ?{snapshot:audit,mark,at:Date.now(),sampleAt:at,revision:result.revision}:null;
        }
        if(ev&&!ev.gap&&ev.values.side==='own'&&liveSide==='own'&&d._sync?.mode==='observed'&&WBState.inspect(d).ready&&!ev.events.some(e=>e.kind==='turn_transition')){
          const rev=d._sync.revision,body={operation:'auto_observations',before:WBState.forInference(d),values:ev.values};
          // Historical diagnostic only. A response cannot overwrite the current state.
          fetch('/phase4',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}).then(r=>r.json()).then(r=>{if(epoch===liveEpoch){eventTracker.recordEngine({event:ev.id,revision:rev,result:r});eventUI()}}).catch(e=>{if(epoch===liveEpoch)eventTracker.recordEngine({event:ev.id,revision:rev,error:String(e)})});
        }
        eventUI()
      }else eventTracker.gap(scene?.scene==='opening'?'opening':'nonbattle',eventTime);
      if(!fullProbe)return; // Never apply an event-only partial observation to the game state.
      if(performance.now()-at>800){retry19.reset();gate.retry();liveStats.rejected++;blockLive('詳細認識中に映像が進行：再確認');return}
      if(scene?.scene==='opening')evo13.reset();
      const note14=track14(scene,at,frameId);
      if(!constraintReport.issues.some(x=>x.hard))trackEvolution13(scene,at);
      const merged=integrate13(scene,result.revision,frameId,at);
      if(scene?.scene==='battle'&&scene.side==='own'){
        if(evo13.used&&evo13.key===turn13())edits.turnEvo13={value:true,estimated:true};
        else if(turnChanged13&&d.players[0].evolved)edits.turnEvo13={value:false,estimated:true};
        scene.key=observationKey('battle');
      }
      const filled20=scene?.key?fields.filter(f=>f.card&&edits[f.id]?.methods?.fusion20!=null).length:0;
      $('merge13').textContent=[note14,scene?.key?summary21():'',filled20?'Rev20 総合判定 '+filled20+'件':'',merged.length?'直近画像から補完（推定） '+merged.join('、'):'',edits.turnEvo13?.value?'今ターン進化済み（推定）':''].filter(Boolean).join(' ／ ');
      if(performance.now()-at>800){retry19.reset();gate.retry();liveStats.rejected++;blockLive('統合中に映像が進行：再確認');return}
      if(scene?.scene==='battle'&&(merged.length||WBConstraints8.getMode()==='guard')&&constraintReport.issues.some(x=>x.hard)){retry19.reset();liveStats.rejected++;gate.retry();blockLive('制約不一致：再認識・手動確認');return}
      const check=scene?.key?liveAssessment(scene):null;
      const compare=$('allowPreview').checked&&!constraintReport.issues.some(x=>x.hard)&&WBLive.scenario13(scene,check);
      const partial=!!compare;
      if(check&&scene.side==='own')$('previewInfo').textContent=[hintText(),check.missing.length?missingSummary(check)+(partial?'（参考推論のみ可）':''):''].filter(Boolean).join(' ／ ');
      if(!check?.eligible&&!partial){
        liveStats.rejected++;gate.retry();if(scene?.scene==='unknown'&&liveSeenBattle){liveOutsideAt??=at;blockLive(at-liveOutsideAt>=1500?'対戦外画面候補（終了・遮蔽は未確定）':'対戦画面を再確認中')}else{liveOutsideAt=null;blockLive(scene?.scene==='log'?'ログ画面：手動読取を使用':scene?.scene==='turn_end_dialog'?'ターン終了確認画面：推論停止':scene?.scene==='win_candidate'?'勝利画面候補：推論停止':scene?.scene==='detail_candidate'?'カード詳細・遮蔽候補：推論停止':check?missingSummary(check):'画面・カード・数値が未確定：再認識中')}return
      }
      liveOutsideAt=null;
      if(gate.committed===scene.key){if(handBase14===d)handAt14=at;gate.pending=null;return}
      if(gate.committed!==null){gate.committed=null;gate.pending=null}
      if(!gate.observe(scene.key,at,result.revision,frameId)){blockLive('複数フレームの読取一致待ち');return}
      // A complete opening candidate after battle begins a new unconfirmed match.
      // A changed opening within the same match is ambiguous; require manual review.
      if(scene.scene==='opening'&&liveOpening&&!liveSeenBattle){
        if(scene.key===liveAcceptedKey){liveBlocked=false;liveReason='マリガン再確認（同じ候補）';liveUI(liveReason);update();return}
        blockLive('マリガン変化：手動で確認');return
      }
      if(scene.scene==='opening'&&liveSeenBattle){liveSeenBattle=false;liveOpening=false}
      if(d._sync?.mode==='simulation'||observedBackup)restoreObserved();
      if(compare){compare13(scene,compare,epoch,result.revision);return}
      const previous16=scene.scene==='battle'&&scene.side==='own'&&check.eligible&&
        !turnChanged13&&handBase14===d&&at-handAt14<=6000&&d._sync?.mode==='observed'&&
        !constraintReport.issues.some(i=>i.hard)?d:null;
      if(!apply(true)){gate.retry();blockLive('状態を反映できません');return}
      if(scene.side==='own'){turnChanged13=false;handBase14=d;handAt14=at}
      if(!check.eligible&&d._sync){
        d._sync.reference=true;
        $('previewInfo').textContent=hintText()+' 参考推論で仮定中　'+check.missing.map(m=>m.title).join('、');
      }
      if(merged.length)liveStats.merged++;
      measure('commit',{elapsed:performance.now()-at});liveStats.commits++;liveAcceptedKey=scene.key;liveAcceptedRevision=result.revision;liveOpening=scene.scene==='opening';liveSeenBattle ||= scene.scene==='battle';liveSide=scene.side;
      liveBlocked=scene.side!=='own';liveReason=liveBlocked?'相手の手番：推論停止':'安定観測を反映（未確認項目はPhase 1で確認）';liveUI(liveReason);render();
      if(video17&&video17.epoch===epoch&&video17.turn==null&&scene.scene==='battle'&&scene.side==='own')
        video17.turn=d.players[1].turn;
      start16(previous16,d,epoch,result.revision,scene.key);
    }catch(e){retry19.reset();gate.retry();liveStats.rejected++;blockLive('認識保留：'+e.message)}finally{liveBusy=false}
  }
  function startPump(){
    reset14();window13.reset();evo13.reset();++request13;opponentFrames13=0;turnChanged13=false;
    const epoch=++liveEpoch;livePaused=false;reset14();evo13.reset();window13.reset();gate.invalidate('resume');liveLastSample=-Infinity;liveLastProbe=-Infinity;liveLastEventProbe=-Infinity;liveSourceTime=null;blockLive('新しいフレーム待ち');
    if(liveKind==='native'){nativePump(epoch);}
    else if(video.requestVideoFrameCallback){
      const callback=(now,md)=>{if(epoch!==liveEpoch)return;liveHandle=video.requestVideoFrameCallback(callback);const t=md.mediaTime;if(t===liveSourceTime)return;if(liveSourceTime!==null&&(t<liveSourceTime||t-liveSourceTime>0.5)){gate.invalidate('media_gap');eventTracker.gap('media_gap');oppGap('media_gap');if(d._sync?.mode==='observed')WBHistory.gap(d,'映像時刻欠落');regionWindows.reset();numericCache.reset();regionStatus={};blockLive('映像時刻の欠落：再同期待ち')}liveSourceTime=t;processFrame(epoch,++liveSeq,now)};
      liveHandle=video.requestVideoFrameCallback(callback);
    }else{
      // Poll only actual decoded frame count; never treat repeated canvas copies as independent evidence.
      liveTimer=setInterval(()=>{const f=video.getVideoPlaybackQuality?.().totalVideoFrames;if(!Number.isFinite(f)||f===liveSourceTime)return;liveSourceTime=f;processFrame(epoch,++liveSeq,performance.now())},100);
    }
    liveWatchdog=setInterval(()=>{if(epoch!==liveEpoch)return;if(asyncBoardQueue?.active&&performance.now()-asyncBoardQueue.active.queuedAt>5000){asyncBoardQueue.fail('async_worker_timeout');resetAsyncBoard('timeout');asyncBoardFailed=true;}if(gate.stale(performance.now())){window.WBHybrid?.monitor(null);eventTracker.gap('stale');oppGap('stale');gate.invalidate('stale');regionWindows.reset();numericCache.reset();regionStatus={};blockLive('映像停止・フレーム欠落：再同期待ち')}},500);
  }
  async function startSource(kind,file=null){
    v8clear();
    if(liveKind)endLive('接続変更');else if(stream)stop();
    video17=null;$('r12history').replaceChildren();resetAsyncBoard('new_source',true);eventTracker.reset();measurements=[];eventUI();oppTracker.reset();oppBoardLast=-Infinity;oppLogDraft=null;$('oppLogDraft').disabled=true;$('oppLogText').value='';$('oppLogResult').textContent='';oppUIKey='';oppUI();
    if(dialog.open)close(true);const epoch=++liveEpoch;liveKind=kind;livePaused=false;liveOpening=false;liveSeenBattle=false;liveSide=null;liveAcceptedKey=null;liveAcceptedRevision=-1;liveOutsideAt=null;liveSnapshots=[];liveShape=null;liveStats={frames:0,probes:0,commits:0,rejected:0,merged:0,agreed:0,disagreed:0};gate.reset();regionWindows.reset();numericCache.reset();regionStatus={};blockLive('接続中');
    try{
      if(kind==='native'){if(await nativeConnect(epoch))startPump();return;}
      if(kind==='screen'){
        if(!navigator.mediaDevices?.getDisplayMedia)throw Error('画面共有非対応');
        const selected=await navigator.mediaDevices.getDisplayMedia({video:{width:{ideal:1920},height:{ideal:1080},frameRate:{ideal:30,max:60}},audio:false});
        if(epoch!==liveEpoch){selected.getTracks().forEach(t=>t.stop());return}
        stream=selected;video.srcObject=stream;const tr=stream.getVideoTracks()[0];if(!tr)throw Error('映像トラックなし');tr.onended=()=>{if(stream===selected)endLive('画面共有終了')};
      }else{if(!file||!file.size)throw Error('動画を選択してください');liveURL=URL.createObjectURL(file);video.src=liveURL;video.srcObject=null}
      await video.play();if(epoch!==liveEpoch)return;startPump();
    }catch(e){if(epoch===liveEpoch)endLive('接続失敗：'+e.message)}
  }
  $('liveNative').onclick=async()=>{if($('liveNative').disabled)return;if(!confirm('選択したモニター全体を取得します。ゲーム以外の画面も取得されます。対象を確認して開始しますか？'))return;$('liveNative').disabled=true;try{await startSource('native')}finally{$('liveNative').disabled=!meta?.native_enabled}};
  $('liveStart').onclick=()=>startSource('screen');$('liveVideo').onclick=()=>$('livePick').click();
  $('livePick').onchange=e=>{const f=e.target.files[0];e.target.value='';if(f)startSource('video',f)};
  $('livePause').onclick=async()=>{if(!liveKind)return;if(!livePaused){pauseLive();return}if(dialog.open){msg('手動確認画面を閉じてください。',true);return}try{if(liveKind==='native'){if($('livePause').disabled)return;$('livePause').disabled=true;const epoch=++liveEpoch;if(await nativeConnect(epoch))startPump();return;}await video.play();if(liveKind&&livePaused)startPump()}catch(e){endLive('再開失敗：'+e.message)}};
  $('liveStop').onclick=()=>endLive();video.addEventListener('ended',()=>{if(liveKind==='video')endLive('動画終了')});
  video.addEventListener('error',()=>{if(liveKind)endLive('映像デコード失敗')});
  document.addEventListener('visibilitychange',()=>{if(liveKind&&document.hidden){if(liveKind==='native'){endLive('非表示タブ：ネイティブ取得停止');return;}eventTracker.gap('hidden');oppGap('hidden');gate.invalidate('hidden');regionWindows.reset();numericCache.reset();regionStatus={};blockLive('非表示タブ：再同期待ち')}});
  window.WBEventCapture={recentOpening:()=>{
      if(!liveKind||livePaused||document.hidden||dialog.open||liveSide==='opp')return null;
      const [b,a]=measurements.filter(x=>x.type==='vision').slice(-2);
      if(!a||a.session!==liveEpoch||b.session!==liveEpoch||a.unsupported.length||b.unsupported.length||
         a.at<=b.at||a.seenAt-b.seenAt>2500||performance.now()-a.seenAt>2500||!WBState.eq(a.image,b.image))return null;
      return structuredClone(a.image);
    },export:()=>({...eventTracker.export(),measurements:structuredClone(measurements),liveStats:{...liveStats}}),session:()=>liveEpoch,
    bindConfirmed:state=>{
      const mark=window.WBEventCapture.checkpoint();
      if(!mark||state._sync&&!WBState.inspect(state).ready||WBEvents.compareProjection(state,mark.values).length)return false;
      return eventTracker.instances.bind(state);
    },
    checkpoint:()=>{
      if(!liveKind||livePaused||document.hidden||dialog.open||liveSide!=='own'||gate.state!=='stable'||!v8LiveFrame||v8LiveFrame.revision!==gate.revision||v8LiveFrame.mark.session!==liveEpoch||performance.now()-v8LiveFrame.sampleAt>1800)return null;
      const mark=eventTracker.mark(liveEpoch);
      if(!mark||mark.cursor!==v8LiveFrame.mark.cursor||mark.gaps!==v8LiveFrame.mark.gaps)return null;
      const pinned=structuredClone(v8LiveFrame.mark);
      if(mark.drawGaps!==pinned.drawGaps||mark.values['p0.deck_size']!==pinned.values['p0.deck_size'])delete pinned.values['p0.deck_size'];
      return pinned;
    },
    draft:base=>{
      const end=window.WBEventCapture.checkpoint();if(!end||!base)throw Error('連続取得中の安定した開始・終了観測が必要です');
      const records=eventTracker.export().records;
      return {snapshot:structuredClone(v8LiveFrame.snapshot),at:v8LiveFrame.at,estimate:WBCount8.estimate(base,end,records),drawHint:WBDraw8.infer(base,end,records,{allowOrders:true})};
    }};
  window.WBLiveCapture={blocked:()=>liveBlocked,reason:()=>liveReason,stats:()=>({...liveStats,cacheHits:numericCache.hits,cacheMisses:numericCache.misses,regions:regionStatus,asyncBoard:asyncBoardStatus(),nativeMissed}),
    // User explicitly starts a manual new game or sample; no stale live recommendation remains.
    manual:()=>{if(liveKind)endLive('手動局面へ切替');liveBlocked=false;liveReason='';liveUI('未接続')},
    inspect:()=>({kind:liveKind,paused:livePaused,blocked:liveBlocked,reason:liveReason,history:gate.history.length,fullFrames:liveSnapshots.length,side:liveSide})};

  // Local diagnostics only. No pixels, observations or model state are uploaded.
  window.WBVisionAudit={snapshot:()=>JSON.parse(JSON.stringify({mode,seat,rows,counts,rects,handEvidence,handView,fields,edits,crestObs,
    admission:liveAssessment({scene:mode,side:WBScreen.activeSide(image)}),constraints:constraintReport,extraIcon:extraIconCandidate,candidates:mode==='battle'?WBScreen.badges(image):[],side:WBScreen.activeSide(image),detailCandidate:WBScreen.detailOverlay(image)}))};
  let revision22=0;
  function reset22(text=''){
    revision22++;
    $('check22').disabled=false;
    $('result22').textContent=text;
    $('stage22').hidden=true;
    $('stage22').onclick=null;
  }
  $('steps22').onchange=()=>reset22();
  dialog.addEventListener('input',ev=>{
    if(ev.target.closest('#capEditor'))reset22();
  });
  $('check22').onclick=async()=>{
    reset22();
    const ticket=revision22;
    try{
      if(!dialog.open||!ready||mode!=='battle'||!WBScreen.hasHud(image)||WBScreen.detailOverlay(image)||
          WBScreen.activeSide(image)!=='own')throw Error('演出が終わった自分の手番の対戦画像を取り込んでください。');
      if(example||d.stop||d.mulligan||!WBState.inspect(d).ready||WBHybrid.active())
        throw Error('行動前の実対戦局面が必要です。未確認項目があれば先に確認してください。');
      const turns=d.players.map(p=>p.turn),before=WBState.forInference(d);
      const req=WBRev22.draft({mode,side:'own',fields:allFields(),counts,edits,rects},turns,cardValid);
      const steps=$('steps22').value;
      if(!confirm('現在の入力局面を行動前の状態として照合します。\n自分 '+turns[0]+'ターン、相手 '+turns[1]+'ターン。\n撮影した画像も同じ対戦・同じ自分の手番ですか？'))return;
      const signature=()=>JSON.stringify([generation,shot,mode,d,counts,rects,edits,$('steps22').value]);
      const stamp=signature();
      const current=()=>ticket===revision22&&dialog.open&&ready&&stamp===signature();
      $('check22').disabled=true;$('result22').textContent='合法手を照合中…';
      const response=await fetch('/phase4',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({operation:'verify22',before,turns,steps:steps===''?null:+steps,counts:req.counts,rows:req.rows})});
      const r=await response.json();
      if(!current()){if(ticket===revision22)reset22('入力が変わりました。再照合してください。');return}
      if(r.error)throw Error(r.error);
      const names={hand:'手札枚数','players.0.board':'自分の場の枚数','players.1.board':'相手の場の枚数'};
      const title=path=>req.index.get(path)?.title||names[path]||path;
      const show=(path,v)=>req.index.get(path)?.card?cardName(v):String(v);
      const labels={blocked:'開始局面・ターンを確認してください。',insufficient:'画像の読み取り項目が不足しています。',
        baseline_mismatch:'開始局面の並びを再現できません。',no_match:'一致する手順なし。画像と行動数を確認してください。',
        incomplete:'探索未完了のため補完を保留します。',unique:'1通りの手順と一致',consensus:r.matches+'通りの手順と一致'};
      const lines=[labels[r.status]||'照合を保留しました。'];
      if(r.tested)lines.push('検証 '+r.tested+'局面 ／ 未観測のドロー・乱数・終局など '+r.skipped+'件'+(r.limited?' ／ 探索上限':'')+(r.errors?' ／ 再現エラー '+r.errors+'件':''));
      for(const line of r.lines||[])lines.push('手順候補　'+WBRev22.describe(line));
      if(r.nearest?.length)lines.push('最も近い局面との差　'+r.nearest.map(title).join('、'));
      const changes=WBRev22.proposals(r,req,edits,cardValid);
      const ids=new Set(changes.map(x=>x.f.id));
      for(const a of r.alternatives||[]){
        const label=ids.has(req.index.get(a.path)?.id)?'補完候補':'参考';
        lines.push(label+'　'+title(a.path)+'　'+a.values.slice(0,5).map(v=>show(a.path,v)).join(' / ')+(a.values.length>5?' ほか':''));
      }
      $('result22').textContent=lines.join('\n');
      if(!changes.length)return;
      $('stage22').hidden=false;
      $('stage22').onclick=()=>{
        if(!current()){reset22('入力が変わりました。再照合してください。');return}
        const next=WBRev22.stage(edits,changes);
        const check=WBConstraints8.analyze({scene:mode,fields,counts,edits:next,cards:meta.cards});
        if(check.issues.some(x=>x.hard)){reset22('盤面制約に矛盾があります。手動で確認してください。');return}
        edits=next;fields=allFields();constraintPass();renderPanel();
        reset22(changes.length+'件を推定値として入力しました。内容を確認してから反映してください。');
      };
    }catch(err){if(ticket===revision22)reset22(err.message)}
    finally{if(ticket===revision22)$('check22').disabled=false}
  };
  $('capCorrections').onclick=()=>{
    const payload={version:1,records:db.corrections||[],purpose:'manual recognition correction candidates; review before fitting'};
    const url=URL.createObjectURL(new Blob([JSON.stringify(payload,null,2)],{type:'application/json'}));
    const a=document.createElement('a');a.href=url;a.download='wb-recognition-corrections.json';a.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  };
  $('vision8SearchDraft').onclick=()=>{try{if(!dialog.open||!ready||searchFrameAt===null||mode!=='battle'||!WBScreen.hasHud(image)||WBScreen.activeSide(image)!=='own')throw Error('自分の手番の新しい対戦画像を撮影してください');if(window.WBSearch8Draft(WBVisionAudit.snapshot(),searchFrameAt))msg('探索欄へ転記しました。画像確認画面を閉じてPhase 4を開いてください。')}catch(e){msg(e.message,true)}};
  $('vision8ClearCorrections').onclick=()=>{if(!confirm('修正データだけを消去します。先に対戦別に保存しましたか？'))return;db.corrections=[];save();msg('修正データを消去しました。登録済み絵柄と枠は維持します。');};
  $('allowPreview').onchange=()=>{
    ++request13;
    if(liveKind&&!livePaused){gate.retry();blockLive('設定変更後の映像を確認中');return}
    if(d._sync?.mode==='observed'&&!liveBlocked){d._sync.reference=$('allowPreview').checked;update()}
  };
  // Review a frozen copy only. Never train the recognizer or confirm the NN state here.
  function repairFrozen(scene,initial){
    if(zones.some(z=>!Number.isInteger(counts[z])))throw Error('枚数が不明です。「画面から入力」で列の枚数を指定してください');
    pauseLive('不足項目を補正中');
    const epoch=liveEpoch,stamp=shot,original=edits,originalFields=fields,previous=constraintReport;
    const box=document.createElement('dialog');box.style.cssText='width:min(960px,96vw);max-height:94vh;overflow:auto;border:1px solid #738798;border-radius:10px';
    const put=(tag,text,parent=box)=>{const n=document.createElement(tag);n.textContent=text;parent.append(n);return n};
    put('h2','固定した画像の不足項目を補正');
    put('p','空欄のままにした任意項目は未確認です。反映するのはこの画像の参考推論だけです。');
    const preview=put('canvas','');preview.width=image.width;preview.height=image.height;
    preview.style.cssText='width:100%;max-height:42vh;object-fit:contain';preview.getContext('2d').drawImage(image,0,0);
    const panel=put('section',''),note=put('p',''),go=put('button','補正して参考推論'),cancel=put('button','キャンセル');
    let kept=false,proposed=structuredClone(edits);
    const fusion=new Map(),boosts=new Map();
    const current=()=>epoch===liveEpoch&&livePaused&&liveKind&&stamp===shot&&!dialog.open;
    function cleanup(){
      if(!kept&&current()){edits=original;fields=originalFields;constraintReport=previous}
      box.remove();
    }
    box.onclose=cleanup;cancel.onclick=()=>box.close();
    const controls=new Map();
    function row(title){
      const label=put('label',title+'　',panel);label.style.cssText='display:inline-block;margin:6px';return label
    }
    function select(label,options,value){
      const s=put('select','',label);
      for(const [id,title] of options)s.add(new Option(title,id));
      s.value=value??'';return s
    }
    function populate(check){
      panel.replaceChildren();controls.clear();
      const cardFields=check.missing.map(m=>fieldBy(m.id)).filter(f=>f?.card);
      if(cardFields.length){
        note.textContent='先に未判定のカードを選択してください。次にその種類に応じた数値を確認します。';
        go.textContent='カードを選んで数値を確認';
        for(const f of cardFields){
          const opts=Object.keys(meta.cards).map(Number).filter(id=>cardValid(f.z,id)).map(id=>[id,cardName(id)]).sort((a,b)=>a[1].localeCompare(b[1],'ja'));
          const input=put('input','',row(f.title));input.placeholder='カード名またはID';input.style.width='210px';
          const list=put('datalist','');list.id='repair_'+f.id;input.setAttribute('list',list.id);
          for(const [,name] of opts)list.append(new Option(name,name));
          controls.set(f.id,()=>{
            const t=input.value.trim(),matches=opts.filter(([id,name])=>t===String(id)||t===name||t===meta.cards[id][0]);
            if(matches.length!==1)throw Error(f.title+'の候補を1枚選んでください');
            proposed[f.id]={value:matches[0][0],source:'静止画補正'};
            // The cost belongs to this same frozen slot even when the ID was missing.
            if(f.z!=='hand')for(const suffix of ['atk','hp','count'])delete proposed[f.id+'_'+suffix];
          });
        }
        return true;
      }
      go.textContent='補正して参考推論';note.textContent='';
      const used=select(row('自分の今ターンの進化権使用'),[['','未確認'],[0,'未使用'],[1,'使用済み']],proposed.turnEvo13?.value==null?'':+proposed.turnEvo13.value);
      controls.set('turnEvo13',()=>{
        if(used.value==='')delete proposed.turnEvo13;
        else proposed.turnEvo13={value:used.value==='1',estimated:true};
      });
      for(const f of fields){
        const need=check.missing.some(m=>m.id===f.id);
        if(f.card){
          const id=proposed[f.id]?.value;
          if(f.z==='hand'&&[10933110,10934110].includes(id)){
            const s=select(row(f.title+' '+meta.cards[id][0]+' 融合'),[['','未確認'],[0,'未融合'],[1,'前ターン以前に融合済み'],[2,'今ターン融合済み']]);
            controls.set(f.id,()=>{if(s.value!=='')fusion.set(f.i,+s.value);else fusion.delete(f.i)});
          }else if(f.z==='hand'&&meta.cards[id]?.[5]?.includes('スペルブースト')){
            const boost=put('input','',row(f.title+' ブースト（任意）'));
            boost.type='number';boost.min=0;boost.max=99;boost.style.width='75px';
            controls.set(f.id,()=>{
              if(boost.value!==''&&(!Number.isInteger(boost.valueAsNumber)||boost.valueAsNumber<0||boost.valueAsNumber>99))throw Error('ブーストは0～99の整数です');
              if(boost.value==='')boosts.delete(f.i);else boosts.set(f.i,boost.valueAsNumber);
            });
          }else if(f.z!=='hand'&&meta.cards[id]?.[6]==null){
            const s=select(row(f.title+' '+meta.cards[id]?.[0]),[['','進化不明'],[0,'未進化'],[1,'進化'],[2,'超進化']],proposed[f.id]?.evo);
            const flags=['fresh','spent'].map((key,j)=>[key,select(row(f.title+' '+['今ターン登場','攻撃済み'][j]),[['','不明'],[0,'いいえ'],[1,'はい']],proposed[f.id]?.[key]==null?'':+proposed[f.id][key])]);
            controls.set(f.id,()=>{
              if(s.value!=='')proposed[f.id].evo=+s.value;
              for(const [k,slot] of flags)if(slot.value!=='')proposed[f.id][k]=slot.value==='1';
            });
          }
          continue;
        }
        const cost=f.z==='hand'&&f.key==='cost';
        if(!need&&!cost&&!['turn','experiments','rally'].includes(f.key))continue;
        const input=put('input','',row(f.title+(need?'（必須）':cost?'（確認）':'（任意）')));
        input.type='number';input.style.width='75px';input.min=f.min;input.max=['ep','sep'].includes(f.key)?2:f.max;
        if(!need)input.value=proposed[f.id]?.value??'';
        controls.set(f.id,()=>{
          if(!need&&!cost&&input.value==='')return;
          if(cost&&!need&&input.value!==''&&input.valueAsNumber===proposed[f.id]?.value)return;
          const n=input.valueAsNumber;
          if(!Number.isInteger(n)||n<+input.min||n>+input.max)throw Error(f.title+'を範囲内で指定してください');
          proposed[f.id]={value:n,source:'静止画補正',estimated:true};
        });
      }
      return false;
    }
    let cardsOnly=populate(initial);
    go.onclick=()=>{
      try{
        if(!current())throw Error('取得状態が変わりました。キャンセルして取り直してください');
        for(const read of controls.values())read();
        edits=structuredClone(proposed);fields=allFields();constraintPass();
        const check=liveAssessment(scene);
        if(cardsOnly){proposed=structuredClone(edits);cardsOnly=populate(check);return}
        if(!check.eligible||constraintReport.issues.some(x=>x.hard))throw Error('未入力または矛盾があります。'+missingSummary(check));
        if(!confirm('未確認の履歴・属性には推定値が含まれます。固定した画像で参考推論しますか？'))return;
        if(d._sync?.mode==='simulation'||observedBackup)restoreObserved();
        if(!apply(true)||!d._sync)throw Error('反映できませんでした');
        const before=structuredClone(d);
        for(const [i,value] of fusion){
          const h=d.hand[i];h.fusion=value;delete h.materials;delete h.fusion_turn;delete h._raw_attrs;delete h._raw_view;
        }
        for(const [i,value] of boosts){
          const h=d.hand[i];h.boosts=value;delete h._raw_attrs;delete h._raw_view;
        }
        if(fusion.size||boosts.size)WBState.edit(d,before,'frozen_hand_estimate');
        d._sync.reference=true;liveBlocked=false;liveSide='own';liveStats.commits++;
        liveReason='補正後の参考推論（再開まで固定）';liveUI(liveReason);
        $('previewInfo').textContent='静止画を補正中。実際の操作後は再開してください。融合素材・累計・相手履歴は別途確認が必要です。';
        kept=true;box.close();render();
      }catch(e){note.textContent=e.message}
    };
    document.body.append(box);box.showModal();
  }
  $('repairPreview').onclick=()=>freeze(true);
  $('freezePreview').onclick=()=>freeze(false);
  function freeze(repair){
    const info=$('previewInfo');
    try{
      if(!liveKind||livePaused||!liveReady()||dialog.open||window.WBHybrid?.active())throw Error('連続取得の通常画面で使用してください');
      const c=document.createElement('canvas');c.width=liveWidth();c.height=liveHeight();
      if(!c.width||!c.height||c.width*c.height>36000000)throw Error('映像サイズを確認してください');
      c.getContext('2d').drawImage(liveImage(),0,0);
      const scene=load(c,c.width,c.height,null,true,true);
      if(scene?.scene!=='battle'||scene.side!=='own')throw Error('自分の手番の通常画面を確認できません');
      const check=liveAssessment(scene);
      if(constraintReport.issues.some(x=>x.hard))throw Error('制約矛盾を確認してください');
      if(repair||!WBLive.previewAllowed(scene,check))return repairFrozen(scene,check);
      if(!confirm((check.missing.length?missingSummary(check)+'。':'')+'未確認項目には入力済みの値や初期値を仮定します。連続取得を一時停止してこの画像で参考推論しますか？'))return;
      pauseLive('静止画を確認中');
      if(d._sync?.mode==='simulation'||observedBackup)restoreObserved();
      if(!apply(true)||!d._sync)throw Error('反映できません。再開してください');
      d._sync.reference=true;liveBlocked=false;liveSide='own';liveStats.commits++;
      liveReason='静止画の参考推論（再開まで固定）';liveUI(liveReason);
      info.textContent='固定中　'+hintText()+' '+check.missing.map(m=>m.title+' は仮定値').join('、');render();
    }catch(e){info.textContent=e.message}
  };
  $('r18save').onclick=()=>{
    try{
      const items=allFields();
      for(const f of items)if(!f.card&&edits[f.id]?.source==='')num(f);
      audit18.approve(image,items,edits,rects,counts,true);
    }catch(e){$('r18result').textContent=e.message}
  }
  $('capApply').onclick=()=>{try{apply()}catch(e){msg(e.message,true)}}
})()
