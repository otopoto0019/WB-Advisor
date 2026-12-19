/* Bounded FIFO, at most one Worker request in flight. Candidate evidence only.
 Overflow invalidates all outstanding evidence, rather than inventing continuity. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.WBFrameQueue=api})(globalThis,()=>{
'use strict';
class Queue{
 constructor({send,result,gap,capacity=3,maxAge=2500,clock=()=>performance.now()}){
  this.send=send;this.result=result;this.gap=gap;this.capacity=capacity;this.maxAge=maxAge;this.clock=clock;
  this.generation=0;this.seq=0;this.wait=[];this.active=null;
  this.stats={submitted:0,completed:0,dropped:0,stale:0,errors:0,highWater:0,workerMs:0};
 }
 invalidate(reason,notify=true){
  this.generation++;this.stats.dropped+=this.wait.length+(this.active&&!this.active.cancelled?1:0);
  this.wait=[];if(this.active)this.active.cancelled=true;
  if(notify)this.gap(reason);
 }
 enqueue(frame){
  if(this.wait.length+(this.active?1:0)>=this.capacity)this.invalidate('async_overflow');
  const m={...frame,seq:++this.seq,generation:this.generation,queuedAt:this.clock()};
  this.wait.push(m);this.stats.submitted++;
  this.stats.highWater=Math.max(this.stats.highWater,this.wait.length+(this.active?1:0));
  this.pump();
 }
 pump(){
  if(this.active)return;
  while(this.wait.length){
   const m=this.wait.shift();
   if(this.clock()-m.queuedAt>this.maxAge){this.stats.dropped++;this.invalidate('async_queue_timeout');return}
   this.active=m;
   try{this.send(m)}catch(e){this.fail('async_send_error')}
   return;
  }
 }
 receive(r){
  const m=this.active;
  if(!m||r?.seq!==m.seq||r.generation!==m.generation){this.stats.stale++;return}
  this.active=null;
  if(m.cancelled||m.generation!==this.generation){this.stats.stale++;this.pump();return}
  if(r.error){this.stats.errors++;this.invalidate('async_worker_error');return}
  if(this.clock()-m.queuedAt>this.maxAge){this.stats.dropped++;this.invalidate('async_result_timeout');return}
  this.stats.completed++;this.stats.workerMs+=Number(r.ms)||0;this.result(r,m);this.pump();
 }
 fail(reason){this.stats.errors++;this.invalidate(reason);this.active=null}
 inspect(){return {...this.stats,pending:this.wait.length+(this.active?1:0),generation:this.generation}}
}
return {Queue};
});
