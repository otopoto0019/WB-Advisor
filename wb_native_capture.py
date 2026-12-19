"""Stage7 experimental native capture. No model/recognition dependencies."""
from __future__ import annotations
from collections import deque
from dataclasses import dataclass
from threading import Condition, Event, Thread
from time import monotonic_ns, monotonic
from typing import Callable, Optional
import math

@dataclass(frozen=True)
class Frame:
    seq: int
    captured_ns: int  # local monotonic time at completion, not OS presentation time
    width: int
    height: int
    rgb: bytes
    grab_ms: float

@dataclass(frozen=True)
class Read:
    frame: Optional[Frame]
    missed: int = 0
    status: str = 'ok'

class Capture:
    """Single producer, bounded FIFO history, independent reader cursors.
    One-shot lifecycle; create a new Capture and reset cursors on reconnection.
    Backend factory and all backend methods execute in the producer thread.
    """
    def __init__(self, factory: Callable, fps=20, capacity=3, size=(1920,1080)):
        if not math.isfinite(fps) or not 0 < fps <= 120 or not 1 <= capacity <= 16:
            raise ValueError('fps must be 0..120; capacity 1..16')
        if len(size)!=2 or any(not isinstance(v,int) or v<=0 for v in size):
            raise ValueError('invalid size')
        self.factory, self.period, self.size = factory, 1/fps, size
        self.frames = deque(maxlen=capacity)
        self.cv, self.stop_event = Condition(), Event()
        self.thread = None
        self.state, self.error = 'idle', None
        self.seq = self.evicted = self.no_new = self.attempts = self.overruns = 0

    def start(self):
        with self.cv:
            if self.state != 'idle': raise RuntimeError('one-shot capture')
            self.state = 'starting'
            self.thread = Thread(target=self._run, daemon=True, name='wb-native-capture')
            self.thread.start()
        return self

    def _run(self):
        backend = None
        try:
            backend = self.factory()
            with self.cv:
                if self.stop_event.is_set(): return
                self.state = 'running'; self.cv.notify_all()
            due = monotonic()
            while not self.stop_event.is_set():
                begin = monotonic_ns()
                data = backend.grab()
                end = monotonic_ns()
                with self.cv:
                    if self.stop_event.is_set(): break
                    self.attempts += 1
                    if data is None:
                        self.no_new += 1
                    else:
                        w,h,rgb = data
                        if (w,h)!=self.size or not isinstance(rgb,bytes) or len(rgb)!=w*h*3:
                            raise ValueError(f'bad frame size or RGB payload: {w}x{h}, expected {self.size}')
                        self.seq += 1
                        if len(self.frames)==self.frames.maxlen: self.evicted += 1
                        self.frames.append(Frame(self.seq,end,w,h,rgb,(end-begin)/1e6))
                    self.cv.notify_all()
                due += self.period
                now = monotonic()
                if due < now:
                    with self.cv: self.overruns += 1
                    due = now + self.period  # no catch-up bursts
                self.stop_event.wait(max(0,due-monotonic()))
        except Exception as exc:
            with self.cv:
                self.state, self.error = 'error', f'{type(exc).__name__}: {exc}'
                self.frames.clear(); self.cv.notify_all()
        finally:
            if backend is not None:
                try: backend.close()
                except Exception as exc:
                    with self.cv:
                        self.state, self.error = 'error', f'close: {exc}'
            with self.cv:
                if self.state!='error': self.state='stopped'
                self.frames.clear(); self.cv.notify_all()

    def read(self, after=0, timeout=1.0, max_age_ms=250, latest=False):
        """No stale result; status timeout/stale/error/stopped must not update state.
        Missed counts sequence gaps among published frames, not unseen OS frames.
        """
        if after<0 or timeout<0 or max_age_ms<=0: raise ValueError('invalid read parameters')
        deadline=monotonic()+timeout
        with self.cv:
            while True:
                if self.state in ('idle','error','stopping','stopped'): return Read(None,status=self.state)
                if after>self.seq: return Read(None,status='invalid_cursor')
                choices=[f for f in self.frames if f.seq>after]
                fresh=[f for f in choices if (monotonic_ns()-f.captured_ns)/1e6<=max_age_ms]
                if fresh:
                    f=fresh[-1] if latest else fresh[0]
                    return Read(f,f.seq-after-1)
                remain=deadline-monotonic()
                if remain<=0: return Read(None,status='stale' if choices else 'timeout')
                self.cv.wait(remain)

    def stats(self):
        with self.cv:
            return dict(state=self.state,error=self.error,published=self.seq,attempts=self.attempts,
                        evicted=self.evicted,no_new=self.no_new,overruns=self.overruns,
                        buffered=len(self.frames),capacity=self.frames.maxlen,
                        buffer_rgb_bytes=sum(len(f.rgb) for f in self.frames))

    def close(self, timeout=3):
        self.stop_event.set()
        with self.cv:
            if self.state=='idle': self.state='stopped'
            elif self.state not in ('error','stopped'): self.state='stopping'
            self.frames.clear(); self.cv.notify_all()
        if self.thread is not None: self.thread.join(timeout)
        return self.thread is None or not self.thread.is_alive()

class MSSBackend:
    def __init__(self, monitor=1):
        import mss
        self.cap=mss.mss()
        try:
            if not 1<=monitor<len(self.cap.monitors): raise ValueError('MSS monitor index out of range (1-based)')
            self.monitor=self.cap.monitors[monitor]
        except Exception:
            self.cap.close(); raise
    def grab(self):
        shot=self.cap.grab(self.monitor)
        return shot.width,shot.height,bytes(shot.rgb)
    def close(self): self.cap.close()

class DXGIBackend:
    def __init__(self, device=0, output=0):
        import dxcam
        self.cam=dxcam.create(device_idx=device,output_idx=output,output_color='RGB')
        if self.cam is None: raise RuntimeError('DXcam create failed')
    def grab(self):
        frame=self.cam.grab()  # None = no new desktop image
        if frame is None: return None
        h,w,c=frame.shape
        if c!=3: raise ValueError('expected RGB')
        return w,h,frame.tobytes()
    def close(self): self.cam.release()

class SyntheticBackend:
    def __init__(self,size=(1920,1080)):
        self.size=size; self.n=0
    def grab(self):
        self.n+=1
        w,h=self.size
        return w,h,bytes((self.n%256, 70, 180))*(w*h)
    def close(self): pass
