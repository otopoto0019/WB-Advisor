"""Explicit, local-only native capture session. Raw RGB, no disk writes."""
import secrets
from threading import RLock, Event, Thread
from time import monotonic, monotonic_ns
from wb_native_capture import Capture, MSSBackend, DXGIBackend

class NativeBridge:
    def __init__(self, factory, fps=10, capacity=3, lease=15, size=(1920,1080)):
        self.factory,self.fps,self.capacity,self.lease,self.size=factory,fps,capacity,lease,size
        self.lock=RLock(); self.cap=None; self.token=None; self.deadline=0
        self.done=Event(); self.reaper=Thread(target=self._expire,daemon=True); self.reaper.start()
    def _expire(self):
        while not self.done.wait(.25):
            with self.lock:
                if self.token and monotonic()>self.deadline:self._stop()
    def _stop(self):
        self.token=None
        if self.cap and self.cap.close(timeout=.5):self.cap=None
    def start(self):
        with self.lock:
            if self.done.is_set():raise RuntimeError('bridge closed')
            if self.token:raise RuntimeError('native capture already connected')
            if self.cap:
                self._stop()
                if self.cap:raise RuntimeError('previous capture still stopping')
            self.cap=Capture(self.factory,self.fps,self.capacity,self.size).start()
            self.token=secrets.token_urlsafe(32); self.deadline=monotonic()+self.lease
            return {'token':self.token,'width':self.size[0],'height':self.size[1]}
    def _authorize(self,token):
        if not isinstance(token,str) or not self.token or not secrets.compare_digest(token,self.token):raise PermissionError('invalid capture session')
        if monotonic()>self.deadline:
            self._stop();raise PermissionError('capture session expired')
    def frame(self,token,after,latest):
        if type(after) is not int or after<0 or type(latest) is not bool:raise ValueError('invalid cursor or mode')
        with self.lock:
            self._authorize(token); self.deadline=monotonic()+self.lease; cap=self.cap
        read=cap.read(after=after,timeout=.12,max_age_ms=250,latest=latest)
        with self.lock:
            self._authorize(token)
            if self.cap is not cap:raise PermissionError('capture replaced')
            stats=cap.stats()
        if read.status in ('error','stopped','stopping','invalid_cursor'):raise RuntimeError(stats['error'] or read.status)
        if read.frame is None:return {'status':read.status},None
        f=read.frame
        age=(monotonic_ns()-f.captured_ns)/1e6
        if age>250:return {'status':'stale'},None
        return {'status':'ok','seq':f.seq,'missed':read.missed,'age_ms':age,'width':f.width,'height':f.height},f.rgb
    def stop(self,token):
        with self.lock:
            self._authorize(token);self._stop()
    def close(self):
        self.done.set()
        with self.lock:self._stop()
        self.reaper.join(1)

# Native routes use an explicit JSON POST and require same-origin browser requests.
# No CORS, no screenshot GET endpoint, no capture until /native/start.
def handle_native(h,bridge,origin):
    import json
    from urllib.parse import urlsplit
    if (not bridge or h.headers.get('Origin')!=origin or h.headers.get('Host')!=urlsplit(origin).netloc
            or h.headers.get('Content-Type')!='application/json' or h.headers.get('Sec-Fetch-Site','same-origin')!='same-origin'):
        h.send_error(403);return
    try:
        n=int(h.headers.get('Content-Length','0'))
        if not 0<n<=4096:raise ValueError('invalid body length')
        d=json.loads(h.rfile.read(n))
        if h.path=='/native/start':h.reply(bridge.start());return
        if h.path=='/native/stop':bridge.stop(d.get('token'));h.reply({'status':'stopped'});return
        if h.path!='/native/frame':h.send_error(404);return
        meta,rgb=bridge.frame(d.get('token'),d.get('after'),d.get('latest'))
        if rgb is None:h.reply(meta);return
        h.send_response(200);h.send_header('Content-Type','application/octet-stream');h.send_header('Cache-Control','no-store')
        h.send_header('X-WB-Frame',json.dumps(meta,separators=(',',':')));h.send_header('Content-Length',str(len(rgb)));h.end_headers();h.wfile.write(rgb)
    except PermissionError:h.send_error(403)
    except (BrokenPipeError,ConnectionResetError):pass
    except Exception as e:h.reply({'status':'error','error':str(e)})
