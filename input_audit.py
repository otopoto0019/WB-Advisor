"""Phase 0 CPU policy input diagnostics; JSON only, no executable snapshots."""
import argparse, hashlib, json
from pathlib import Path
from collections import Counter
import torch
import policy as tp
import cpu_features as cf
import worker_h2 as wh
from rl_api import ShadowverseEnv
from catalog import CARDS
FORMAT='wb-advisor-audit-v1'
ATOL,RTOL=1e-4,1e-5

def native(x):return json.loads(json.dumps(x,ensure_ascii=False,allow_nan=False))
from input_schema import digest, schema
def identity(net):
    emb=getattr(net,'card_embedding',None); saved=getattr(net,'audit_schema_sha256',None)
    h=hashlib.sha256()
    for k,v in sorted(net.state_dict().items()):
        if not k.startswith('value_net.'):
            a=v.detach().cpu().contiguous();h.update(str((k,str(a.dtype),tuple(a.shape))).encode());h.update(a.numpy().tobytes())
    return dict(file=getattr(net,'audit_file',None),sha256=getattr(net,'audit_file_sha256',None),weights_sha256=h.hexdigest(),api_width=getattr(net,'input_width',net.net[0].in_features),linear_width=net.net[0].in_features,embedding_dim=emb.embedding_dim if emb is not None else 0,checkpoint_schema_sha256=saved,schema_status='unverified_legacy' if saved is None else ('match' if saved==schema()['sha256'] else 'mismatch'))
def action(a):return tuple(action(x) if isinstance(x,list) else x for x in a)
def editor_position(env,t):
    import turn_planner as planner
    h=[dict(id=x['card_id'],form=x['form'],pp=x['paid_pp']) for x in t.observation['opponent_last_turn_plays']]
    d=planner.snapshot(env._game,t.player,dict(players=[{},{}],history=h,seed=0,draws=[]))
    for p in d['players']:p.pop('_deck',None)
    d.update(mulligan=t.observation['mulligan'],seat=t.player)
    return native(d)
def rebuild(r,worker=False):
    if type(r['seed']) is not int or len(r['decks'])!=2 or any(len(d)!=40 or any(type(i) is not int or i<=0 or i not in CARDS for i in d) for d in r['decks']) or len(r['actions'])>2000:raise ValueError('不正なリプレイ')
    env=(wh.WorkerEnv if worker else ShadowverseEnv)(_decks=tuple(tuple(d) for d in r['decks']))
    if worker:env._worker_owns_state=True
    t=env.reset(r['seed'])
    for j,a in enumerate(r['actions']):
        if t.done or action(a) not in t.actions:raise ValueError(f'リプレイ第{j+1}手が不正')
        t=env.step(t.actions.index(action(a)))
    if t.done:raise ValueError('終局済み')
    return env,t
def err(a,b):
    if a.shape!=b.shape:return dict(equal=False,close=False,shape_a=list(a.shape),shape_b=list(b.shape))
    d=(a-b).abs();return dict(equal=bool(torch.equal(a,b)),close=bool(torch.allclose(a,b,atol=ATOL,rtol=RTOL)),max_abs=float(d.max()) if d.numel() else 0.,different_elements=int(torch.count_nonzero(d)))
@torch.inference_mode()
def audit(t,net,source='advisor',recipe=None,worker=None,editor=None,caller_scores=None):
    if any(p.device.type!='cpu' for p in net.parameters()):raise ValueError('CPU専用')
    if t.done or not 0<len(t.actions)<=10000:raise ValueError('候補数が不正')
    ident=identity(net);x=tp.policy_inputs(t,net);c,m=tp.input_parts(t,ident['api_width'],bool(ident['embedding_dim']))
    lin=[];hook=net.net[0].register_forward_pre_hook(lambda _,args:lin.append(args[0].detach().clone()))
    try:s=net(x)
    finally:hook.remove()
    if not torch.isfinite(x).all() or not torch.isfinite(s).all():raise ValueError('非有限値')
    p=s.softmax(0);fast={'status':'not_applicable'}
    if ident['api_width']==1288 and ident['embedding_dim']==8:
        fc,fm=cf.parts(t);f=cf.make_scorer(net);fast=dict(status='checked',context=err(c,fc),moves=err(m,fm))
        if f:
            fs=f(fc.unsqueeze(0),fm,[len(fm)]);fast.update(logits=err(s,fs),probabilities=err(p,fs.softmax(0)),top_equal=int(s.argmax())==int(fs.argmax()))
        if worker is not None:
            wc,wm=wh.parts(worker);fast.update(worker_context=err(c,wc),worker_moves=err(m,wm),worker_actions_equal=t.actions==worker.actions)
            if f:fast['worker_logits']=err(s,f(wc.unsqueeze(0),wm,[len(wm)]))
    if fast['status']=='checked':
        fast['pass']=all(fast[k]['equal'] for k in ('context','moves')) and fast.get('logits',{}).get('close',False) and fast.get('top_equal',False)
        if worker is not None:fast['pass']=fast['pass'] and fast['worker_actions_equal'] and fast['worker_context']['equal'] and fast['worker_moves']['equal'] and fast.get('worker_logits',{}).get('close',False)
    out=dict(format=FORMAT,source=source,model=ident,schema=native(schema()),transition=native(dict(player=t.player,observation=t.observation,actions=t.actions,rewards=t.rewards,done=t.done,winner=t.winner)),input_shape=list(x.shape),context=c.tolist(),moves=m.tolist(),inputs=x.tolist(),linear_inputs=lin[0].tolist(),logits=s.tolist(),probabilities=p.tolist(),ranking=sorted(range(len(t.actions)),key=lambda j:(-float(s[j]),j)),fast_cpu=fast,editor=editor,replay=recipe)
    if caller_scores is not None:out['caller_logits']=err(s,caller_scores.detach().cpu())
    return out

def reference(env,t,net,seed,actions,scores=None,source='compare'):
    r=native(dict(seed=int(seed),decks=[list(map(int,d)) for d in env._decks],actions=actions));_,wt=rebuild(r,True)
    return audit(t,net,source,r,wt,editor_position(env,t),scores)
def replay_report(ref,net):
    validate(ref)
    if not ref.get('replay'):raise ValueError('リプレイなし')
    e,t=rebuild(ref['replay']);_,wt=rebuild(ref['replay'],True)
    return audit(t,net,'simulator_replay',ref['replay'],wt,editor_position(e,t))
def validate(r):
    if r.get('format')!=FORMAT or r['schema']['sha256']!=digest(r['schema']['manifest']):raise ValueError('監査JSON形式・スキーマ不正')
    n=len(r['transition']['actions']);w=r['model']['api_width'];lw=r['model']['linear_width']
    if not 0<n<=10000 or not 0<w<=3000 or not 0<lw<=3000:raise ValueError('監査JSONの形状不正')
    for k,width in [('inputs',w),('linear_inputs',lw)]:
        if len(r[k])!=n or any(len(row)!=width for row in r[k]):raise ValueError('監査入力形状不正')
    if any(len(r[k])!=n for k in ('moves','ranking','logits','probabilities')) or sorted(r['ranking'])!=list(range(n)):raise ValueError('監査出力形状不正')
def differences(a,b,path='',out=None):
    if out is None:out=[]
    if len(out)>=100:return out
    if isinstance(a,dict) and isinstance(b,dict):
        for k in sorted(a.keys()|b.keys()):
            if len(out)>=100:break
            if k not in a or k not in b:out.append(dict(path=path+'.'+k,reference=a.get(k,'<missing>'),actual=b.get(k,'<missing>')))
            else:differences(a[k],b[k],path+'.'+k,out)
    elif isinstance(a,list) and isinstance(b,list):
        if len(a)!=len(b):out.append(dict(path=path+'.length',reference=len(a),actual=len(b)))
        for j,(x,y) in enumerate(zip(a,b)):differences(x,y,f'{path}[{j}]',out)
    elif a!=b or type(a)!=type(b):out.append(dict(path=path,reference=a,actual=b))
    return out
def matrix(a,b):
    x,y=torch.tensor(a,dtype=torch.float32),torch.tensor(b,dtype=torch.float32)
    if not torch.isfinite(x).all() or not torch.isfinite(y).all():raise ValueError('監査JSONの非有限値')
    r=err(x,y)
    if x.shape==y.shape:r['first_differences']=[dict(index=i,reference=float(x[tuple(i)]),actual=float(y[tuple(i)])) for i in (x!=y).nonzero()[:40].tolist()]
    return r
def compare_reports(ref,actual):
    validate(ref);validate(actual)
    ra,aa=ref['transition']['actions'],actual['transition']['actions'];rk,ak=list(map(action,ra)),list(map(action,aa));rc,ac=Counter(rk),Counter(ak)
    common=list(dict.fromkeys(a for a in rk if rc[a]==ac[a]==1));ri={a:i for i,a in enumerate(rk)};ai={a:i for i,a in enumerate(ak)}
    schema_equal=ref['schema']['sha256']==actual['schema']['sha256'];weights_equal=ref['model']['weights_sha256']==actual['model']['weights_sha256'];layout=schema_equal and all(ref['model'][k]==actual['model'][k] for k in ('api_width','linear_width','embedding_dim'))
    od=differences(ref['transition']['observation'],actual['transition']['observation'],'observation')
    out=dict(schema_equal=schema_equal,layout_equal=layout,weights_equal=weights_equal,file_equal=(ref['model']['sha256']==actual['model']['sha256'] if ref['model']['sha256'] and actual['model']['sha256'] else None),seat_equal=ref['transition']['player']==actual['transition']['player'],observation_equal=not od,observation_differences=od,actions_order_equal=rk==ak,actions_multiset_equal=rc==ac,reference_only=native(list((rc-ac).elements())),actual_only=native(list((ac-rc).elements())),shared_unique_actions=len(common),probabilities_comparable=bool(rc==ac and layout and weights_equal))
    if layout:
        out['context']=matrix(ref['context'],actual['context'])
        if common:
            for k in ('moves','inputs','linear_inputs','logits','probabilities'):out[k]=matrix([ref[k][ri[a]] for a in common],[actual[k][ai[a]] for a in common])
            out['top_action_equal']=ra[ref['ranking'][0]]==aa[actual['ranking'][0]]
            out['ranking_equal']=[ra[i] for i in ref['ranking']]==[aa[i] for i in actual['ranking']]
    out['checkpoint_schema_ok']=all(r['model'].get('schema_status')!='mismatch' for r in (ref,actual))
    out['feature_pass']=bool(layout and weights_equal and out['checkpoint_schema_ok'] and out['seat_equal'] and out['actions_order_equal'] and all(out.get(k,{}).get('equal',False) for k in ('context','moves','inputs','linear_inputs')) and all(out.get(k,{}).get('close',False) for k in ('logits','probabilities')) and out.get('top_action_equal'))
    out['pass']=out['feature_pass'] and out['observation_equal']
    out['warnings']=[]
    if any(r['model'].get('schema_status')=='unverified_legacy' for r in (ref,actual)):out['warnings'].append('旧重みに学習時スキーマ署名がないため、元の学習時の語彙・配置は証明できません。')
    if not out['probabilities_comparable']:out['warnings'].append('合法手集合・重み・配置が異なるため確率差は同一条件での比較ではありません。')
    if out['feature_pass'] and not out['observation_equal']:out['warnings'].append('元のObservationには差がありますが、このモデルの入力は一致しました。')
    return out
