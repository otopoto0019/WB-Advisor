"""Stage 3 card search: CPU-only appearance retrieval and ORB verification.
Real references only from reviewed development crops; optional verified public PNGs.
Never infer evolution state from image variant. No network access at recognition time.
"""
import argparse, base64, hashlib, json, math, time, zipfile
from functools import lru_cache
from pathlib import Path
from io import BytesIO
from collections import Counter, defaultdict
import numpy as np
from PIL import Image
try:
    import cv2
except ModuleNotFoundError:
    cv2 = None

ROOT=Path(__file__).resolve().parent
if cv2 is not None:
    cv2.setNumThreads(1)
KINDS={'hand_id':'hand','board_id':'board','manual_board':'board','opening_id':'opening'}
VIEWS={'hand':('hand','edge','art'),'board':('board','center','icon','art'),'opening':('opening','art','full')}
def load(p):return json.loads(Path(p).read_text(encoding='utf-8'))
def save(p,v):Path(p).write_text(json.dumps(v,ensure_ascii=False,separators=(',',':'),allow_nan=False),encoding='utf-8')
def sha(data):return hashlib.sha256(data).hexdigest()
class Dataset:
    def __init__(self,path):
        self.path=Path(path)
        self.z=zipfile.ZipFile(path) if self.path.is_file() else None
    def read(self,n):
        if self.z:return self.z.read(n)
        target=(self.path/n).resolve()
        if not target.is_relative_to(self.path.resolve()):raise ValueError('unsafe path')
        return target.read_bytes()
    def json(self,n):return json.loads(self.read(n))
    def close(self):
        if self.z:self.z.close()
def image(b):
    with Image.open(BytesIO(b)) as im:
        if im.width*im.height>20000000:raise ValueError('image too large')
        return np.asarray(im.convert('RGB'))
def resized(a,w,h):return cv2.resize(a,(w,h),interpolation=cv2.INTER_AREA if a.shape[0]>=h and a.shape[1]>=w else cv2.INTER_LINEAR)
def features(a):
    # 12x12 RGB appearance, with independent texture comparison over visible cells.
    rgb=resized(a,12,12).astype(np.float32)
    return np.round(rgb/8).astype(np.uint8).flatten().tolist()
def portal_index():
    return json.loads((ROOT/'portal_index.js').read_text(encoding='utf-8').split('=',1)[1].strip().rstrip(';'))
def orb(a):
    # Preserve aspect to avoid distorting keypoint geometry.
    h,w=a.shape[:2];f=200/max(w,h);a=resized(a,max(8,round(w*f)),max(8,round(h*f)))
    g=cv2.cvtColor(a,cv2.COLOR_RGB2GRAY)
    detector=cv2.ORB_create(nfeatures=260,edgeThreshold=8,patchSize=15,fastThreshold=8)
    kp,ds=detector.detectAndCompute(g,None)
    return np.asarray([k.pt for k in kp],dtype=np.float32),ds
def local(q,r):
    p,d=q;t,e=r
    if d is None or e is None or len(d)<6 or len(e)<6:return (0,0,0.)
    pairs=cv2.BFMatcher(cv2.NORM_HAMMING).knnMatch(d,e,k=2)
    good=[a for row in pairs if len(row)==2 for a,b in [row] if a.distance<.76*b.distance and a.distance<=60]
    # Require distinct destination keypoints and geometric agreement.
    good=sorted(good,key=lambda a:a.distance)
    unique={}
    for a in good:unique.setdefault(a.trainIdx,a)
    good=list(unique.values())
    if len(good)<6:return (len(good),0,0.)
    src=np.array([p[a.queryIdx] for a in good]);dst=np.array([t[a.trainIdx] for a in good])
    try:H,mask=cv2.findHomography(src,dst,cv2.RANSAC,4.0,maxIters=500)
    except cv2.error:return (len(good),0,0.)
    if H is None or mask is None:return (len(good),0,0.)
    n=int(mask.sum());spread=float(cv2.contourArea(cv2.convexHull(src[mask.ravel()>0]))) if n>=3 else 0.
    return len(good),n,spread
def local_hit(good,n,spread):return n>=8 and n/max(good,1)>=.65 and spread>=100
class Search:
    def __init__(self,refs):
        self.refs=[(i,k,s,origin,np.array(features(a),np.float32),orb(a)) for i,k,s,origin,a in refs]
        self.prepare()
    def prepare(self):
        self.groups={}
        for kind in VIEWS:
            inds=[j for j,r in enumerate(self.refs) if r[1]==kind]
            self.groups[kind]=(inds,np.stack([self.refs[j][4] for j in inds]) if inds else np.empty((0,432),np.float32))
    def store(self,path):
        rows=[];features_=[];points=[];descs=[];offset=[0]
        for i,k,s,o,f,(p,d) in self.refs:
            rows.append([i,k,s,o]);features_.append(f)
            if d is not None:points.append(p);descs.append(d)
            offset.append(offset[-1]+(0 if d is None else len(d)))
        # No pickle or executable metadata. Write atomically.
        path=Path(path);tmp=path.with_suffix(path.suffix+'.part')
        with tmp.open('wb') as f:
            np.savez_compressed(f,format=np.array('wb-orb-v1'),rows=np.array(json.dumps(rows,ensure_ascii=False)),
                 features=np.asarray(features_,dtype=np.float32).reshape(-1,432),
                 points=np.concatenate(points) if points else np.empty((0,2),np.float32),
                 descriptors=np.concatenate(descs) if descs else np.empty((0,32),np.uint8),
                 offsets=np.asarray(offset,dtype=np.int64))
        tmp.replace(path)
    @classmethod
    def restore(cls,path):
        with np.load(path,allow_pickle=False) as z:
            if z['format'].item()!='wb-orb-v1':raise ValueError('ORB index format')
            rows=json.loads(z['rows'].item());f=z['features'];p=z['points'];d=z['descriptors'];off=z['offsets']
        if f.shape!=(len(rows),432) or p.shape!=(len(d),2) or d.shape!=(len(p),32) or d.dtype!=np.uint8 or off.shape!=(len(rows)+1,) or off[0]!=0 or off[-1]!=len(d) or np.any(np.diff(off)<0) or not np.isfinite(f).all() or not np.isfinite(p).all():raise ValueError('ORB index shape')
        s=cls.__new__(cls);s.refs=[]
        for j,(i,k,source,origin) in enumerate(rows):
            if type(i) is not int or i<=0 or k not in VIEWS:raise ValueError('ORB row')
            l,r=off[j:j+2];s.refs.append((i,k,source,origin,f[j],(p[l:r],d[l:r] if r>l else None)))
        s.prepare();return s
    def query(self,a,kind,top=12):
        if kind not in VIEWS:raise ValueError('unknown view')
        q=np.asarray(features(a),np.float32)
        inds,bank=self.groups[kind]
        errors=np.sqrt(np.mean((bank-q)**2,axis=1))
        order=np.argsort(errors,kind='stable')
        ranked=[]
        for j in order:
            i,k,s,o,f,od=self.refs[inds[j]]
            ranked.append((float(errors[j]),i,k,s,o,od))
        # One shortlist per distinct card, then verify up to three refs per card.
        ids=list(dict.fromkeys(x[1] for x in ranked))[:top]
        best={};counts=Counter();qo=orb(a)
        for err,i,k,s,o,od in ranked:
            if i not in ids or counts[i]>=3:continue
            counts[i]+=1;g,n,spread=local(qo,od)
            r=dict(id=i,error=round(err,4),matches=g,inliers=n,spread=round(spread,1),source=s,origin=o)
            if i not in best or (n,-err)>(best[i]['inliers'],-best[i]['error']):best[i]=r
        rr=sorted(best.values(),key=lambda x:(-x['inliers'],x['error']))
        h=rr[0] if rr else None
        hit=h['id'] if h and len(ids)>=2 and local_hit(h['matches'],h['inliers'],h['spread']) and h['inliers']-(rr[1]['inliers'] if len(rr)>1 else 0)>=4 else None
        return dict(hit=hit,ranked=rr[:5],candidate_ids=ids)
@lru_cache(maxsize=1)
def cached_index(path,stamp):
    return Search.restore(path)
def verify_batch(payload,index=None):
    if cv2 is None:
        raise RuntimeError("ORB照合には opencv-python-headless が必要です")
    # Local loopback API, explicitly requested by the player. Never edits state.
    if not isinstance(payload,dict) or not isinstance(payload.get('items'),list) or not 1<=len(payload['items'])<=19:raise ValueError('invalid crop batch')
    items=payload['items'];seen=set();decoded=[]
    for row in items:
        key=row.get('key');kind=row.get('kind');png=row.get('png')
        if not isinstance(key,str) or not 1<=len(key)<=40 or key in seen or kind not in VIEWS or not isinstance(png,str) or len(png)>350000:raise ValueError('invalid crop')
        seen.add(key)
        b=base64.b64decode(png,validate=True)
        with Image.open(BytesIO(b)) as im:
            if im.format!='PNG' or min(im.size)<8 or max(im.size)>320:raise ValueError('invalid PNG crop')
            a=np.asarray(im.convert('RGB'))
        decoded.append((key,kind,a))
    if index is None:
        path=ROOT/'vision3_orb_index.npz'
        index=cached_index(str(path),path.stat().st_mtime_ns)
    results=[]
    for key,kind,a in decoded:
        results.append(dict(key=key,**index.query(a,kind)))
    return dict(results=results,confirmed=False)

