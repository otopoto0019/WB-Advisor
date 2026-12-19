"""Stage6 Rev4: conservative cumulative-history reconciliation.
Only explicitly reviewed events, no inferred destruction from disappearing cards.
No model or engine changes. Output is a candidate, never a formal state.
"""
import argparse,copy,json
from pathlib import Path
from catalog import CARDS
import phase4_sync as p4
import phase5_review as review
import state_sync as ss

KEYS=("rally","destroyed","dead_amulets","played_costs","experiments","drakes","faith","shadows","artifacts","faith_cards","crests")
PATHS=tuple(f"players.{s}.{k}" for s in range(2) for k in KEYS)
def card(i,kind=None):
    review.card(i)
    if kind and CARDS[i]["type"]!=kind:raise ValueError("カード種類不一致")
def confirmed(d,path):
    r=d.get("_sync",{}).get("fields",{}).get(path,{})
    return r.get("status")=="confirmed" and ss.same(r.get("value"),ss.value(d,path))
def reconcile(before,events,complete_fields,observed=None,manual_baseline=False):
    if not isinstance(before,dict) or before.get("mulligan") or before.get("stop") not in (None,"ターン終了") or type(before.get("seat")) is not int or before["seat"] not in (0,1):
        raise ValueError("通常対戦の開始局面が必要")
    if type(manual_baseline) is not bool:raise ValueError("開始局面の確認形式不正")
    if before.get("_sync"):
        ss.inspect(before)
        if before["_sync"]["mode"]!="observed":raise ValueError("開始局面が実対戦状態ではありません")
    if not isinstance(events,list) or len(events)>500:raise ValueError("イベント件数不正")
    if not isinstance(complete_fields,list) or any(type(p) is not str or p not in PATHS for p in complete_fields) or len(set(complete_fields))!=len(complete_fields):
        raise ValueError("完全に観測した項目を明示してください")
    vals={};valid=set();sources={};seen=set();instances={};gone=set()
    for path in PATHS:
        v=ss.value(before,path)
        if v is not None and (confirmed(before,path) or (not before.get("_sync") and manual_baseline)):
            review.validate_value(before,path,v)
            vals[path]=copy.deepcopy(v);valid.add(path);sources[path]="baseline"
    def mutate(path,fn):
        if path in valid:
            vals[path]=fn(copy.deepcopy(vals[path]))
            review.validate_value(before,path,vals[path]);sources[path]="events"
    def inc(path):mutate(path,lambda x:x+1)
    def add_dead(rows,i):
        for r in rows:
            if r["id"]==i:r["count"]+=1;return rows
        return rows+[dict(id=i,count=1)]
    for n,e in enumerate(events,1):
        if not isinstance(e,dict) or type(e.get("seq")) is not int or e["seq"]!=n or not isinstance(e.get("event_id"),str) or not e["event_id"].strip() or len(e["event_id"])>128 or e["event_id"] in seen:
            raise ValueError("イベント順序・ID不正または重複")
        seen.add(e["event_id"]);kind=e.get("kind")
        if kind=="gap":
            valid.clear();continue
        if e.get("confirmed") is not True:
            raise ValueError("未確認イベントは登録できません。欠落として記録してください")
        if kind=="checkpoint":
            path=e.get("path")
            if path not in PATHS or e.get("value") is None:raise ValueError("チェックポイント不正")
            review.validate_value(before,path,e["value"])
            vals[path]=copy.deepcopy(e["value"]);valid.add(path);sources[path]="checkpoint"
            continue
        for path in list(valid):
            if path.rsplit(".",1)[1] not in ("rally","destroyed","dead_amulets","played_costs") and sources.get(path)=="checkpoint":valid.discard(path)
        s=e.get("side")
        if type(s) is not int or s not in (0,1):raise ValueError("視点側不正")
        p=f"players.{s}."
        if kind=="play":
            # Confirmed actual play, not a popup or fusion. Use played variant's BASE cost, not paid PP.
            r=p4.history([dict(id=e["id"],form=e["form"],pp=e["pp"])])[0]
            i=p4.ALTERNATE[r["id"]] if r["form"] in ("accelerate","crystallize") else r["id"]
            mutate(p+"played_costs",lambda a:sorted(set(a+[CARDS[i]["cost"]])))
            if CARDS[i]["type"]=="フォロワー":inc(p+"rally")
        elif kind=="fuse":
            card(e.get("id"))  # Fusion is not play or destruction.
        elif kind in ("summon","destroy","banish","bounce","transform","played_entry"):
            i=e.get("id");card(i)
            instance=e.get("instance")
            if not isinstance(instance,str) or not instance.strip() or len(instance)>128:raise ValueError("個体識別子が必要")
            identity=(s,instance)
            if kind in ("summon","played_entry"):
                card(i,"フォロワー")
                if identity in instances or identity in gone:raise ValueError("登場個体の重複")
                instances[identity]=i
                # Played followers are counted by play, not by their entry.
                if kind=="summon":inc(p+"rally")
            else:
                if identity in gone:raise ValueError("退場個体の重複")
                if identity in instances and instances[identity]!=i:raise ValueError("登場・退場カードID不一致")
                gone.add(identity)
                if kind=="destroy":
                    if i==90051130:raise ValueError("エンジンでは消滅扱いのカードです")
                    if CARDS[i]["type"]=="フォロワー":mutate(p+"destroyed",lambda a:add_dead(a,i))
                    elif CARDS[i]["type"]=="アミュレット":mutate(p+"dead_amulets",lambda a:a+[i])
                    else:raise ValueError("破壊対象ではありません")
                # No assumptions about shadows, draw, buffs, or other card effects.
        else:raise ValueError("未知のイベント種類")
    rows=[];changes=[]
    if observed is not None:
        if observed.get("mulligan") or observed.get("stop") or observed.get("seat")!=before["seat"]:raise ValueError("次の自分ターン局面が必要")
        if observed.get("_sync"):ss.inspect(observed)
        # No claims across a seat switch or more than one full round.
        if any(type(a.get("turn")) is not int or type(b.get("turn")) is not int or b["turn"]-a["turn"]!=1 for a,b in zip(before["players"],observed["players"])):
            raise ValueError("開始・終了のターン番号が連続していません")
    # Only these fields are derivable by the supported event vocabulary.
    derived={"rally","destroyed","dead_amulets","played_costs"}
    for path in PATHS:
        k=path.rsplit(".",1)[1];v=vals.get(path)
        # Complex effects require a fresh final checkpoint, not an assertion of event coverage.
        usable=path in valid and path in complete_fields and (k in derived or sources.get(path)=="checkpoint")
        status="candidate" if usable else "unknown"
        if usable and observed is not None and confirmed(observed,path):
            status="matched" if ss.same(ss.value(observed,path),v) else "mismatch"
        if status=="candidate" and observed is not None:changes.append(dict(path=path,value=v))
        rows.append(dict(path=path,value=v,status=status,source=sources.get(path)))
    # Any contradiction blocks the entire candidate batch.
    if any(r["status"]=="mismatch" for r in rows):changes=[]
    return dict(rows=rows,changes=changes,formal=False,
                warning="手動確認済みイベントと完全性の申告に基づく候補。映像の欠落や未観測効果は自動補完しない。複雑な累積値は終了時の実測チェックポイントが必要。")

def reconcile_replay(before,steps,events,complete_fields,observed=None):
    """Use only a fully completed Stage5 replay from a confirmed own state."""
    import vision5_replay as hybrid
    if not before.get("_sync") or not ss.inspect(before)["ready"]:
        raise ValueError("確認済みのシミュレーター開始局面が必要")
    result=hybrid.replay(before,steps,with_lethal=False)
    if result["status"]!="ended" or result["state"].get("stop")!="ターン終了" or result["completed"]!=len(steps):
        raise ValueError("自分ターン終了までの処理を完了してください")
    out=reconcile(result["state"],events,complete_fields,observed,manual_baseline=True)
    out["baseline_source"]="completed_own_replay"
    for row in out["rows"]:
        if row["source"]=="baseline":row["source"]="completed_own_replay"
    return out

def main():
    a=argparse.ArgumentParser(description=__doc__)
    a.add_argument("before",type=Path);a.add_argument("journal",type=Path)
    a.add_argument("--observed",type=Path);a.add_argument("--out",type=Path);a.add_argument("--steps",type=Path,help="完了した自ターンの実行確認記録")
    a=a.parse_args()
    read=lambda p:json.loads(p.read_text(encoding="utf-8-sig"))
    b=read(a.before);j=read(a.journal);o=read(a.observed) if a.observed else None
    obs=o.get("state",o) if o else None
    if a.steps:r=reconcile_replay(b.get("state",b),read(a.steps),j["events"],j["complete_fields"],obs)
    else:r=reconcile(b.get("state",b),j["events"],j["complete_fields"],obs,j.get("manual_baseline",False))
    text=json.dumps(r,ensure_ascii=False,indent=2)
    if a.out:a.out.write_text(text,encoding="utf-8")
    else:print(text)
if __name__=="__main__":main()
