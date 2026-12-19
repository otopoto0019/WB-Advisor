"""State evidence, checked opening and diagnostic own-turn action matching."""
import time, hashlib
from collections import Counter
import state_sync as ss
import turn_planner as tp
import phase4_sync as p4
import vision5_replay as replay
import vision8_search as search
from rl_api import ShadowverseEnv, RESOURCES, encode_state, VOCAB
from catalog import CARDS
import mechanics
import remaining_effects
import policy
import torch

def group(path):
    if path=='history':return '相手の直前ターン'
    if path in ('seat','mulligan'):return '対戦条件'
    if path.startswith('hand'):return '手札'
    if '.board' in path:return '自分の場' if path.startswith('players.0') else '相手の場'
    if path.endswith('.crests'):return 'クレスト'
    if path.rsplit('.',1)[-1] in (*RESOURCES,'deck_size','hand_size','shadows'):
        return '自分の数値' if path.startswith('players.0') else '相手の数値'
    return '効果・合法手の補助情報'

def audit(d):
    m=d.get('_sync') or {}
    report=ss.inspect(d)
    issues={i['path']:i['status'] for i in report['issues']}
    groups={}
    for path in dict.fromkeys(ss.fields(d)):
        item=m.get('fields',{}).get(path,{})
        status=issues.get(path,'confirmed' if m else 'unverified_manual')
        groups.setdefault(group(path),[]).append(dict(path=path,status=status,
            value=ss.value(d,path),source=item.get('source','manual')))
    gaps=d.get('_phase4',{}).get('gaps',[])
    turn=d['players'][1]['turn']
    entry=d.get('_phase4',{}).get('turns',{}).get('1:'+str(turn),{})
    history='unverified'
    if d.get('mulligan'):history='not_applicable'
    elif issues.get('history')=='history_conflict':history='conflict'
    elif 'history' not in issues and m:
        history='reviewed'
        if entry.get('complete'):
            rows=entry.get('rows',{})
            history='ordered' if entry.get('complete') and entry.get('total')==len(d['history']) and all(
                rows.get(str(i))==v for i,v in enumerate(d['history'])) else 'conflict'
    return dict(history_status=history,opponent_turn=turn,groups=groups,mode=report['mode'],ready=bool(m) and report['ready'] and history!='conflict',
                gaps=len(gaps),issues=report['issues'],history_size=len(d.get('history',[])))

def opening(req):
    # The only supported opponent opening here is a verified pass.
    seat=req['seat'];ids=req['hand'];deck=req['deck'];draw=req['draw']
    if type(seat)!=int or seat not in (0,1) or deck not in tp.DECKS:raise ValueError('先後・デッキを確認してください')
    if seat and req.get('pass_confirmed') is not True:raise ValueError('後攻は相手の初手が無行動の場合のみ対応')
    if not isinstance(ids,list) or len(ids)!=4 or any(type(i)!=int or i not in VOCAB or i not in CARDS for i in ids+[draw]):
        raise ValueError('交換後の4枚と最初のドローを確認してください')
    cards=list(tp.DECKS[deck])
    if len(cards)!=40 or Counter(ids+[draw])-Counter(cards):raise ValueError('選択デッキと手札・ドロー枚数が矛盾しています')
    for i in ids+[draw]:cards.remove(i)
    env=ShadowverseEnv();env.reset(0);g=env._game
    me,enemy=g.players[seat],g.players[1-seat]
    # Never retain the dummy opponent deck or engine RNG order in the editor.
    enemy.faith_cards=set()
    enemy.hand=[0]*4;enemy.deck=[0]*36
    me.hand=ids.copy();me.deck=cards+[draw];me.faith_cards=set(tp.DECKS[deck])&remaining_effects.FAITH
    if seat:
        enemy.turn=1;enemy.pp=enemy.maxpp=1
        enemy.hand.append(enemy.deck.pop())
    g.active=seat;g.start()
    d=replay.snapshot(g,seat,dict(players=[{},{}],history=[],deck=deck))
    for player in d['players']:player['played_cards']=[]
    d['draws']=[]
    return d

class Instances:
    """Local to a disposable replay. Strip hand tags before snapshots/NN observation."""
    def __init__(self,g,seat,before):
        self.g=g;self.seat=seat;self.n=before.get('_sync',{}).get('nextId',1)
        self.units=[];self.hand=[];self.timeline=[]
        self.read(before)
    def new(self):
        k='c'+str(self.n);self.n+=1;return k
    def prepare(self):
        p=self.g.players[self.seat]
        for i,k in enumerate(self.hand):
            if type(p.hand[i]) is int:p.hand[i]=mechanics.HandCard(p.hand[i])
            p.hand[i]._rev11_key=k
    def read(self,base=None):
        p=self.g.players[self.seat]
        first=base if base and base.get('_sync') else None
        hand=[]
        for i,c in enumerate(p.hand):
            k=first['hand'][i].get('_instance') if first else None
            if hasattr(c,'__dict__'):
                tag=vars(c).pop('_rev11_key',None)
                if tag in self.hand:k=tag
            if not k or k in hand:k=self.new()
            hand.append(k)
        self.hand=hand
        groups=[];units=[]
        for j in range(2):
            q=self.g.players[self.seat^j];row=[]
            orig=first['players'][j]['board'] if first else []
            orig=sorted(orig,key=lambda x:'count' in x)
            for i,obj in enumerate(q.board+q.amulets):
                k=orig[i].get('_instance') if orig else next((k for u,k in self.units if u is obj),None)
                if not k:k=self.new()
                row.append(k);units.append((obj,k))
            groups.append(row)
        self.units=units
        self.timeline.append(dict(hand=hand,own=groups[0],opp=groups[1]))

@torch.inference_mode()
def fingerprint(t,net):
    x=policy.policy_inputs(t,net)
    c,a=policy.input_parts(t,net.input_width if hasattr(net,'card_embedding') else net.net[0].in_features,hasattr(net,'card_embedding'))
    buf=[]
    hook=net.net[0].register_forward_pre_hook(lambda _,args:buf.append(args[0].detach().clone()))
    try:net(x)
    finally:hook.remove()
    def digest(v):return hashlib.sha256(v.cpu().contiguous().numpy().tobytes()).hexdigest()
    size=len(encode_state(t,legacy=x.shape[1] in (1148,1188)))
    return dict(legal=p4.plain(t.actions),widths=dict(state=size,history=c.numel()-size,move=a.shape[1],
        api=x.shape[1],linear=buf[0].shape[1]),state=digest(c[:size]),history=digest(c[size:]),
        moves=digest(a),api=digest(x),linear=digest(buf[0]))

def recover(deck,obs):
    """First player only. Require all five possible initial slots to agree."""
    if not isinstance(obs,dict) or any(not search.valid_path(k) or not search.valid_value(k,v) for k,v in obs.items()):
        raise ValueError('観測形式が不正です')
    own,hand=obs.get('players.0.board',[]),obs.get('hand',[])
    if (len(hand)!=4 or len(own)!=1 or obs.get('players.1.board')!=[] or
        obs.get('players.0.pp')!=0 or obs.get('players.0.maxpp')!=1):
        raise ValueError('先攻1ターン目の手札4枚、自場1枚、相手場なし、PP 0/1 が必要です')
    result=None
    for i in range(5):
        ids=hand[:i]+own+hand[i:]
        base=opening(dict(deck=deck,seat=0,hand=ids[:4],draw=ids[4]))
        r=replay.replay(base,[dict(action=['play',i],answers=[])])
        if r['status']!='ready':raise ValueError('結果選択が必要な行動は復元できません')
        d=r['state']
        if result is not None and result!=d:raise ValueError('元の位置によって結果が異なります')
        if any(not ss.same(search.observation(d,k),v) for k,v in obs.items()):
            raise ValueError('観測結果と1手後の状態が一致しません')
        result=d
    result['draws']=[]
    return result

def match(before,steps,observed,net=None):
    if not before.get('_sync') or not audit(before)['ready']:raise ValueError('確認済みの開始状態が必要です')
    if not isinstance(observed,dict) or not 1<=len(observed)<=160:raise ValueError('観測が不足しています')
    obs={k:v for k,v in observed.items() if search.valid_path(k) and search.valid_value(k,v)}
    if len(obs)!=len(observed):raise ValueError('観測値の形式を確認してください')
    if not all(k in obs for k in (*ss.Z,'players.0.pp')):raise ValueError('手札・両盤面の全IDと現在PPが必要です')
    r=replay.replay(before,steps)
    if r['status']!='ready':raise ValueError('未完了の行動があります')
    def fits(s):
        for k,v in obs.items():
            actual=search.observation(s,k)
            if actual is search.MISSING or not ss.same(actual,v):return False
        return True
    if fits(r['state']):return dict(matches=[],unchanged=True,incomplete=False)
    start=time.monotonic();effects=[];matches=[];skipped=0;tested=0
    for a in r['actions']:
        if a[0] in ('end','replace'):continue
        if tested>=80 or time.monotonic()-start>.55:
            skipped+=1;break
        tested+=1
        try:q=replay.replay(before,steps+[dict(action=a,answers=[])])
        except (ValueError,KeyError,IndexError,RuntimeError,p4.Unobservable):
            skipped+=1;continue
        if q['status']!='ready':skipped+=1;continue
        if fits(q['state']):
            matches.append(a)
            if net is not None and len(matches)<=8:
                try:
                    ranked=replay.replay(before,steps+[dict(action=a,answers=[])],net,with_lethal=False)
                    rows=ranked.get('rows') or []
                    if rows:effects.append((ranked['actions'],ranked['actions'][rows[0][2]]))
                except (ValueError,KeyError,IndexError,RuntimeError,p4.Unobservable):pass
    return dict(matches=matches,evaluated=len(effects),same_top=len(effects)>1 and all(e[1]==effects[0][1] for e in effects),
                same_legal=len(effects)>1 and all(e[0]==effects[0][0] for e in effects),skipped=skipped,tested=tested,incomplete=bool(skipped),formal=False)

