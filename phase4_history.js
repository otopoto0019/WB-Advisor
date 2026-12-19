/* Phase 4: append-only observations and explicitly reviewed chronological plays.
   Evidence from images is a candidate, never an inferred causal event. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.WBHistory=api})(typeof globalThis!=='undefined'?globalThis:this,()=>{
'use strict';
const copy=x=>structuredClone(x),eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const format='wb-phase4-history-v1', forms=['normal','accelerate','crystallize','enhance'];
function fresh(){return {format,sequence:0,observations:[],turns:{},gaps:[],logs:[]}}
function journal(d){if(!d._phase4)d._phase4=fresh();return d._phase4}
function bounded(a,n){if(a.length>n)a.splice(0,a.length-n)}
function get(d,p){return p.split('.').reduce((o,k)=>o?.[k],d)}
function gap(d,reason){const j=journal(d);j.gaps.push({sequence:++j.sequence,reason,at:Date.now()});bounded(j.gaps,300);return d}
function delta(before,after,evidence,side,at){
 const changes=[];
 for(const [path,status] of Object.entries(evidence)){
   if(!['estimated','confirmed'].includes(status))continue;
   let a=get(before,path),b=get(after,path);
   if(['hand','players.0.board','players.1.board'].includes(path)){a=(a||[]).map(x=>x.id);b=(b||[]).map(x=>x.id)}
   if(!eq(a,b))changes.push({path,before:a??null,after:b??null,status});
 }
 const hints=[];
 if(changes.some(c=>c.path==='hand'))hints.push('hand_changed');
 if(changes.some(c=>c.path.endsWith('.board')))hints.push('board_changed');
 if(changes.some(c=>c.path.endsWith('.turn')))hints.push('turn_changed');
 if(changes.some(c=>c.path.endsWith('.evo')))hints.push('evolution_candidate');
 if(changes.some(c=>c.path.endsWith('.attacks')||c.path.endsWith('.spent')))hints.push('attack_candidate');
 if(changes.some(c=>c.path.endsWith('.crests')))hints.push('crest_changed');
 return {side:side??null,at,changes,hints};
}
function observe(before,next,evidence,opts={}){
 if(opts.reset)next._phase4=fresh();
 else if(before._phase4)next._phase4=copy(before._phase4);
 const j=journal(next),r=delta(before,next,evidence,opts.side,opts.at??Date.now());
 if(r.changes.length){j.observations.push({...r,sequence:++j.sequence,revision:next._sync?.revision??null});bounded(j.observations,500)}
 // A new opponent turn makes the old "previous turn" input stale. No blank history is confirmed.
 if(!opts.reset&&(!next.mulligan)&&before.players[1].turn!==next.players[1].turn){
  gap(next,'相手ターン変化：直前ターン履歴は再取得が必要');
  // Never feed a previous opponent turn into this turn's reference inference.
  next.history=[];
  if(next._sync?.fields.history)Object.assign(next._sync.fields.history,
    {value:[],status:'stale',source:'awaiting_previous_turn',observedAt:null});
 }
 return next;
}
function checkedRow(r){
 if(!r||!Number.isInteger(r.id)||r.id<=0||!forms.includes(r.form)||!Number.isInteger(r.pp)||r.pp<0||r.pp>11)throw Error('カードID・使用形態・実消費PPを明記してください');
 return {id:r.id,form:r.form,pp:r.pp}
}
function mergeTurn(d,{side,turn,start,rows,total,reviewed=false}){
 if(![0,1].includes(side)||!Number.isInteger(turn)||turn<1||!Number.isInteger(start)||start<0||!Array.isArray(rows)||rows.length>250||start+rows.length>250||total!==undefined&&(!Number.isInteger(total)||total<start+rows.length||total>250))throw Error('ターン履歴の範囲不正');
 if(reviewed!==true)throw Error('行と順序の確認が必要');
 const j=journal(d),key=side+':'+turn,old=j.turns[key]||{side,turn,rows:{},total:null},t=copy(old);
 if(total!==undefined&&t.total!==null&&total!==t.total)throw Error('履歴総件数が矛盾');
 if(total!==undefined)t.total=total;
 rows.forEach((r,i)=>{const n=start+i,v=checkedRow(r);if(t.total!==null&&n>=t.total)throw Error('履歴範囲外');if(t.rows[n]&&!eq(t.rows[n],v))throw Error('重複位置の内容が矛盾');t.rows[n]=v});
 if(t.total!==null&&Object.keys(t.rows).some(i=>+i>=t.total))throw Error('履歴範囲外');
 t.complete=t.total!==null&&Array.from({length:t.total},(_,i)=>Object.hasOwn(t.rows,i)).every(Boolean);
 j.turns[key]=t;return t
}
function ordered(t){if(!t?.complete)throw Error('未取得区間があります');return Array.from({length:t.total},(_,i)=>copy(t.rows[i]))}
function replaceTurn(d,side,turn,rows){
 const probe={_phase4:fresh()},t=mergeTurn(probe,{side,turn,start:0,rows,total:rows.length,reviewed:true});
 const j=journal(d),key=side+':'+turn;
 if(j.turns[key]&&!eq(j.turns[key],t)){j.logs.push({sequence:++j.sequence,category:'history_correction',side,turn,previous:copy(j.turns[key]),at:Date.now()});bounded(j.logs,200)}
 j.turns[key]=t;return t
}
function attachLog(d,category,side,parsed,complete){
 const j=journal(d);j.logs.push({sequence:++j.sequence,category,side,complete,parsed:copy(parsed),at:Date.now()});bounded(j.logs,200);return d
}
function applyPrevious(d,turn,wb){
 if(d.mulligan||turn!==d.players[1].turn)throw Error('現在の相手ターン番号と一致しません');
 const t=journal(d).turns['1:'+turn],rows=ordered(t),next=copy(d);
 next.history=rows;
 if(next._sync?.mode!=='observed')throw Error('実対戦の状態追跡が必要です');
 wb.edit(next,d,'reviewed_ordered_history');wb.review(next,['history'],'reviewed_ordered_history');
 return next
}
// The history shown to the policy is scoped to a single opponent turn.
function target17(state,side){
 const t=state.players[1].turn;
 if(state.mulligan||state.stop||state._sync?.mode==='simulation'||side==='opp'||!Number.isInteger(t)||t<1)
   throw Error('自分の手番で、直前の相手ターン番号を確認してください。');
 return t;
}
function commit17(next,turn,rows,wb,reference=false){
 if(turn!==target17(next)||next._sync?.mode!=='observed')throw Error('対象ターンが変わりました');
 const copyState=copy(next);
 replaceTurn(copyState,1,turn,rows);
 const applied=applyPrevious(copyState,turn,wb);
 applied._sync.reference=!!reference;
 return applied;
}

return {target17,commit17,fresh,journal,gap,observe,delta,mergeTurn,replaceTurn,ordered,applyPrevious,attachLog,checkedRow};
});
