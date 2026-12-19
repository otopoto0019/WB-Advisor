"""Phase 1 server-side check for browser evidence. Not an authenticity proof."""
import argparse,json
from pathlib import Path
from rl_api import RESOURCES,UNIT_FIELDS
from turn_planner import PLAYER_KEYS,UNIT_KEYS
FORMAT='wb-state-sync-v1'
P=(*RESOURCES,'deck_size','shadows',*PLAYER_KEYS,'played_costs','artifacts','faith_cards','destroyed','dead_amulets','crests')
H=('id','cost','boosts','atk','hp','fusion','materials','fusion_turn','temporary','rush','storm','bane','granted_ward','discount','fused','fused_this_turn','drain')
U=('id',*UNIT_FIELDS,'silenced',*UNIT_KEYS)
Z=('hand','players.0.board','players.1.board')
def get(d,path):
    for k in path.split('.'):
        if isinstance(d,list):d=d[int(k)]
        elif isinstance(d,dict):d=d.get(k)
        else:return None
    return d
def value(d,p):
    v=get(d,p)
    return [o['id'] for o in v] if p in Z else v
def fields(d):
    a=['seat','mulligan','hand']
    if d['mulligan']:return a+[f'hand.{i}.id' for i in range(len(d['hand']))]
    a+=['history']
    for i in range(2):
        p=f'players.{i}';a += [p+'.board',*(p+'.'+k for k in P)]
        if i:a.append(p+'.hand_size')
    for z in Z:
        for i,o in enumerate(get(d,z)):
            keys=H if z=='hand' else ('id','count','used','stage') if 'count' in o else U
            a.extend(f'{z}.{i}.{k}' for k in keys if not(z=='hand' and k in ('materials','fusion_turn') and not o.get('fusion')))
    return a
def same(a,b):return json.dumps(a,sort_keys=True,ensure_ascii=False)==json.dumps(b,sort_keys=True,ensure_ascii=False)
def inspect(d):
    m=d.get('_sync')
    if m is None:return dict(mode='manual',ready=True,issues=[])
    if m.get('format')!=FORMAT or m.get('mode') not in ('observed','restored','simulation') or not isinstance(m.get('fields'),dict):raise ValueError('追跡情報形式不正')
    if type(m.get('revision')) is not int or type(m.get('nextId')) is not int:raise ValueError('追跡番号不正')
    ids=[o.get('_instance') for z in Z for o in get(d,z)]
    if any(not isinstance(x,str) or not x.startswith('c') or not x[1:].isdigit() or not 0<int(x[1:])<m['nextId'] for x in ids) or len(set(ids))!=len(ids):raise ValueError('カード個体ID不正')
    issues=[]
    for p in fields(d):
        r=m['fields'].get(p,{})
        if r.get('status')!='confirmed' or not same(r.get('value'),value(d,p)):
            issues.append(dict(path=p,status=r.get('status','unknown') if same(r.get('value'),value(d,p)) else 'unknown'))
    for i,h in enumerate(d['hand']):
        if h.get('fusion') and (not isinstance(h.get('materials'),list) or not h['materials'] or type(h.get('fusion_turn')) is not int):
            issues.append(dict(path=f'hand.{i}.fusion',status='missing_exact_fusion'))
    if d['mulligan']:
        if len(d['hand'])!=4:issues.append(dict(path='hand',status='invalid_mulligan_size'))
    else:
        for i,p in enumerate(d['players']):
            for k,lo,hi in [('hp',1,999),('max_hp',1,999),('pp',0,11),('maxpp',0,10),('ep',0,2),('sep',0,2),('turn',0,999),('deck_size',0,999),('shadows',0,999)]:
                if k in p and (type(p[k]) is not int or not lo<=p[k]<=hi):issues.append(dict(path=f'players.{i}.{k}',status='invalid_value'))
            if type(p.get('hp')) is int and type(p.get('max_hp')) is int and p['hp']>p['max_hp']:issues.append(dict(path=f'players.{i}.hp',status='contradiction'))
        for i,h in enumerate(d['hand']):
            if h.get('fusion') not in (0,1,2):issues.append(dict(path=f'hand.{i}.fusion',status='invalid_value'))
            if h.get('fusion') and type(h.get('fusion_turn')) is int and type(d['players'][0].get('turn')) is int and ((h['fusion_turn']==d['players'][0]['turn'])!=(h['fusion']==2) or h['fusion_turn']>d['players'][0]['turn']):issues.append(dict(path=f'hand.{i}.fusion_turn',status='contradiction'))
    entry=d.get('_phase4',{}).get('turns',{}).get('1:'+str(d['players'][1].get('turn')), {})
    if not d['mulligan'] and entry.get('complete') and (entry.get('total')!=len(d['history']) or any(not same(entry.get('rows',{}).get(str(i)),row) for i,row in enumerate(d['history']))):
        issues.append(dict(path='history',status='history_conflict'))
    candidates=m.get('candidates',[])
    if not isinstance(candidates,list):raise ValueError('個体候補形式不正')
    for c in candidates:issues.append(dict(path=c['path'],status='identity_unresolved'))
    return dict(mode=m['mode'],ready=not issues and m['mode']=='observed',issues=issues)
def require(d):
    report=inspect(d)
    if not report['ready'] and d.get('_sync',{}).get('reference') is not True:raise ValueError(f"未確認の状態 {len(report['issues'])}件。Phase 1で確認、または参考推論を明示的に選択してください。")
    return report

def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('state',type=Path,help='状態JSON（Phase 1保存形式または編集局面）');a=p.parse_args();d=json.loads(a.state.read_text(encoding='utf-8-sig'));d=d['state'] if d.get('format')==FORMAT else d;r=inspect(d);print(json.dumps(r,ensure_ascii=False,indent=2));return 0 if r['ready'] else 1
if __name__=='__main__':raise SystemExit(main())
