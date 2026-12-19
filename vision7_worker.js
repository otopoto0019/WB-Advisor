/* CPU-only dedicated board recognition worker, no external network. */
'use strict';
self.document={createElement(tag){if(tag!=='canvas')throw Error('canvas only');return new OffscreenCanvas(1,1)}};
importScripts('/capture_vision.js','/phase3_vision.js','/phase3_samples.js',
 '/vision4_position_refs.js','/vision4_position.js','/vision4_number_refs.js','/vision4_number.js',
 '/capture_presets.js','/portal_index.js','/portal_match.js','/vision3_patch_search.js','/vision3_patch_refs.js','/vision7_board.js');
self.onmessage=({data:m})=>{
 const start=performance.now();
 try{
  if(m.type!=='board'||!Number.isInteger(m.w)||!Number.isInteger(m.h)||m.w<1||m.h<1||m.w*m.h>2073600||m.pixels.byteLength!==m.w*m.h*4)throw Error('invalid frame');
  const c=new OffscreenCanvas(m.w,m.h);
  c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(m.pixels),m.w,m.h),0,0);
  WBPosition.setMode(m.settings.position);
  WBPhase3.enabled.value=m.settings.phase3;
  WBPhase3.geometryEnabled.value=m.settings.geometry;
  const snapshot=WBAsyncBoard.read(c,m.regions,m.settings);
  self.postMessage({seq:m.seq,generation:m.generation,snapshot,ms:performance.now()-start});
 }catch(e){self.postMessage({seq:m.seq,generation:m.generation,error:String(e),ms:performance.now()-start})}
};
