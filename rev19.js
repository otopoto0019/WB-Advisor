// A shifted crop is a second look at one frame, never an independent frame.
const WBRev19=(()=>{
  function candidate(read,valid){
    let value=null,n=0;
    for(const [dx,dy] of [[-1,0],[1,0],[0,-1],[0,1]]){
      const v=read(dx,dy);
      if(v==null)continue;
      if(!Number.isInteger(v)||!valid(v)||(value!=null&&v!==value))return null;
      value=v;n++;
    }
    return n>=3?value:null;
  }
  function similar(a,b){
    if(!a.length||a.length!==b.length)return false;
    let sum=0;
    for(let i=0;i<a.length;i++){
      const delta=Math.abs(a[i]-b[i]);
      if(delta>18)return false;
      sum+=delta;
    }
    return sum<=2*a.length;
  }
  class Retry {
    constructor(){this.reset()}
    reset(){
      this.scope=null;this.frame=null;this.at=null;this.rows=new Map();
      this.tried=0;this.used=0;this.deferred=0;this.lastTried=new Map();
    }
    start(scope,frame,at){
      if(this.scope!==scope||at<this.at||at-this.at>950)this.reset();
      if(this.frame!=null&&(frame<=this.frame||at<=this.at))return false;
      const previous=this.frame;
      this.scope=scope;this.frame=frame;this.at=at;
      this.tried=0;this.used=0;this.deferred=0;
      for(const [id,row] of this.rows)if(row.frame!==previous||at-row.at>950)this.rows.delete(id);
      return true;
    }
    // A committed position normally waits 1200 ms, longer than the evidence lifetime.
    interval(committed){return committed?(this.used?450:1200):160}
    // Follow up promising crops first, then rotate through misses when time is tight.
    order(fields){
      const priority=id=>this.rows.has(id)?-Infinity:this.lastTried.get(id)??-1;
      return fields.slice().sort((a,b)=>priority(a.id)-priority(b.id));
    }
    attempt(id,edit,tag,patch,read,valid,prior){
      const row=this.rows.get(id);
      this.rows.delete(id);
      if(!edit||edit.value!=null||edit.estimated||edit.teach||edit.conflict||
          edit.observedId!=null||edit.constraintOriginal!=null||!patch)return null;
      this.tried++;this.lastTried.set(id,this.frame);
      const value=candidate(read,valid);
      if(value==null||prior!=null&&prior!==value)return null;
      const same=row&&row.tag===tag&&row.value===value&&similar(row.patch,patch);
      if(same&&row.frame===this.frame){this.rows.set(id,row);return null}
      const votes=same?Math.min(row.votes+1,5):1;
      this.rows.set(id,{tag,value,patch:same?row.patch:patch,frame:this.frame,at:this.at,votes});
      if(votes<2)return null;
      this.used++;
      return {value,estimated:true,retry19:votes,source:'再認識で一致（推定）'};
    }
  }
  return {Retry,candidate,similar};
})();
if(typeof module!=='undefined')module.exports=WBRev19;
