"""Bounded own-turn observation reconciliation; diagnostic only, CPU, no guessed draws; confirmed own top-deck draws only.
Replay each branch from the same reviewed baseline to preserve intra-turn engine state.
"""
import itertools
from vision5_replay import Inputs, Need
import argparse, json, re, time, copy
from pathlib import Path
import state_sync as ss
from phase4_sync import Hidden, NoRandom, Unobservable, history
from catalog import CARDS
import turn_planner as tp

Z=ss.Z
PLAYER=re.compile(r'players\.[01]\.(hp|pp|maxpp|ep|sep|turn|hand_size|deck_size|shadows|experiments|rally|combo|extra)')
SLOT=re.compile(r'(hand|players\.[01]\.board)\.([0-8])\.(id|cost|atk|hp|evo|count|spent|fresh|granted_ward|bane|boosts|fusion)')
MISSING=object()

def valid_path(path):
    if not isinstance(path,str):return False
    if path in Z or PLAYER.fullmatch(path):return True
    m=SLOT.fullmatch(path)
    return bool(m and (m[1]=='hand' and m[3] in ('id','cost','atk','hp','boosts','fusion') or m[1]!='hand' and int(m[2])<5 and m[3] not in ('cost','boosts','fusion')))

def valid_value(path,v):
    if path in Z:
        return isinstance(v,list) and len(v)<=(9 if path=='hand' else 5) and all(type(i) is int and i>0 and i in CARDS for i in v)
    k=path.rsplit('.',1)[-1]
    if k=='id':return type(v) is int and v>0 and v in CARDS
    if k in ('spent','fresh','granted_ward','bane','extra'):return type(v) is bool
    lo=-1 if k=='count' else -999 if path.startswith('hand.') and k in ('atk','hp') else 0
    hi={'ep':2,'sep':2,'evo':2,'fusion':2,'pp':11,'maxpp':10,'hand_size':9}.get(k,999)
    return type(v) is int and lo<=v<=hi

def observation(state,path):
    try:
        v=ss.value(state,path)
        return v if v is not None else MISSING
    except (KeyError,IndexError,TypeError):return MISSING

def domains(rows):
    if not isinstance(rows,list) or not 1<=len(rows)<=80:raise ValueError('観測項目は1〜80件')
    result={}
    for row in rows:
        p=row['path']; values=row['values']; hard=row.get('confirmed',False)
        if not valid_path(p) or p in result or type(hard) is not bool:raise ValueError('観測パス不正・重複')
        if not isinstance(values,list) or not 1<=len(values)<=8 or hard and len(values)!=1 or not all(valid_value(p,v) for v in values):raise ValueError('観測候補値不正: '+p)
        if len({json.dumps(v) for v in values})!=len(values):raise ValueError('候補値重複')
        result[p]=(values,hard)
    return result

def evaluate(state,obs):
    # Integer ranking cost, NOT calibrated probability. A mismatch is worse than any listed rank.
    hard=0;score=0;matched=0;unmatched=[]
    for p,(values,confirmed) in obs.items():
        v=observation(state,p)
        rank=next((i for i,x in enumerate(values) if v is not MISSING and ss.same(v,x)),None)
        if rank is None:
            hard+=int(confirmed);score+=len(values)+2;unmatched.append(p)
        else:score+=rank;matched+=1
    return (hard,len(unmatched),score),matched,unmatched

def validate_draws(known_draws):
    if known_draws is None:return ()
    if not isinstance(known_draws,list) or len(known_draws)>9 or any(type(i) is not int or i<=0 or i not in CARDS for i in known_draws):
        raise ValueError('実測ドローは順序付きカードID配列（最大9枚）')
    return tuple(known_draws)


class PublicInputs(Inputs):
    def pick(self,vals,k,kind):
        if any('zone' not in self.describe(x) for x in vals):
            raise Unobservable('公開対象以外の乱数')
        return super().pick(vals,k,kind)

def replay(before,line,known_draws=(),random_answers=None):
    import advisor
    env,_=advisor.environment(copy.deepcopy(before));g=env._game;seat=g.active
    # The editor does not know private zones. Do not read or mutate their contents.
    for j,p in enumerate(g.players):
        p.deck=Hidden([0]*len(p.deck))
        if j!=seat:p.hand=Hidden([0]*len(p.hand))
    g.rng=NoRandom() if random_answers is None else PublicInputs(g,seat,random_answers)
    consumed=0
    original_draw_at=g.draw_at
    original_draw=g.draw
    class ObservedTop(Hidden):
        # A single permitted pop; even the supplied card cannot be read by indexing.
        def pop(self,idx=-1):
            if idx!=-1 or self.used:raise Unobservable('観測外の山札アクセス')
            self.used=True
            return list.pop(self,idx)
    def draw_at(q,index):
        nonlocal consumed
        if q is not g.players[seat] or index!=-1 or consumed>=len(known_draws):
            raise Unobservable('未観測・相手・条件付きドロー')
        if not isinstance(q.deck,Hidden) or isinstance(q.deck,ObservedTop) or not len(q.deck):
            raise Unobservable('山札の状態不一致')
        # Keep the original draw effects (cost adjustment, hand limit, triggers).
        restricted=ObservedTop([0]*(len(q.deck)-1)+[known_draws[consumed]])
        restricted.used=False;q.deck=restricted;consumed+=1
        try:
            result=original_draw_at(q,index)
            if q.deck is not restricted or not restricted.used:raise Unobservable('山札の置換')
            return result
        finally:
            q.deck=Hidden([0]*len(restricted))
    def draw(q,neutral=False):
        if q is not g.players[seat] or neutral:raise Unobservable('相手・条件付きドロー')
        return original_draw(q,False)
    g.draw_at=draw_at;g.draw=draw
    for a in line:
        if a[0] in ('end','replace'):raise Unobservable('手番移行')
        g.step(a)
        if g.active!=seat or g.winner is not None:raise Unobservable('手番移行・終局')
        for j,p in enumerate(g.players):
            if not isinstance(p.deck,Hidden) or (j!=seat and not isinstance(p.hand,Hidden)):raise Unobservable('非公開領域の置換')
    if random_answers is not None and g.rng.used!=len(random_answers):raise Unobservable('乱数列不一致')
    legal=tuple(g.moves())
    # snapshot cannot enumerate hidden decks. Record sizes, clear only after replay is finished.
    sizes=[len(p.deck) for p in g.players]
    for p in g.players:p.deck=[]
    pred=tp.snapshot(g,seat,before)
    for j,p in enumerate(pred['players']):p['deck_size']=sizes[seat^j];p.pop('_deck',None)
    return pred,legal,consumed

def temporal_frames(frames, final_at, final_count, before):
    """Validate chronological observations; timestamps do not imply action counts."""
    if not isinstance(frames,list) or len(frames)>8:raise ValueError('中間画像は最大8件')
    if final_count is not None and (type(final_count) is not int or not 0<=final_count<=3):raise ValueError('確認済み行動数は0〜3')
    if not frames and final_at is None:return []
    if type(final_at) is not int or final_at<0:raise ValueError('最終画像時刻不正')
    previous=-1;previous_count=-1;out=[]
    for f in frames:
        if not isinstance(f,dict):raise ValueError('中間画像形式不正')
        at=f.get('at');count=f.get('action_count')
        if type(at) is not int or not previous<at<final_at:raise ValueError('中間画像時刻は厳密な昇順')
        if count is not None:
            if type(count) is not int or not max(0,previous_count)<=count<=3 or final_count is not None and count>final_count:raise ValueError('中間行動数不正')
            previous_count=count
        o=domains(f['observations'])
        for i in range(2):
            p=f'players.{i}.turn'
            if p not in o or not o[p][1] or o[p][0]!=[ss.value(before,p)]:raise ValueError('中間画像も両者のターン確認が必要')
        if not any(not p.endswith('.turn') for p in o):raise ValueError('中間画像にターン以外の観測が必要')
        out.append((o,count));previous=at
    return out

def search(before,observations,targets,*,depth=3,beam=24,nodes=192,ms=350,frames=None,final_at=None,action_count=None,estimated_action_count=None,estimated_action_range=None,known_draws=None,draw_order_candidates=None,public_random=False,_trial_range=None):
    if type(public_random) is not bool:raise ValueError('public_random must be boolean')
    draws=validate_draws(known_draws)
    for v,lo,hi in ((depth,1,3),(beam,1,64),(nodes,1,512),(ms,10,2000)):
        if type(v) is not int or not lo<=v<=hi:raise ValueError('探索上限不正')
    if draw_order_candidates is not None:
        if draws:raise ValueError('確定ドローと順序候補は同時指定不可')
        orders=validate_draw_orders(draw_order_candidates)
        opts=dict(public_random=public_random,depth=depth,beam=beam,nodes=nodes,ms=ms,frames=frames,final_at=final_at,action_count=action_count)
        primary=search(before,observations,targets,estimated_action_count=estimated_action_count,estimated_action_range=estimated_action_range,**opts)
        if primary['status']!='blocked':
            primary['draw_order_trial']=search_draw_orders(before,observations,targets,orders,**opts)
        return primary
    # A range is a single bounded auxiliary search, not one search per count.
    # The public estimate never restricts the primary search or overrides reviewed counts.
    if estimated_action_range is not None:
        if estimated_action_count is not None:raise ValueError('推定数と区間は同時指定不可')
        if not isinstance(estimated_action_range,list) or len(estimated_action_range)!=2 or any(type(v) is not int for v in estimated_action_range) or not 0<=estimated_action_range[0]<=estimated_action_range[1]<=depth:raise ValueError('推定行動数区間不正')
        opts=dict(public_random=public_random,depth=depth,beam=beam,nodes=nodes,ms=ms,frames=frames,final_at=final_at,known_draws=list(draws))
        primary=search(before,observations,targets,action_count=action_count,**opts)
        if action_count is not None or primary['status']=='blocked':return primary
        try:
            trial=search(before,observations,targets,_trial_range=tuple(estimated_action_range),**opts)
            primary['estimated_range_trial']={'range':estimated_action_range,'result':trial,'warning':'推定区間に限定した別試験。通常探索を置換しない。区間外の真の行動数を排除できない。'}
        except ValueError as exc:
            primary['estimated_range_trial']={'range':estimated_action_range,'status':'skipped','reason':str(exc)}
        return primary
    # Image estimates are advisory. Never replace the unrestricted result or manual count.
    if estimated_action_count is not None:
        if type(estimated_action_count) is not int or not 1<=estimated_action_count<=depth:raise ValueError('推定行動数不正')
        opts=dict(public_random=public_random,depth=depth,beam=beam,nodes=nodes,ms=ms,frames=frames,final_at=final_at,known_draws=list(draws))
        primary=search(before,observations,targets,action_count=action_count,**opts)
        if action_count is not None or primary['status']=='blocked':return primary
        try:
            trial=search(before,observations,targets,action_count=estimated_action_count,**opts)
            primary['estimated_count_trial']={'estimated_action_count':estimated_action_count,'result':trial,'warning':'推定行動数に限定した別試験。通常探索の結果を置換しない。'}
        except ValueError as exc:
            primary['estimated_count_trial']={'estimated_action_count':estimated_action_count,'status':'skipped','reason':str(exc)}
        return primary
    if not before.get('_sync') or not ss.inspect(before)['ready'] or before.get('mulligan') or before.get('stop'):
        return dict(status='blocked',reason='確認済みの自ターン開始局面が必要')
    history(before['history'])
    obs=domains(observations)
    if not isinstance(targets,list) or not 1<=len(targets)<=32 or len(set(targets))!=len(targets) or not all(valid_path(p) for p in targets):raise ValueError('補完対象パス不正')
    # Turn must be explicitly observed, not inferred from the baseline.
    for i in range(2):
        p=f'players.{i}.turn'
        if p not in obs or not obs[p][1] or obs[p][0]!=[ss.value(before,p)]:return dict(status='blocked',reason='両者の同一ターン番号を観測・確認してください')
    if not any(not p.endswith('.turn') for p in obs):return dict(status='blocked',reason='ターン以外の観測が必要')
    timeline=temporal_frames([] if frames is None else frames,final_at,action_count,before)
    if action_count is not None and action_count>depth:raise ValueError('確認済み行動数が探索上限を超えています')
    max_depth=(_trial_range[1] if _trial_range is not None else depth) if action_count is None else action_count
    min_depth=_trial_range[0] if _trial_range is not None else 0
    # A change between consecutive confirmed domains requires at least one action.
    # This is a diagnostic lower bound, not a proof from timestamp or OCR.
    previous={p:([observation(before,p)],True) for p in (timeline[0][0] if timeline else obs) if observation(before,p) is not MISSING}
    lower=0
    for current in [o for o,_ in timeline]+[obs]:
        if any(h and p in previous and previous[p][1] and not ss.same(v[0],previous[p][0][0]) for p,(v,h) in current.items()):lower+=1
        previous=current
    # Require an explicit observation of a zone's ordered IDs before suggesting any positional attribute.
    # Card ID itself can be a candidate; board/hand ordering is engine ordering, not necessarily display ordering.
    start=time.monotonic();stats=dict(public_branches=0,random_cut=False,tested=0,unobservable=0,errors=0,turn_end_excluded=0,beam_dropped=0,budget_stopped=False,depth_frontier=0,draw_incomplete_matches=0,draw_consuming_prefixes=0)
    exact=[];nearest=None;best_preview=[]
    def expired():return (time.monotonic()-start)*1000>=ms or stats['tested']>=nodes
    def visit(line,progress,answers=()):
        nonlocal nearest,best_preview
        stats['tested']+=1
        try:state,legal,consumed=replay(before,line,draws,answers) if public_random else replay(before,line,draws)
        except Unobservable:stats['unobservable']+=1;return None
        except (ValueError,KeyError,IndexError,TypeError,AttributeError,RuntimeError):stats['errors']+=1;return None
        if consumed:stats['draw_consuming_prefixes']+=1
        key,matched,unmatched=evaluate(state,obs)
        # Earliest matching prefix is sufficient for ordered subsequence alignment.
        # Multiple frames may observe the same state; no artificial action is required.
        while progress<len(timeline):
            o,count=timeline[progress]
            if (count is not None and count!=len(line)) or evaluate(state,o)[0][1]:break
            progress+=1
        # A missed manually confirmed action count cannot be recovered at a later prefix.
        if progress<len(timeline) and timeline[progress][1] is not None and timeline[progress][1]<len(line):return None
        eligible=progress==len(timeline) and min_depth<=len(line)<=max_depth and (action_count is None or len(line)==action_count)
        if eligible and key[1]==0:
            if consumed==len(draws):exact.append((key,line,state,answers))
            else:stats['draw_incomplete_matches']+=1
        if nearest is None or key<nearest:nearest=key;best_preview=[]
        if key==nearest and len(best_preview)<5:best_preview.append(dict(actions=line,unmatched=unmatched,matched=matched,rank_cost=key[2]))
        # Temporal progress first, then distance to the next pending observation.
        # This affects beam ranking only; final eligibility still requires all frames.
        pending=evaluate(state,timeline[progress][0])[0] if progress<len(timeline) else key
        return ((-progress,*pending),line,legal,progress,answers)
    def variants(line,progress,answers):
        if expired():
            stats['budget_stopped']=True
            return
        try:
            r=visit(line,progress,answers)
            if r:yield r
        except Need as e:
            req=e.request
            size=len(req['candidates'])
            if len(answers)>=4 or size>10 or not 1<=req['count']<=3:
                stats['random_cut']=True
                return
            for picks in itertools.permutations(range(size),req['count']):
                if stats['public_branches']>=32:
                    stats['random_cut']=True
                    return
                if expired():
                    stats['budget_stopped']=True
                    return
                stats['public_branches']+=1
                yield from variants(line,progress,answers+({'request':req,'value':list(picks)},))
    root=visit((),0)
    frontier=[root] if root else []
    for level in range(1,max_depth+1):
        nxt=[];stop=False
        for _,line,legal,progress,answers in frontier:
            for a in legal:
                if a[0] in ('end','replace'):stats['turn_end_excluded']+=1;continue
                if expired():stats['budget_stopped']=True;stop=True;break
                nxt.extend(variants(line+(a,),progress,answers))
            if stop:break
        nxt.sort(key=lambda r:r[0]);stats['beam_dropped']+=max(0,len(nxt)-beam) if level<max_depth else 0
        frontier=nxt[:beam] if level<max_depth else nxt
        if stop or not frontier:break
    stats['depth_frontier']=sum(any(a[0] not in ('end','replace') for a in row[2]) for row in frontier)
    stats['incomplete']=any(stats[k] for k in ('budget_stopped','beam_dropped','errors','random_cut','unobservable'))
    exact.sort(key=lambda row:(row[0],len(row[1])))
    suggestions=[]
    for p in targets:
        values=[];missing=0
        for _,_,state,_ in exact:
            v=observation(state,p)
            if v is MISSING or not valid_value(p,v):missing+=1;continue
            # Positional attributes require matching the observed full zone ID sequence,
            # otherwise a field could refer to the wrong card. IDs themselves may be proposed.
            m=SLOT.fullmatch(p)
            if m and m[3]!='id':
                z=m[1];ids=observation(state,z)
                if z not in obs or not obs[z][1] or ids is MISSING or not ss.same(ids,obs[z][0][0]) or len(set(ids))!=len(ids):missing+=1;continue
            if not any(ss.same(v,x) for x in values):values.append(v)
        suggestions.append(dict(path=p,values=values,missing_branches=missing,unanimous=bool(exact) and len(values)==1 and not missing and not stats['incomplete'],status='estimated_only'))
    return dict(status='candidate_only' if exact else 'no_match',matches=len(exact),stats=stats,draw_evidence=dict(count=len(draws),mode='confirmed_own_top_draws_only',all_consumed_in_matches=True if exact else None),temporal=dict(frames=len(timeline),confirmed_action_count=action_count,confirmed_change_lower_bound=lower,effective_depth=max_depth,trial_min_depth=min_depth,matching_action_counts=sorted({len(line) for _,line,_,_ in exact})),elapsed_ms=round((time.monotonic()-start)*1000,2),
                hypotheses=[dict(actions=line,public_outcomes=answers,rank_cost=key[2],observed_draw_count=len(draws)) for key,line,_,answers in exact[:12]],nearest=best_preview,suggestions=suggestions,
                warning='探索範囲内の仮説のみ。非公開領域・乱数・手番移行・探索上限・エンジン表現の制約があるため、一致や全候補一致でも確定不可。')

def validate_draw_orders(raw):
    if not isinstance(raw,list) or not 2<=len(raw)<=8:raise ValueError('順序候補は2〜8列')
    orders=[validate_draws(x) for x in raw]
    if not all(orders) or len(set(orders))!=len(orders) or any(sorted(x)!=sorted(orders[0]) for x in orders):
        raise ValueError('順序候補は同じカード集合の重複しない非空列')
    return orders

def search_draw_orders(before,observations,targets,orders,**opts):
    # Separate diagnostic trial, one shared node/time budget, fair allocation.
    start=time.monotonic(); remaining=opts['nodes']; branches=[]; incomplete=False
    for i,order in enumerate(orders):
        left=len(orders)-i; time_left=opts['ms']-int((time.monotonic()-start)*1000)
        if remaining<left or time_left<10*left:
            incomplete=True;break
        r=search(before,observations,targets,**{**opts,'nodes':remaining//left,'ms':time_left//left,'known_draws':list(order)})
        st=r.get('stats',{}); remaining-=st.get('tested',0)
        if r['status']=='blocked' or any(st.get(k) for k in ('budget_stopped','beam_dropped','errors','incomplete')):incomplete=True
        branches.append({'order':list(order),'result':r})
    matching=[b['result'] for b in branches if b['result']['status']=='candidate_only']; suggestions=[]
    for p in targets:
        values=[];missing=0
        for r in matching:
            row=next(x for x in r['suggestions'] if x['path']==p)
            missing+=row['missing_branches']
            for v in row['values']:
                if not any(ss.same(v,x) for x in values):values.append(v)
        suggestions.append(dict(path=p,values=values,missing_branches=missing,unanimous=bool(matching) and len(values)==1 and not missing and not incomplete,status='estimated_only'))
    return dict(status='incomplete' if incomplete else 'candidate_only' if matching else 'no_match',orders=len(orders),tested_orders=len(branches),matching_orders=len(matching),tested_nodes=opts['nodes']-remaining,elapsed_ms=round((time.monotonic()-start)*1000,2),branches=branches,suggestions=suggestions,warning='通常ドロー全件・ID・候補集合が正しいとの仮定による独立試験。通常探索を変更しない。未探索・乱数・観測外の行動は保証しない。')


def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('request',type=Path);p.add_argument('--out',type=Path);p.add_argument('--depth',type=int,default=3);p.add_argument('--beam',type=int,default=24);p.add_argument('--nodes',type=int,default=192);p.add_argument('--ms',type=int,default=350)
    a=p.parse_args();d=json.loads(a.request.read_text(encoding='utf-8-sig'));r=search(d['before'],d['observations'],d['targets'],depth=a.depth,beam=a.beam,nodes=a.nodes,ms=a.ms,frames=d.get('frames'),final_at=d.get('at'),action_count=d.get('action_count'),estimated_action_count=d.get('estimated_action_count'),estimated_action_range=d.get('estimated_action_range'),known_draws=d.get('known_draws'),public_random=d.get('public_random',False),draw_order_candidates=d.get('draw_order_candidates'));s=json.dumps(r,ensure_ascii=False,indent=2)
    if a.out:a.out.write_text(s,encoding='utf-8')
    else:print(s)
if __name__=='__main__':main()
