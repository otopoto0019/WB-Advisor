"""Stage 5: replay confirmed own actions, request observed stochastic outcomes.
No training-engine modifications. No hidden opponent card inference.
"""
import argparse, copy, json
from pathlib import Path
from catalog import CARDS
import phase4_sync as p4
import state_sync as ss
import turn_planner as tp

class Need(Exception):
    def __init__(self, request): self.request=request
class Unsupported(p4.Unobservable): pass

class Deck(p4.Hidden):
    pending=None
    def pop(self,idx=-1):
        if idx!=-1 or self.pending is None or not len(self):
            raise Unsupported("非公開山札の直接参照")
        c=self.pending
        self.pending=None
        list.pop(self)
        return c

class Inputs:
    def __init__(self,g,seat,answers):
        self.g=g;self.seat=seat;self.answers=answers;self.used=0
    def ask(self,kind,**kwargs):
        req=dict(kind=kind,index=self.used,**kwargs)
        if self.used==len(self.answers):raise Need(req)
        entry=self.answers[self.used]
        if not isinstance(entry,dict) or not ss.same(entry.get("request"),req) or "value" not in entry:
            raise ValueError("入力要求と結果が一致しません")
        self.used+=1
        return entry["value"]
    def describe(self,x):
        for s,p in enumerate(self.g.players):
            rel=s^self.seat
            if x is p:return dict(zone="leader",side=rel)
            for zone in ("board","amulets"):
                for i,v in enumerate(getattr(p,zone)):
                    if v is x:return dict(zone=zone,side=rel,slot=i,id=abs(v.id))
        if type(x) in (int,str,bool):return dict(value=x)
        raise Unsupported("未対応の乱数候補型")
    def options(self,seq):
        if isinstance(seq,p4.Hidden):raise Unsupported("非公開領域からのランダム選択")
        vals=list(seq)
        if len(vals)>2048:raise Unsupported("乱数候補数上限")
        return vals
    def pick(self,vals,k,kind):
        if type(k) is not int or not 0<=k<=len(vals):raise ValueError("乱数候補数不正")
        if k==0:return []
        if len(vals)==1:return vals[:]
        candidates=[self.describe(x) for x in vals]
        # Only identical immutable scalar outcomes may be collapsed.
        if all(type(x) in (int,str,bool) and type(x)==type(vals[0]) and x==vals[0] for x in vals):
            return vals[:k]
        value=self.ask(kind,count=k,candidates=candidates)
        if not isinstance(value,list) or len(value)!=k or any(type(i) is not int or not 0<=i<len(vals) for i in value) or len(set(value))!=k:
            raise ValueError("乱数選択の番号・件数不正")
        return [vals[i] for i in value]
    def choice(self,seq):return self.pick(self.options(seq),1,"choice")[0]
    def sample(self,seq,k):return self.pick(self.options(seq),k,"sample")
    def randrange(self,*args):
        vals=range(*args)
        if len(vals)>2048:raise Unsupported("乱数範囲上限")
        return self.pick(list(vals),1,"randrange")[0]
    def randint(self,a,b):return self.randrange(a,b+1)
    def __getattr__(self,key):raise Unsupported("未対応乱数: "+key)

def snapshot(g,seat,base):
    sizes=[len(q.deck) for q in g.players]
    decks=[q.deck for q in g.players]
    # Snapshot only own hand and public information; never expose a fake card.
    try:
        for q in g.players:q.deck=[]
        d=tp.snapshot(g,seat,base)
    finally:
        for q,deck in zip(g.players,decks):q.deck=deck
    for j,r in enumerate(d["players"]):
        r["deck_size"]=sizes[seat^j];r.pop("_deck",None)
    d.pop("draws",None)
    if g.winner is not None:d["stop"]="勝利" if g.winner==seat else "敗北"
    elif g.active!=seat:d["stop"]="ターン終了"
    return p4.plain(d)

def replay(before,steps,net=None, *, with_lethal=True,capture_audit=False):
    """All effects run on a disposable reconstruction; only complete actions commit.
    Replaying the prefix retains engine-only fields within the turn.
    """
    import advisor
    if not isinstance(before,dict) or before.get("mulligan") or before.get("stop"):
        raise ValueError("自分の通常ターン開始局面が必要")
    if before.get("_sync") and not ss.inspect(before)["ready"]:raise ValueError("開始局面が未確認")
    p4.history(before["history"])
    if not isinstance(steps,list) or len(steps)>80:raise ValueError("行動数上限")
    env,t=advisor.environment(before);g=env._game;seat=g.active
    for j,q in enumerate(g.players):
        q.deck=Deck([0]*len(q.deck))
        if j!=seat:q.hand=p4.Hidden([0]*len(q.hand))
    # End-of-turn effects execute, but opponent's start and draw are never invented.
    g.start=lambda:None
    g.end_private_cleanup=lambda zone:not isinstance(zone,p4.Hidden)
    original_draw=g.draw
    original_draw_at=g.draw_at
    current=None
    def draw(q,neutral=False):
        if neutral:raise Unsupported("条件付き山札探索は未対応")
        return original_draw(q,False)
    def draw_at(q,idx):
        if q is not g.players[seat] or idx!=-1:
            raise Unsupported("相手ドロー・条件付き山札参照は未対応")
        deck=q.deck
        if not isinstance(deck,Deck) or not len(deck) or deck.pending is not None:
            raise Unsupported("山札状態不正")
        c=current.ask("draw",side=0)
        if type(c) is not int or c<=0 or c not in CARDS:raise ValueError("ドローカードID不正")
        deck.pending=c
        result=original_draw_at(q,idx)
        if deck.pending is not None or q.deck is not deck:raise Unsupported("ドロー処理不一致")
        return result
    g.draw=draw;g.draw_at=draw_at
    from rev11 import Instances
    identities=Instances(g,seat,before)
    committed=snapshot(g,seat,before);public=[]
    for i,step in enumerate(steps):
        if g.winner is not None or g.active!=seat:raise ValueError("ターン終了後の行動")
        if not isinstance(step,dict) or not isinstance(step.get("answers"),list) or len(step["answers"])>64:
            raise ValueError("入力結果形式不正")
        a=p4.action(step["action"])
        if a not in t.actions:raise ValueError("合法手ではありません")
        current=Inputs(g,seat,step["answers"]);g.rng=current
        try:
            identities.prepare()
            g.step(a)
            identities.read()
            if current.used!=len(current.answers):raise ValueError("余分な結果入力")
            if any(not isinstance(q.deck,Deck) for q in g.players) or not isinstance(g.players[1-seat].hand,p4.Hidden):
                raise Unsupported("非公開領域が置換された")
            if a[0] in ("play","alternative"):
                card,played,form,pp=g.last_public_play
                public.append(dict(id=card,played_id=played,form=form,pp=pp))
            committed=snapshot(g,seat,before)
            if not committed.get("stop"):t=env._transition()
        except Need as e:
            if i!=len(steps)-1:raise ValueError("未完了行動の後に別の行動があります")
            return dict(status="waiting",completed=i,state=committed,request=e.request,public_plays=public)
        except (p4.Unobservable,KeyError) as e:
            return dict(status="blocked",completed=i,state=committed,reason=str(e),public_plays=public)
    from vision10_catalog import replay_only
    manual=replay_only((before,steps,committed,public))
    rows=[];actions=[];lethal=[];lethal_status="not_requested"
    if not committed.get("stop"):
        actions=p4.plain(t.actions)
        manual=manual or replay_only(t.observation)
        if net is not None and not manual:
            rows=advisor.score(g,t,net)
            if with_lethal:
                lethal,lethal_status=verified_lethal(g,before,steps)
                if lethal:
                    index=t.actions.index(p4.action(lethal[0]))
                    rows.sort(key=lambda row: row[2]!=index)
    verification=None
    if capture_audit and rows:
        from rev12 import verification as verify
        verification=verify(t,net)
    return dict(verification=verification,status="ended" if committed.get("stop") else "ready",completed=len(steps),state=committed,
                actions=actions,rows=rows,instances=identities.timeline,replay_only=manual,public_plays=public,lethal=lethal,lethal_status=lethal_status,
                warning="実行確認された行動と入力結果に基づく推定状態。開始属性・エンジンの正確性が前提。")

def verified_lethal(g,before,steps):
    """Search the exact in-turn state, then replay the entire line without any answers.
    Drop replay instance closures before cloning; otherwise they bind to the original game.
    A line is never certified if any step asks for a new result or encounters a hidden zone.
    """
    import lethal as ls
    hooks={k:g.__dict__.pop(k) for k in ("draw","draw_at","start","end_private_cleanup") if k in g.__dict__}
    try:
        found=ls.search(g,nodes=512,ms=180)
    except (p4.Unobservable,ValueError,KeyError,TypeError,AttributeError,IndexError):
        return [],"unsupported"
    finally:
        g.__dict__.update(hooks)
    if not found.line:return [],found.status
    line=p4.plain(found.line)
    if len(steps)+len(line)>80:return [],"limit"
    try:
        verify=replay(before,steps+[dict(action=a,answers=[]) for a in line],with_lethal=False)
    except (ValueError,KeyError,TypeError,IndexError):
        return [],"replay_rejected"
    if verify["status"]=="ended" and verify["state"].get("stop")=="勝利" and verify["completed"]==len(steps)+len(line):
        return line,"found"
    return [],"replay_rejected"

def handoff(before,steps,draws,observed=None):
    """Own-hand-only candidate across an unobserved opponent turn.
    Replays ordinary draw hand effects via the engine, never opponent hidden cards.
    The user must separately attest no other hand/deck changes. No formal rank.
    """
    import advisor
    if not isinstance(draws,list) or len(draws)>64:raise ValueError("ドロー件数不正")
    r=replay(before,steps,with_lethal=False)
    if r["status"]!="ended" or r["state"].get("stop")!="ターン終了":
        raise ValueError("自分のターン終了処理を完了してください")
    end=r["state"]
    env,_=advisor.environment({**end,"stop":None})
    g=env._game;seat=g.active;p=g.players[seat];q=g.players[1-seat]
    p.own_turn=False;q.own_turn=True;g.active=1-seat
    g.rng=p4.NoRandom()
    # Only the hand-local part of ordinary draw is reconstructed. At own start,
    # board/crest effects may also trigger; those are explicitly outside this candidate.
    order={"opponent":0,"start":1};last=-1
    def expire_temporary():
        from mechanics import modified
        for i,c in enumerate(p.hand):
            temp=getattr(c,"temporary",0)
            if temp:
                c=modified(c,"discount",-temp);c.temporary=0;p.hand[i]=c
    for e in draws:
        if not isinstance(e,dict) or e.get("phase") not in order or type(e.get("id")) is not int or e["id"]<=0 or e["id"] not in CARDS:
            raise ValueError("ドロー結果不正")
        phase=order[e["phase"]]
        if phase<last:raise ValueError("ドローの順序不正")
        if phase==1 and last!=1:expire_temporary()
        last=phase
        if not len(p.deck):raise ValueError("山札が空です。対戦状態の再確認が必要")
        # Expose just this drawn card to the common engine. Keep own_turn false
        # so that board effects are not invented from the old board.
        deck=Deck([0]*len(p.deck));deck.pending=e["id"];p.deck=deck
        g.draw_at(p,-1)
        if deck.pending is not None or p.deck is not deck:raise Unsupported("ドロー領域不一致")
    if last!=1:expire_temporary()
    p.turn+=1
    candidate=snapshot(g,seat,end)
    hand=candidate["hand"];size=candidate["players"][0]["deck_size"]
    mismatches=[];unverified=[]
    if observed is not None:
        if last!=1:mismatches.append("start_draw_missing")
        if observed.get("mulligan") or observed.get("stop") or observed.get("seat")!=seat:raise ValueError("次の自分ターンの局面が必要")
        for i in range(2):
            if observed["players"][i]["turn"]!=end["players"][i]["turn"]+1:
                mismatches.append("players.%d.turn"%i)
        if [h["id"] for h in observed["hand"]]!=[h["id"] for h in hand]:mismatches.append("hand")
        if observed["players"][0]["deck_size"]!=size:mismatches.append("players.0.deck_size")
        # Existing independently confirmed hand attributes may not be overwritten.
        m=observed.get("_sync",{})
        for key in ["hand","players.0.deck_size","players.0.turn","players.1.turn"]:
            if m.get("fields",{}).get(key,{}).get("status")!="confirmed" or not ss.same(m.get("fields",{}).get(key,{}).get("value"),ss.value(observed,key)):
                unverified.append(key)
        if not mismatches:
            for key in ss.fields(observed):
                if not key.startswith("hand."):continue
                rec=m.get("fields",{}).get(key,{})
                if rec.get("status")=="confirmed" and ss.same(rec.get("value"),ss.value(observed,key)) and not ss.same(ss.value(observed,key),ss.value({"hand":hand},key)):
                    mismatches.append(key)
    status="candidate" if observed is not None and not mismatches else "mismatch" if mismatches else "pending_observation"
    return dict(status=status,identities=dict(**r['instances'][-1],nextId=max([before.get('_sync',{}).get('nextId',1)]+[int(k[1:])+1 for frame in r['instances'] for zone in frame.values() for k in zone])),hand=hand,deck_size=size,draws=p4.plain(draws),mismatches=mismatches,unverified=unverified,formal=False,
                warning="手札のみの条件付き復元。相手ターン・開始時の他の手札/山札干渉、カード属性変更、盤面効果は別途確認が必要。")

def main():
    a=argparse.ArgumentParser(description=__doc__)
    a.add_argument("before",type=Path);a.add_argument("steps",type=Path)
    a.add_argument("--model",type=Path);a.add_argument("--out",type=Path)
    a.add_argument("--handoff-draws",type=Path,help="相手ターンと自ターン開始の観測ドローJSON")
    a.add_argument("--observed",type=Path,help="次の自ターンの観測局面JSON（handoff専用）")
    a=a.parse_args()
    import advisor
    advisor.torch.set_num_threads(1)
    read=lambda p:json.loads(p.read_text(encoding="utf-8-sig"))
    d=read(a.before)
    if a.observed and not a.handoff_draws:a.error("--observed requires --handoff-draws")
    if a.handoff_draws:
        obs=read(a.observed) if a.observed else None
        r=handoff(d.get("state",d),read(a.steps),read(a.handoff_draws),obs.get("state",obs) if obs else None)
    else:r=replay(d.get("state",d),read(a.steps),advisor.model(a.model) if a.model else None)
    s=json.dumps(r,ensure_ascii=False,indent=2)
    if a.out:a.out.write_text(s,encoding="utf-8")
    else:print(s)
if __name__=="__main__":main()
