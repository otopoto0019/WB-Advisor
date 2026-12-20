// Recognition audit. Capture predictions before editing and label only after manual approval.
const WBRev18=(()=>{
  const maxFrames=100, maxBytes=24*1024*1024;
  function snapshot(mode,fields,edits,rects,counts,ms){
    const predictions={};
    for(const {id} of fields){
      const e=edits[id]||{};
      predictions[id]={
        value:e.conflict||e.estimated?null:e.value??null,
        conflict:!!e.conflict, observedId:e.observedId??null,
        rect:rects[id]?.slice()??null, methods:structuredClone(e.methods||{}),
        candidates:(e.ranking20||e.numberCandidates||e.ranked||[]).slice(0,5).map(({id,error,score,image,reasons})=>({id,error,score,image,reasons:reasons?.slice()}))
      };
    }
    return {mode,at:Date.now(),ms:Math.round(ms),counts:{...counts},predictions};
  }
  function review(base,fields,edits,rects,counts,all){
    const labels=[];
    const zones=base.mode==='opening'?['hand']:['hand','own','opp'];
    let complete=all&&base.mode!=='manual'&&zones.every(z=>Number.isInteger(counts[z]));
    function label(id,group,truth,prediction,box){
      const predicted=prediction?.value??null;
      const outcome=predicted==null?'missing':predicted===truth?'correct':'wrong';
      labels.push({id,group,truth,predicted,outcome,rect:box?.slice()??null});
    }
    for(const z of zones)if((all||base.editedCounts?.includes(z))&&Number.isInteger(counts[z]))
      label(z,'枚数',counts[z],{value:base.counts[z]});
    for(const f of fields){
      const e=edits[f.id], p=base.predictions[f.id];
      const required=f.z||['hp','pp','maxpp','ep','sep'].includes(f.key);
      if(!Number.isInteger(e?.value)){
        if(required)complete=false;
        continue;
      }
      const manual=f.card?e.teach:e.source===''&&!e.estimated;
      if(!manual&&(!all||e.estimated||!rects[f.id])) {
        if(required)complete=false;
        continue;
      }
      const group=f.card?(f.z==='hand'?'手札':'場'):f.z==='hand'?'コスト':f.z?'場の数値':'基本数値';
      label(f.id,group,e.value,p,rects[f.id]);
      labels.at(-1).manual=!!manual;
    }
    return {...base,all,labels,countsAfter:{...counts},
      exact:complete?labels.every(x=>x.outcome==='correct'):null};
  }
  function summarize(records){
    const groups={},exact={total:0,correct:0};
    let images=0,failed=0,manual=0,ms=0,reviewed=0;
    for(const r of records){
      ms+=r.ms;
      if(r.all)reviewed++;
      if(r.exact!=null){exact.total++;if(r.exact)exact.correct++}
      for(const x of r.labels){
        if(x.png)images++;
        if(x.cropFailed)failed++;
        if(!r.all){manual++;continue}
        const g=groups[x.group]??={total:0,correct:0,wrong:0,missing:0};
        g.total++;g[x.outcome]++;
      }
    }
    return {frames:records.length,reviewed,meanMs:records.length?Math.round(ms/records.length):null,images,failed,manual,groups,exact};
  }
  // Prune in the same write transaction so simultaneous tabs cannot overwrite each other.
  async function database(action,record,frame){
    const db=await new Promise((resolve,reject)=>{
      const req=indexedDB.open('wb.recognition.rev18',1);
      req.onupgradeneeded=()=>req.result.createObjectStore('frames',{autoIncrement:true});
      req.onerror=()=>reject(req.error);
      req.onsuccess=()=>resolve(req.result);
    });
    try{
      return await new Promise((resolve,reject)=>{
        const tx=db.transaction('frames',action==='read'?'readonly':'readwrite');
        const store=tx.objectStore('frames'), rows=[];
        tx.onabort=()=>reject(tx.error);
        let added;
        tx.oncomplete=()=>{
          if(added)frame.key=added.result;
          resolve(rows);
        };
        if(action==='clear'){store.clear();return}
        if(record){
          // A partial save and subsequent approval refer to the same capture.
          if(frame.key!=null)store.delete(frame.key);
          added=store.add(record);
        }
        let bytes=0;
        const req=store.openCursor(null,'prev');
        req.onsuccess=()=>{
          const c=req.result;
          if(!c)return;
          const row=c.value;
          bytes+=row.bytes;
          if(action==='add'&&(rows.length>=maxFrames||bytes>maxBytes))c.delete();
          else rows.push(row);
          c.continue();
        };
      });
    }finally{db.close()}
  }
  function attach(el,download){
    const enabled=el('r18enable'), all=el('r18all'), status=el('r18status');
    const ratio=g=>g.total?g.correct+'/'+g.total+' ('+(100*g.correct/g.total).toFixed(1)+'%)':'—';
    let base=null,queue=Promise.resolve();
    let frame;
    function notify(message){
      el('r18result').textContent=el('r18notice').textContent='Rev18　'+message;
    }
    function run(action,record,target=frame){
      queue=queue.then(async()=>{
        const rows=await database(action==='export'?'read':action,record,target);
        const s=summarize(rows);
        if(action==='add')notify('保存しました（今回 '+record.labels.length+'項目、累計 '+s.frames+'画面・画像'+s.images+'枚）。');
        if(action==='clear')notify('記録を消去しました。');
        if(action==='export'&&!s.frames)notify('記録が0件です。記録をオンにし、画像を取り込んでカードや数値を直し、「修正だけ記録」を押してください。');
        if(action==='export'&&s.frames)download('wb-rev18-'+Date.now()+'.json',{format:'wb-recognition-v18',summary:s,records:rows});
        el('r18summary').textContent='Rev18　認識精度　'+s.frames+'画面・画像'+s.images+'枚';
        status.textContent=['平均認識時間 '+(s.meanMs==null?'—':s.meanMs+' ms')+'　全項目照合 '+s.reviewed+'画面',
          '個別確認 '+s.manual+'件　全項目照合の完全一致 '+ratio(s.exact),
          ...Object.entries(s.groups).map(([k,g])=>k+'　正解 '+ratio(g)+'　誤り '+g.wrong+'　未認識 '+g.missing),
          s.failed?'画像取得失敗 '+s.failed+'件':''].filter(Boolean).join('\n');
      }).catch(error=>{
        notify('保存・読込に失敗しました。ブラウザの保存容量と設定をご確認ください。'+(error?.name||''));
        el('r18panel').open=true;
      });
    }
    function controls(){
      all.disabled=el('r18save').disabled=!enabled.checked||!base;
    }
    function reset(){base=null;frame=null;all.checked=false;controls()}
    try{enabled.checked=sessionStorage.getItem('wb.rev18.enabled')==='1'}catch{}
    enabled.onchange=()=>{
      all.checked=false;controls();
      try{sessionStorage.setItem('wb.rev18.enabled',enabled.checked?'1':'0')}catch{}
      el('r18result').textContent=enabled.checked?'記録オン。画像のカードや数値を修正してから記録してください。':'記録オフ';
    };
    el('r18panel').ontoggle=()=>{if(el('r18panel').open)run('read')};
    el('r18export').onclick=()=>run('export');
    el('r18clear').onclick=()=>{if(confirm('Rev18の計測記録と切り出し画像をすべて消去しますか？'))run('clear')};
    return {reset,
      countChanged(z){if(base)(base.editedCounts??=[]).push(z)},
      start(...args){base=snapshot(...args);frame={};controls()},
      approve(image,fields,edits,rects,counts,partial=false){
        if(!base||!enabled.checked)return;
        try{
          const r=review(base,fields,edits,rects,counts,!partial&&all.checked);
          if(!r.labels.length){notify('手入力・選択した項目がないため記録しませんでした。');return}
          r.width=image.width;r.height=image.height;
          let budget=4*1024*1024;
          for(const x of r.labels){
            if(x.outcome==='correct'||x.group==='枚数')continue;
            // Keep the approved crop's exact runtime features when the user moved a box.
            if(x.manual&&x.rect){
              try{
                const crop=CaptureVision.crop(image,x.rect);
                x.feature23=['手札','場'].includes(x.group)?CaptureVision.signature(crop):WBPhase3.gray(crop);
              }catch{x.feature23=null}
            }
            const box=r.predictions[x.id]?.rect||x.rect;
            if(!box)continue;
            try{
              const [a,b,w,h]=box;
              const edge=Math.min(512,Math.ceil(Math.max(w*r.width,h*r.height)));
              if(!(w>0&&h>0&&a>=0&&b>=0&&a+w<=1&&b+h<=1&&budget>0))throw Error();
              const png=CaptureVision.crop(image,box,edge).toDataURL('image/png');
              if(png.length>budget)throw Error();
              budget-=png.length;x.png=png;x.cropRect=box;
            }catch{x.cropFailed=true}
          }
          r.bytes=new Blob([JSON.stringify(r)]).size+32;
          run('add',structuredClone(r));
        }catch{notify('記録に失敗しました。')}
        finally{if(!partial)reset()}
      }
    };
  }
  return {attach,snapshot,review,summarize};
})();
if(typeof module!=='undefined')module.exports=WBRev18;
