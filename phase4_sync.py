"""Phase 4: conservative own-turn engine reconciliation; no hidden-state guesses."""
import argparse, copy, json
from pathlib import Path
from catalog import CARDS, ALTERNATE, ENHANCES
import state_sync as ss
import turn_planner as tp

class Unobservable(ValueError): pass
class Hidden(list):
    """Allow lengths only; prevent reads, changes and iteration of private zones."""
    def deny(self,*a,**k): raise Unobservable("非公開の山札・相手手札へのアクセス")
    __getitem__=__setitem__=__delitem__=__iter__=__contains__=__add__=__iadd__=__mul__=__imul__=pop=append=extend=insert=remove=clear=sort=reverse=index=count=copy=deny
class NoRandom:
    def __getattr__(self,name): raise Unobservable("ランダム効果: "+name)

def action(v):
    if not isinstance(v,(tuple,list)) or not v or not isinstance(v[0],str):raise ValueError("行動形式不正")
    return tuple(tuple(x) if isinstance(x,list) else x for x in v)

def history(rows):
    """Exact chronological rows; never derive paid PP from base cost."""
    if not isinstance(rows,list) or len(rows)>250:raise ValueError("履歴形式不正")
    result=[]
    for r in rows:
        i,f,pp=r["id"],r["form"],r["pp"]
        if type(i) is not int or i<=0 or i not in CARDS or f not in ("normal","accelerate","crystallize","enhance") or type(pp) is not int or not 0<=pp<=11:raise ValueError("カード・形態・実消費PP不正")
        played=ALTERNATE.get(i) if f in ("accelerate","crystallize") else i
        if played is None:raise ValueError("代替形態なし")
        if f in ("accelerate","crystallize") and CARDS[played]["type"]!=("スペル" if f=="accelerate" else "アミュレット"):raise ValueError("使用形態不一致")
        if f=="enhance" and i not in ENHANCES:raise ValueError("エンハンスなし")
        result.append(dict(id=i,form=f,pp=pp))
    return result

def plain(x):
    return json.loads(json.dumps(x,ensure_ascii=False))

def preview(before,move,observed=None,paths=None,known_draws=None):
    """Preview a confirmed *own* action. Return predictions only; never mutate observation.
    Unknown deck/hand/RNG access, turn transitions, incomplete predecessor -> abstain."""
    import advisor
    if before.get("mulligan") or before.get("stop"):raise ValueError("通常対戦中のみ")
    if before.get("_sync") and not ss.inspect(before)["ready"]:raise ValueError("開始状態が未確認")
    if not isinstance(before.get("history"),list):raise ValueError("履歴なし")
    history(before["history"])
    d=copy.deepcopy(before)
    env,t=advisor.environment(d);g=env._game;seat=g.active
    a=action(move)
    if a not in t.actions:raise ValueError("合法手ではありません")
    if a[0] in ("end","replace"):return dict(status="unobservable",reason="ターン移行・交換は別途観測が必要")
    lengths=[(len(q.deck),len(q.hand)) for q in g.players]
    for j,q in enumerate(g.players):
        q.deck=Hidden([0]*lengths[j][0])
        if j!=seat:q.hand=Hidden([0]*lengths[j][1])
    g.rng=NoRandom()
    draws=list(known_draws or [])
    if len(draws)>9 or any(type(i) is not int or i<=0 or i not in CARDS for i in draws):raise ValueError("観測ドローID不正")
    remaining=[]
    original_draw_at=g.draw_at
    def draw_at(q,index):
        if q is not g.players[seat] or index!=-1 or not draws:raise Unobservable("ドロー結果・山札情報が必要")
        # The draw ID is externally observed, not sampled. Temporarily expose
        # only the drawn card to the original effect; other hidden access denied.
        deck=q.deck
        if not len(deck):raise Unobservable("山札が空です")
        list.__setitem__(deck,-1,draws.pop(0))
        # Interpose one pop in the original implementation, without revealing other cards.
        class OnePop(Hidden):
            def pop(self,idx=-1):
                if idx!=-1 or self.used:raise Unobservable("非公開ドロー")
                self.used=True;return list.pop(self,idx)
        restricted=OnePop([0]*(len(deck)-1)+[list.__getitem__(deck,-1)]);restricted.used=False
        q.deck=restricted
        try:
            c=original_draw_at(q,index)
            if not restricted.used or q.deck is not restricted:raise Unobservable("ドロー領域の置換")
            remaining.append(int(c))
            return c
        finally:
            q.deck=Hidden([0]*len(restricted))
    g.draw_at=draw_at
    original_draw=g.draw
    def draw(q,neutral=False):
        if neutral:raise Unobservable("条件付き山札探索")
        return original_draw(q,False)
    g.draw=draw
    try:
        env.step(t.actions.index(a))
        if draws:raise Unobservable("指定ドロー件数が実際の行動と不一致")
        if g.active!=seat:return dict(status="unobservable",reason="手番変更")
        # Snapshot reads private deck contents, so replace them by opaque placeholders
        # only after executing the action. Never export their contents.
        for j,q in enumerate(g.players):
            if not isinstance(q.deck,Hidden) or (j!=seat and not isinstance(q.hand,Hidden)):
                raise Unobservable("非公開領域が置換された")
            q.deck=[0]*len(q.deck)
            if j!=seat:q.hand=[0]*len(q.hand)
        # tp.snapshot enumerates deck; use empty lists briefly then restore sizes.
        sizes=[len(q.deck) for q in g.players]
        for q in g.players:q.deck=[]
        after=tp.snapshot(g,seat,d)
        for j,r in enumerate(after["players"]):
            r["deck_size"]=sizes[seat^j];r.pop("_deck",None)
        after=plain(after)
        play=None
        if a[0] in ("play","alternative"):
            i,played,form,pp=g.last_public_play
            play=dict(id=i,played_id=played,form=form,pp=pp)
    except (Unobservable,KeyError) as e:
        return dict(status="unobservable",reason=str(e))
    compared=[];mismatch=[]
    if observed is not None:
        if not isinstance(paths,list) or not paths:raise ValueError("比較対象を明示してください")
        allowed=set(ss.fields(after))
        for path in dict.fromkeys(paths):
            if path not in ss.fields(observed):raise ValueError("比較対象不正: "+str(path))
            v,w=ss.value(after,path) if path in allowed else None,ss.value(observed,path)
            row=dict(path=path,predicted=v,observed=w,evidence=observed.get("_sync",{}).get("fields",{}).get(path,{}).get("status","manual_unverified"))
            compared.append(row)
            if not ss.same(v,w):mismatch.append(row)
    return dict(status="mismatch" if mismatch else "consistent_candidate" if compared else "prediction_only",
                compared=compared,mismatches=mismatch,prediction=after,public_play=play,
                observed_draws=remaining,warning="予測のみ。未観測の属性やランダム結果を確定しない。")

def candidates(before,observed,paths,limit=128):
    """Enumerate only known own legal moves. A single match is not proof."""
    import advisor
    if not isinstance(paths,list) or not paths:raise ValueError("照合対象が必要")
    if type(limit) is not int or not 1<=limit<=512:raise ValueError("候補数上限不正")
    _,t=advisor.environment(before)
    rows=[];unobservable=0;mismatches=0
    for a in t.actions[:limit]:
        r=preview(before,a,observed,paths)
        if r["status"]=="consistent_candidate":rows.append(dict(action=a,public_play=r["public_play"]))
        elif r["status"]=="unobservable":unobservable+=1
        else:mismatches+=1
    return dict(matches=rows,unobservable=unobservable,mismatches=mismatches,total=len(t.actions),tested=min(limit,len(t.actions)),
                warning="観測項目の一致候補。複数行動・未観測効果・相手行動を排除できないため確定不可。")
def auto_candidates(before, observed, evidence, limit=64):
    """Automatic diagnostic reconciliation, not proof that exactly one action occurred."""
    if not before.get("_sync") or not ss.inspect(before)["ready"]:
        return dict(status="blocked",reason="実行前の全属性が未確認")
    if before.get("mulligan") or observed.get("mulligan") or before["seat"]!=observed["seat"]:
        return dict(status="blocked",reason="交換・視点変更")
    if any(a.get("turn")!=b.get("turn") for a,b in zip(before["players"],observed["players"])):
        return dict(status="blocked",reason="ターン移行")
    if not isinstance(evidence,dict):raise ValueError("観測証拠が必要")
    # Only fresh explicit evidence; never compare carried-over placeholders.
    allowed=set(ss.fields(observed))
    paths=[k for k,v in evidence.items() if v in ("estimated","confirmed") and k in allowed
           and (k in ss.Z or k.startswith("players.") and k.rsplit(".",1)[-1] in ("hp","pp","maxpp","ep","sep","atk","evo","spent","fresh","count","deck_size","hand_size") or k.startswith("hand.") and k.endswith(".id"))]
    paths=list(dict.fromkeys(paths))
    old=set(ss.fields(before))
    changed=[k for k in paths if k in old and not ss.same(ss.value(before,k),ss.value(observed,k))]
    if not changed:return dict(status="blocked",reason="確認可能な状態差分なし")
    import advisor
    _,t=advisor.environment(before)
    if type(limit) is not int or not 1<=limit<=128:raise ValueError("候補数上限不正")
    matches=[];unobservable=0;mismatch=0
    for a in t.actions[:limit]:
        try:r=preview(before,a,observed,paths)
        except (ValueError,KeyError,IndexError,TypeError):unobservable+=1;continue
        if r["status"]=="consistent_candidate":matches.append(dict(action=a,public_play=r["public_play"]))
        elif r["status"]=="unobservable":unobservable+=1
        else:mismatch+=1
    return dict(status="candidate_only",matches=matches,unobservable=unobservable,mismatches=mismatch,
                total=len(t.actions),tested=min(limit,len(t.actions)),paths=paths,changed=changed,
                warning="一意候補でも複数行動・未観測情報を排除できない。状態は確定しない。")

def auto_observations(before, values, limit=64):
    """Reconcile a sparse set of two-frame observations, without reconstructing missing state."""
    if not before.get("_sync") or not ss.inspect(before)["ready"] or before.get("mulligan"):
        return dict(status="blocked",reason="実行前の通常対戦状態が未確認")
    if not isinstance(values,dict) or values.get("side")!="own":
        return dict(status="blocked",reason="自分の手番が未確認")
    if type(limit) is not int or not 1<=limit<=128:raise ValueError("候補数上限不正")
    paths={}
    zone_map={"hand":"hand","own":"players.0.board","opp":"players.1.board"}
    for k,v in values.items():
        if k in zone_map:
            if not isinstance(v,list) or len(v)>(9 if k=="hand" else 5) or any(type(x) is not int or x<=0 or x not in CARDS for x in v):raise ValueError("観測カード列不正")
            paths[zone_map[k]]=v
        elif k.startswith(("p0.","p1.")):
            side,field=k.split(".",1)
            if field not in ("hp","pp","maxpp","ep","sep","turn","hand_size","deck_size","shadows"):continue
            if type(v) is not int or not 0<=v<=999:raise ValueError("観測数値不正")
            path="players."+side[1]+"."+field
            if path in ss.fields(before):paths[path]=v
        elif k.startswith(("own.","opp.")):
            parts=k.split(".")
            if len(parts)!=3:continue
            zone,ident,field=parts
            if field not in ("atk","hp","count","evo","spent","fresh","granted_ward","bane") or not ident.isdigit():continue
            ids=values.get(zone,[])
            if not isinstance(ids,list) or ids.count(int(ident))!=1:continue
            if type(v) not in (int,bool):continue
            paths[zone_map[zone]+"."+str(ids.index(int(ident)))+"."+field]=v
    for i in range(2):
        k=f"players.{i}.turn"
        if k in paths and not ss.same(ss.value(before,k),paths[k]):return dict(status="blocked",reason="ターン移行")
    old=set(ss.fields(before))
    changed=[k for k,v in paths.items() if k in old and not ss.same(ss.value(before,k),v)]
    if not changed:return dict(status="blocked",reason="比較可能な観測差分なし")
    import advisor
    _,t=advisor.environment(before)
    matches=[];unknown=0;miss=0
    for a in t.actions[:limit]:
        try:r=preview(before,a)
        except (ValueError,KeyError,IndexError,TypeError):unknown+=1;continue
        if r["status"]=="unobservable":unknown+=1;continue
        d=r["prediction"];fields=set(ss.fields(d))
        if all(k in fields and ss.same(ss.value(d,k),v) for k,v in paths.items()):
            matches.append(dict(action=a,public_play=r["public_play"]))
        else:miss+=1
    return dict(status="candidate_only",matches=matches,unobservable=unknown,mismatches=miss,
                total=len(t.actions),tested=min(limit,len(t.actions)),paths=list(paths),changed=changed,
                warning="部分観測の一致候補。複数行動・未知の効果を排除できず、確定には追加観測または確認が必要。")

def main():
    a=argparse.ArgumentParser(description=__doc__)
    a.add_argument("before",type=Path);a.add_argument("action",help="合法手JSON配列")
    a.add_argument("--observed",type=Path);a.add_argument("--paths",nargs="+");a.add_argument("--known-draws",nargs="*",type=int);a.add_argument("--out",type=Path)
    a=a.parse_args()
    def read(p):
        d=json.loads(p.read_text(encoding="utf-8-sig"));return d["state"] if d.get("format")==ss.FORMAT else d
    r=preview(read(a.before),json.loads(a.action),read(a.observed) if a.observed else None,a.paths,a.known_draws)
    s=json.dumps(r,ensure_ascii=False,indent=2)
    if a.out:a.out.write_text(s,encoding="utf-8")
    else:print(s)
    return 0 if r["status"] in ("prediction_only","consistent_candidate") else 1
if __name__=="__main__":raise SystemExit(main())
