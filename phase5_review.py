"""Phase 5 exception review and bounded policy sensitivity (CPU, no hidden state claims)."""
import copy,json,itertools,math
import state_sync as ss
from catalog import CARDS,EFFECTS
import phase4_sync as ps

Z=ss.Z
BOOL=set("extra evolved acted evidence_acted experiment_storm crest_pp face last_face heal_penalty_used crest_evolved orca_given rush storm bane granted_ward drain fused fused_this_turn hidden last_words lost_ward aura intimidate spell_used barrier attack_locked fresh spent silenced double_attack vanish_at_end used".split())
ARRAY=set("history materials played_costs artifacts faith_cards destroyed dead_amulets crests".split())
OPTIONAL=set("materials fusion_turn temporary rush storm bane granted_ward discount fused fused_this_turn drain crest_pp face last_face heal_penalty_used crest_evolved orca_given inquiry_step evo_faith enhance_faith gold_mode played_costs artifacts faith_cards dead_amulets buff_turn double_attack orca_bonus vanish_at_end silenced".split())
BOUNDS={"seat":(0,1),"fusion":(0,2),"evo":(0,2),"ep":(0,2),"sep":(0,2),"pp":(0,11),"maxpp":(0,10),"hand_size":(0,9),"hp":(1,999),"max_hp":(1,999),"attack_limit":(1,999),"cost":(0,999),"atk":(0,999),"count":(-1,999),"discount":(-999,999),"turn_bonus":(-999,999),"temporary":(-999,999)}
def parent(d,path):
    a=path.split(".");return ss.get(d,".".join(a[:-1])) if len(a)>1 else d
def card(i,table=CARDS):
    if type(i) is not int or i<=0 or i not in table:raise ValueError("未対応カードID: "+str(i))
def spec(d,path):
    k=path.split(".")[-1]; hand=path.startswith("hand.")
    if path in Z:return dict(kind="zone",max=9 if path=="hand" else 5)
    if k=="id":return dict(kind="card")
    if k in BOOL or k=="mulligan":return dict(kind="boolean",optional=k in OPTIONAL and k not in ("mulligan",))
    if k in ARRAY:return dict(kind="array",optional=k in OPTIONAL)
    lo,hi=BOUNDS.get(k,(0,999))
    if hand and k in ("atk","hp"):lo=-999
    return dict(kind="integer",min=lo,max=hi,optional=k in OPTIONAL or (hand and k=="cost"))
def validate_value(d,path,v):
    s=spec(d,path); k=path.split(".")[-1]
    if v is None:
        if s.get("optional"):return
        raise ValueError(path+" は不明のまま確定できません")
    kind=s["kind"]
    if kind=="zone":
        if not ss.same(v,ss.value(d,path)):raise ValueError("カード列の変更は局面編集から行ってください")
        if any(type(i) is not int or i<=0 or i not in CARDS for i in v):raise ValueError("非対応カード")
    elif kind=="card":card(v)
    elif kind=="boolean":
        if type(v) is not bool:raise ValueError(path+" は真偽値")
    elif kind=="integer":
        if type(v) is not int or not s["min"]<=v<=s["max"]:raise ValueError(path+" の数値範囲不正")
    elif kind=="array":
        if not isinstance(v,list) or len(v)>250:raise ValueError(path+" の配列不正")
        if k=="history":ps.history(v)
        elif k in ("destroyed","crests"):
            if k=="crests" and len(v)>5:raise ValueError("クレストは5枠まで")
            ids=[]
            for x in v:
                if not isinstance(x,dict):raise ValueError("履歴の形式不正")
                card(x.get("id"),EFFECTS if k=="crests" else CARDS)
                if k=="destroyed" and CARDS[x["id"]]["type"]!="フォロワー":raise ValueError("破壊フォロワーではありません")
                n=x.get("count")
                if type(n) is not int or not ((n==-1 or 1<=n<=999) if k=="crests" else 1<=n<=99):raise ValueError("カウント不正")
                ids.append(x["id"])
            if len(ids)!=len(set(ids)):raise ValueError("重複ID")
        elif k=="played_costs":
            if any(type(x) is not int or not 0<=x<=999 for x in v):raise ValueError("元コスト不正")
        else:
            for x in v:card(x)
def auto_domains(d):
    """Small finite domains only; no identity ambiguity, no unbounded numbers.
    This is a diagnostic of current NN, not a proof of a future state.
    """
    report=ss.inspect(d)
    if report['mode']!='observed' or report['ready'] or d.get('_sync',{}).get('candidates'):return []
    domains=[]
    for x in report['issues']:
        path=x['path'];k=path.split('.')[-1]
        if x['status'] not in ('unknown','estimated','stale'):return []
        s=spec(d,path)
        if s['kind']=='boolean' and k!='mulligan':
            values=[False,True]+([None] if s.get('optional') else [])
        elif k in ('ep','sep','evo'):
            values=[0,1,2]
        else:return []
        domains.append(dict(path=path,values=values))
    return domains if domains and len(domains)<=3 and math.prod(len(x['values']) for x in domains)<=32 else []

def describe(d):
    r=ss.inspect(d)
    issues=[]
    for x in r["issues"]:
        path=x["path"]
        if x["status"]=="identity_unresolved":continue
        s=spec(d,path);v=ss.value(d,path)
        issues.append(dict(**x,value=v,spec=s,priority=0 if x["status"] in ("contradiction","invalid_value","missing_exact_fusion","invalid_mulligan_size") or path in Z or path.endswith(".id") else 1))
    return dict(mode=r["mode"],ready=r["ready"],issues=issues,candidates=d.get("_sync",{}).get("candidates",[]),auto_domains=auto_domains(d))
def patch(d,path,v):
    validate_value(d,path,v)
    if path in Z:return
    if path in ("seat","mulligan") and not ss.same(ss.value(d,path),v):raise ValueError("先後・マリガン変更は局面編集から行ってください")
    o=parent(d,path);k=path.split(".")[-1]
    if path.startswith("hand.") and k!="id" and not ss.same(ss.value(d,path),v):
        o.pop("_raw_attrs",None);o.pop("_raw_view",None)
    if k=="id" and not ss.same(ss.value(d,path),v):raise ValueError("カードID変更は局面編集から行ってください")
    if v is None and k!="cost":o.pop(k,None)
    else:o[k]=copy.deepcopy(v)
def apply(d,changes,revision):
    if not d.get("_sync") or d["_sync"]["mode"]!="observed":raise ValueError("実対戦状態のみ確認可能")
    if type(revision) is not int or revision!=d["_sync"]["revision"]:raise ValueError("局面更新済み。再確認してください")
    if not isinstance(changes,list) or not 1<=len(changes)<=256:raise ValueError("確認件数不正")
    n=copy.deepcopy(d);m=n["_sync"];paths=set(ss.fields(d));seen=set()
    for c in changes:
        k=c["path"]
        if k not in paths or k in seen:raise ValueError("確認項目不正・重複: "+k)
        if any(k==x["path"] or k.startswith(x["path"]+".") for x in m.get("candidates",[])):raise ValueError("先にカード個体を確定してください")
        patch(n,k,c["value"]);seen.add(k)
    # Any changed identity/zone must be edited in the existing editor; never silently remap.
    # New fields introduced by a fusion edit must be explicitly reviewed in a later batch.
    m["revision"]+=1;m["reference"]=False
    for k in ss.fields(n):
        r=m["fields"].get(k,{})
        if k in seen:
            m["fields"][k]=dict(value=ss.value(n,k),status="confirmed",source="manual_review",at=m["revision"])
        elif not ss.same(r.get("value"),ss.value(n,k)) or k not in m["fields"]:
            m["fields"][k]=dict(value=ss.value(n,k),status="unknown",source="manual_dependency",at=m["revision"])
    # Changing a prerequisite can invalidate derived state; keep explicit batch confirmations.
    for path in seen:
        if not ss.same(ss.value(d,path),ss.value(n,path)):
            if path.endswith(".fusion"):
                deps=[path.rsplit(".",1)[0]+s for s in (".materials",".fusion_turn",".fused",".fused_this_turn")]
            elif path.endswith(".boosts") or path.endswith(".discount"):
                deps=[path.rsplit(".",1)[0]+".cost"]
            elif path.endswith(".turn"):
                deps=[k for k in ss.fields(n) if k.endswith((".fusion_turn",".fused_this_turn",".fresh",".spent",".evolved",".experiment_storm"))]
            else:deps=[]
            for k in deps:
                if k in ss.fields(n) and k not in seen:
                    m["fields"][k]=dict(value=ss.value(n,k),status="unknown",source="manual_dependency",at=m["revision"])
    for i,p in enumerate(n['players']):
        hp,maximum=p.get('hp'),p.get('max_hp',20)
        prefix=f'players.{i}.'
        if type(hp) is int and type(maximum) is int and hp>maximum and all(m['fields'].get(prefix+k,{}).get('status')=='confirmed' for k in ('hp','max_hp')):
            raise ValueError('体力が最大体力を超えています')
    report=ss.inspect(n)
    # Validate concrete contradictions only when both related fields were confirmed.
    for x in report["issues"]:
        if x["status"]=="invalid_value" and x["path"] in seen:raise ValueError("不正値: "+x["path"])
        if x["status"]=="contradiction":
            k=x["path"]
            deps=[k,k.rsplit(".",1)[0]+".max_hp"] if k.endswith(".hp") else [k,k.rsplit(".",1)[0]+".fusion","players.0.turn"]
            if all(m["fields"].get(t,{}).get("status")=="confirmed" for t in deps):raise ValueError("矛盾: "+k)
    if report["ready"]:
        import advisor
        advisor.environment(n)
    return dict(state=n,review=describe(n))
def sensitivity(d,domains,net):
    """Explicit finite alternatives only. Never mark any evidence confirmed or unlock rank."""
    import advisor,torch
    from policy import policy_inputs
    if not d.get("_sync") or d["_sync"]["mode"]!="observed":raise ValueError("実対戦状態のみ")
    if d["_sync"].get("candidates"):raise ValueError("個体候補を先に解決してください")
    unresolved={x["path"] for x in ss.inspect(d)["issues"]}
    if not isinstance(domains,list) or not 1<=len(domains)<=6:raise ValueError("候補は1～6項目")
    paths=[];values=[]
    for x in domains:
        k=x["path"];v=x["values"]
        if k not in unresolved or k in paths or k in Z or not isinstance(v,list) or not 2<=len(v)<=8:raise ValueError("未確認項目の候補形式不正")
        for item in v:validate_value(d,k,item)
        paths.append(k);values.append(v)
    if math.prod(map(len,values))>32:raise ValueError("組合せ上限32")
    results=[];base=None
    for combo in itertools.product(*values):
        n=copy.deepcopy(d)
        for k,v in zip(paths,combo):patch(n,k,v)
        try:
            env,t=advisor.environment(n)
            with torch.inference_mode():
                x=policy_inputs(t,net); logits=net(x); probs=logits.softmax(0)
            if not torch.isfinite(logits).all():raise ValueError("非有限出力")
            top=int(logits.argmax()); act=ps.plain(t.actions); row=dict(values=list(combo),top=act[top],prob=float(probs[top]),legal_count=len(act))
            if base is None:base=(act,x.clone(),logits.clone())
            row.update(same_legal=act==base[0],same_input=act==base[0] and torch.equal(x,base[1]),max_logit_diff=float((logits-base[2]).abs().max()) if act==base[0] else None)
        except Exception as e:row=dict(values=list(combo),error=str(e) or type(e).__name__)
        results.append(row)
    valid=[r for r in results if "error" not in r]
    return dict(paths=paths,variants=results,all_valid=len(valid)==len(results),same_top=bool(valid) and len(valid)==len(results) and all(r["top"]==valid[0]["top"] for r in valid),same_input=bool(valid) and len(valid)==len(results) and all(r["same_input"] for r in valid),same_legal=bool(valid) and len(valid)==len(results) and all(r["same_legal"] for r in valid),other_unknown=sorted(unresolved-set(paths)),formal=False)

def main():
    import argparse
    from pathlib import Path
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('state',type=Path,help='保存局面JSON')
    p.add_argument('--domains',type=Path,help='候補値の配列JSON')
    p.add_argument('--auto',action='store_true',help='小規模な有限候補を自動生成して検査')
    p.add_argument('--model',type=Path,help='CPU方策重み（候補比較時に必須）')
    p.add_argument('--out',type=Path,help='結果JSON')
    a=p.parse_args()
    d=json.loads(a.state.read_text(encoding='utf-8-sig'))
    if d.get('format')==ss.FORMAT:d=d['state']
    r=describe(d)
    if a.domains or a.auto:
        if a.domains and a.auto:p.error('--domains と --auto は排他')
        if not a.model:p.error('候補比較には --model が必要')
        domains=json.loads(a.domains.read_text(encoding='utf-8-sig')) if a.domains else auto_domains(d)
        if domains:
            import advisor
            advisor.torch.set_num_threads(1)
            r['sensitivity']=sensitivity(d,domains,advisor.model(a.model))
        else:r['sensitivity_skipped']='自動生成できる有限候補がありません'
    text=json.dumps(r,ensure_ascii=False,indent=2)
    if a.out:a.out.write_text(text,encoding='utf-8')
    else:print(text)
if __name__=='__main__':main()
