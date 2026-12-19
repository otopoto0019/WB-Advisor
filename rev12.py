"""Bounded inverse replay. No inferred step becomes authoritative without review."""
import itertools
import time
from collections import deque
import rev11 as v
import vision5_replay as replay
import vision8_search as search
import state_sync as ss
import phase4_sync as p4

def verification(t,net):
    try:
        return dict(model=net.audit_file_sha256,fingerprint=v.fingerprint(t,net))
    except (AttributeError,ValueError,RuntimeError,IndexError,KeyError,TypeError) as exc:
        return dict(error=str(exc))

def second(req):
    """Use the public action in a fresh engine. No private deck order leaves here."""
    if req.get('seat')!=1 or req.get('pass_confirmed'):raise ValueError('後攻の相手プレイを指定してください')
    public=p4.history(req['history'])
    if not 1<=len(public)<=5:raise ValueError('先攻1ターン目の使用カードが必要です')
    # Reuse opening validation and construct the pre-draw deck.
    v.opening(dict(req,pass_confirmed=True))
    cards=list(v.tp.DECKS[req['deck']])
    for i in req['hand']+[req['draw']]:cards.remove(i)
    env=v.ShadowverseEnv();env.reset(0);g=env._game
    enemy,me=g.players
    me.hand=req['hand'].copy();me.deck=cards+[req['draw']]
    me.faith_cards=set(v.tp.DECKS[req['deck']])&v.remaining_effects.FAITH
    # Placeholders model counts only. Reject private deck access and random effects.
    enemy.faith_cards=set()
    filler=10001110
    enemy.hand=[r['id'] for r in public]+[filler]*(5-len(public))
    enemy.deck=p4.Hidden([0]*35)
    enemy.turn=1;enemy.pp=enemy.maxpp=1;enemy.own_turn=True
    g.active=0;g.rng=p4.NoRandom()
    original=g.draw_at
    def guard(player,idx):
        # A lone Insight only increases the private hand count. Empty field and
        # no crests exclude public draw triggers. No private ID enters a feature.
        if (player is enemy and idx==-1 and len(public)==1 and public[0]['id']==10031310
                and not enemy.board and not enemy.crests and len(enemy.deck) and len(enemy.hand)<9):
            list.pop(enemy.deck);enemy.hand.append(filler);return filler
        if player is not me or g.active!=1 or idx!=-1:raise ValueError('非公開ドローを含むため通常の入力を使ってください')
        return original(player,idx)
    g.draw_at=guard
    g.end_private_cleanup=lambda zone:zone is not enemy.deck
    for row in public:
        op='alternative' if row['form'] in ('accelerate','crystallize') else 'play'
        moves=[a for a in g.moves() if a[:2]==(op,0)]
        if len(moves)!=1 or len(moves[0])!=2:raise ValueError('対象選択・未対応行動またはPP不足です')
        g.step(moves[0])
        cid,_,form,paid=g.last_public_play
        if (cid,form,paid)!=(row['id'],row['form'],row['pp']):raise ValueError('形態か消費PPが一致しません')
    g.step(('end',))
    first=public[0]['id']
    expected=5-len(public)+({10031310:1,10931310:3}.get(first,0) if len(public)==1 else 0)
    if (g.active!=1 or list(map(int,me.hand))!=req['hand']+[req['draw']] or len(enemy.hand)!=expected
            or list(map(int,enemy.hand[:5-len(public)]))!=[filler]*(5-len(public))):
        raise ValueError('手札の変化を確認できません')
    d=replay.snapshot(g,1,dict(players=[{},{}],history=public,deck=req['deck']))
    d['history']=public;d['draws']=[]
    d['players'][0]['played_cards']=[]
    d['players'][1]['played_cards']=[dict(id=i,count=n) for i,n in v.Counter(r['id'] for r in public).items()]
    return d

def branches(request,obs):
    if request['kind']=='draw':
        # Visible hand only. A burnt, discarded or already played draw is not observable.
        yield from dict.fromkeys(reversed(obs['hand']))
    elif request['kind'] in ('choice','sample') and request['count']<=3:
        for indices in itertools.permutations(range(len(request['candidates'])),request['count']):
            yield list(indices)

def trace(before,steps,observed,net=None,*,limit=180,seconds=.85):
    if not v.audit(before)['ready']:raise ValueError('開始状態の確認が必要です')
    if (not isinstance(observed,dict) or len(observed)>160 or
        not all(k in observed for k in (*ss.Z,'players.0.pp')) or
        any(not search.valid_path(k) or not search.valid_value(k,x) for k,x in observed.items())):
        raise ValueError('手札・両盤面の全IDとPPを再取得してください')
    root=replay.replay(before,steps)
    pending=root['status']=='waiting'
    if not pending and root['status']!='ready':raise ValueError('未完了の行動があります')
    def fits(d):
        return all((x:=search.observation(d,k)) is not search.MISSING and ss.same(x,val) for k,val in observed.items())
    if not pending and fits(root['state']):return dict(unchanged=True,matches=[],paths=[],formal=False)
    deadline=time.monotonic()+seconds
    queue=deque();paths=[];effects=[];tested=0;partial=False
    def expand(prefix,q):
        nonlocal partial
        for action in q['actions']:
            if action[0] in ('end','replace'):continue
            if len(queue)>=limit:partial=True;break
            queue.append(prefix+[dict(action=action,answers=[])])
    if pending:
        queue.append(steps[-1:]);steps=steps[:-1]
    else:expand([],root)
    while queue and tested<limit and time.monotonic()<deadline and len(paths)<12:
        path=queue.popleft();tested+=1
        try:q=replay.replay(before,steps+path)
        except (KeyError,ValueError,IndexError,RuntimeError,p4.Unobservable):
            partial=True;continue
        if q['status']=='waiting':
            req=q['request'];last=path[-1]
            if req['kind']=='draw' or len(last['answers'])>=4:partial=True
            if len(last['answers'])>=4:continue
            values=list(itertools.islice(branches(req,observed),25))
            if not values or len(values)>24:partial=True
            for value in reversed(values[:24]):
                if len(queue)>=limit:partial=True;break
                queue.appendleft(path[:-1]+[dict(action=last['action'],answers=last['answers']+[dict(request=req,value=value)])])
            continue
        if q['status']!='ready':partial=True;continue
        if fits(q['state']):
            paths.append(path)
            if net is not None and len(paths)<=8:
                try:
                    scored=replay.replay(before,steps+path,net,with_lethal=False)
                    if scored['rows']:effects.append((scored['actions'],scored['actions'][scored['rows'][0][2]]))
                except (ValueError,KeyError,RuntimeError,IndexError,p4.Unobservable):pass
        elif not pending and len(path)<3:expand(path,q)
    return dict(paths=paths,matches=[p[0]['action'] for p in paths if len(p)==1 and not p[0]['answers']],
                tested=tested,incomplete=partial or bool(queue),formal=False,evaluated=len(effects),
                same_top=len(effects)>1 and all(e[1]==effects[0][1] for e in effects),
                same_legal=len(effects)>1 and all(e[0]==effects[0][0] for e in effects))

