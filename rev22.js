// Turn a review screen into bounded candidate domains. No pixels leave the browser.
const WBRev22=(()=>{
  const zones={hand:'hand',own:'players.0.board',opp:'players.1.board'};
  function draft(s,turns,valid){
    if(s.mode!=='battle'||s.side!=='own'||s.detailCandidate)throw Error('自分の手番の通常対戦画像が必要です。');
    const counts={},rows=[],index=new Map();
    for(const [z,path] of Object.entries(zones)){
      const n=s.counts[z];
      if(!Number.isInteger(n)||n<0||n>(z==='hand'?9:5))throw Error('手札と両者の場の枚数を指定してください。');
      counts[path]=n;
    }
    for(const f of s.fields){
      const e=s.edits[f.id]||{},m=e.methods||{};
      if(e.observedId!=null)throw Error('未対応カードがあるため照合できません。');
      if(!f.z&&f.key==='turn'){
        if(!e.estimated&&e.value!=null&&e.value!==turns[f.seat])throw Error('開始局面とターンが異なります。');
        continue;
      }
      if(!f.z&&!['hp','pp','maxpp','ep','sep','hand_size','shadows','deck_size'].includes(f.key))continue;
      const path=f.z?zones[f.z]+'.'+f.i+'.'+(f.card?'id':f.key):'players.'+f.seat+'.'+f.key;
      const manual=e.teach||e.source===''||e.source==='未指定';
      const ask=e.value==null||!!e.conflict||!!e.estimated;
      if(ask&&(manual||!s.rects[f.id]))continue;
      let values=[];
      if(!ask)values=[e.value];
      else if(f.card){
        values=[m.legacy,m.calibrated,e.stage3orb?.hit,e.stage3?.hit,e.stage3?.patch?.hit,
          ...(e.ranking20||e.ranked||[]).map(r=>r.id)].filter(id=>Number.isInteger(id)&&valid(f.z,id));
      }else{
        values=[m.legacy,m.calibrated,m.split15,m.numberTemplate,m.cnn21?.hit,m.cnn21?.before,
          ...(e.numberCandidates||[]).map(r=>r.id)].filter(n=>Number.isInteger(n)&&n>=f.min&&n<=f.max);
      }
      rows.push({path,values:[...new Set(values)].slice(0,8),ask});
      index.set(path,f);
      if(f.card&&f.z!=='hand'&&e.evo!=null&&Number.isInteger(e.evo)){
        const evo=path.slice(0,-2)+'evo';
        rows.push({path:evo,values:[e.evo],ask:false});
        index.set(evo,{title:f.title+' 進化状態'});
      }
    }
    return {counts,rows,index};
  }
  function proposals(result,request,edits,valid){
    if(!['unique','consensus'].includes(result.status)||result.skipped||result.errors||result.limited)return [];
    const out=[];
    for(const {path,value} of result.suggestions){
      const f=request.index.get(path),row=request.rows.find(r=>r.path===path);
      if(!f||!row?.ask||!Number.isInteger(value)||row.values.length&&!row.values.includes(value))continue;
      const e=edits[f.id]||{};
      if(e.value!=null||e.teach||e.source===''||e.source==='未指定'||e.observedId!=null)continue;
      if(f.card?!valid(f.z,value):value<f.min||value>f.max)continue;
      out.push({f,value});
    }
    return out;
  }
  function stage(edits,proposals){
    const next=structuredClone(edits);
    for(const {f,value} of proposals){
      const e=next[f.id]||{};
      next[f.id]={...e,value,conflict:false,estimated:true,source:'Rev22推定',simulation22:true};
    }
    return next;
  }
  function describe(line){
    if(!line.length)return '変化なし';
    const names={play:'プレイ',attack:'攻撃',evo:'進化',super:'超進化',fuse:'融合'};
    return line.map(([type,i,target])=>{
      const name=names[type]||type;
      if(!Number.isInteger(i))return name;
      if(type==='attack')return '自分の場'+(i+1)+'から'+(target===-1?'相手リーダー':'相手の場'+(target+1))+'へ攻撃';
      if(type==='play'||type==='fuse')return '手札'+(i+1)+'を'+name;
      if(type==='evo'||type==='super')return '自分の場'+(i+1)+'を'+name;
      return name;
    }).join(' → ');
  }
  return {draft,proposals,stage,describe};
})();
if(typeof module!=='undefined')module.exports=WBRev22;
