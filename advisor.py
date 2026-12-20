"""Local position editor with browser-side capture and policy ranking."""
import argparse,json,webbrowser,hashlib
from pathlib import Path
from http.server import HTTPServer,ThreadingHTTPServer,BaseHTTPRequestHandler
from threading import RLock
from native_bridge import NativeBridge, handle_native
from wb_native_capture import MSSBackend, DXGIBackend

native_bridge=None
normal_lock=RLock()
from functools import lru_cache
import torch
import amulets
from lethal import search
import turn_planner as tp
import state_sync
from battle import Game,Player
from mechanics import HandCard,cost
from catalog import CARDS,EFFECTS,ROOT,ALTERNATE
from rl_api import ShadowverseEnv,RESOURCES,UNIT_FIELDS
from policy import load_model
from policy import policy_inputs
try:
    from policy import LAYOUT
except ImportError:
    LAYOUT = {}

def check(ok,msg):
    if not ok: raise ValueError(msg)

def environment(d):
    env=ShadowverseEnv()
    env.reset(0)
    g=env._game
    s=g.active=int(d['seat'])
    check(s in (0,1),'先後を確認してください')
    if d['mulligan']:
        check(len(d['hand'])==4,'マリガンは手札を4枚にしてください')
        g.players[s].hand=[h['id'] for h in d['hand']]
        env._mulligan=s
        return env,env._transition()
    for idx,r in enumerate(d['players']):
        check(0<=r['deck_size']<=999 and 0<=r['hand_size']<=9,'手札・山札枚数を確認してください')
        p=Player([0]*r['deck_size'])
        p.crest_evolved=p.orca_given=False
        tp.restore(p,r,tp.PLAYER_KEYS)
        p.played_costs=set(r.get('played_costs',[]))
        p.artifacts=set(r.get('artifacts',[]))
        p.faith_cards=set(r.get('faith_cards',[]))
        p.dead_amulets=list(r.get('dead_amulets',[]))
        g.players[s^idx]=p
        p.game=g
        p.own_turn=idx==0
        for k in RESOURCES:
            if k in r:setattr(p,k,r[k])
        check(0<p.hp<=p.max_hp and 0<=p.pp<=11 and 0<=p.maxpp<=10,'体力・PPを確認してください')
        p.bonus_shadows=r['shadows']
        for item in r.get('destroyed', []):
            i,n=item['id'],item['count']
            check(CARDS[i]['type']=='フォロワー' and 1<=n<=99,'破壊履歴を確認してください')
            p.destroyed_followers.extend([i]*n)
        p.hand=[0]*r['hand_size'] if idx else []
        for b in r['board']:
            i=b['id']
            if i in amulets.RULES:
                p.amulets.append(amulets.Amulet(i,b['count'],b['used'],b['stage']))
            else:
                check(CARDS[i]['type']=='フォロワー','場に出せないカードです')
                u=g.make_unit(i)
                for k in UNIT_FIELDS:
                    if k in b:setattr(u,k,b[k])
                check(u.hp>0,'場の体力は1以上です')
                tp.restore(u,b,tp.UNIT_KEYS)
                if b.get('silenced'):
                    CARDS[-i]=dict(CARDS[i],abilities='')
                    u.id=-i
                g.bind_unit(p,u)
                p.board.append(u)
        check(len(r['board'])<=5 and len(r['crests'])<=5,'場・クレストは各5枠までです')
        for c in r['crests']:
            p.crests.append(c['id'])
            p.counts[c['id']]=c['count']
    p=g.players[s]
    for h in d['hand']:
        exact=h.get('_raw_attrs')
        if exact is not None and h.get('_raw_view')==tp.hand_view(h):
            c=tp.unpack_exact(h['id'],exact)
            check(h['cost']==cost(c),'保存カードのコスト不一致')
            p.hand.append(c)
            continue
        c=HandCard(h['id'],h['boosts'])
        tp.restore(c,h,tp.CARD_KEYS)
        if h['cost'] is None:c.discount=0
        elif h['cost']!=cost(c):c.discount=getattr(c,'discount',0)+cost(c)-h['cost']
        c.attack_bonus=h['atk']
        c.health_bonus=h['hp']
        if h['fusion']:
            c.materials=tuple(h.get('materials',())) or (1,)
            c.fusion_turn=h.get('fusion_turn',p.turn if h['fusion']==2 else p.turn-1)
            check(type(c.fusion_turn) is int and (c.fusion_turn==p.turn)==(h['fusion']==2),'融合ターンを確認してください')
        p.hand.append(c)
    check(len(p.hand)<=9,'手札は9枚までです')
    env._mulligan=None
    history=[]
    for h in d['history']:
        i=h['id']
        form=h['form']
        played=ALTERNATE.get(i) if form in ('accelerate','crystallize') else i
        check(played is not None,'相手の使用形態を確認してください')
        history.append((i,played,form,h['pp']))
    env._previous_plays[1-s]=tuple(history)
    return env,env._transition()

@lru_cache(2)
def _cached_model(path,digest):
    net=load_model(path)
    check(net.audit_file_sha256==digest,"モデルファイルが読込中に変更されました")
    return net

def model(path):
    path=Path(path)
    return _cached_model(path,hashlib.sha256(path.read_bytes()).hexdigest())

def position(d):
    env,t=environment(d)
    return env._game,t

def consensus13(d,net,key):
    """Only a first-action NN comparison. Never return a speculative game state."""
    from copy import deepcopy
    check(not d['mulligan'] and key in ('hp','pp','ep','sep'),'比較対象を確認してください')
    limit={'hp':d['players'][1].get('max_hp',20),'pp':11,'ep':2,'sep':2}[key]
    check(type(limit) is int and 1<=limit<=40,'比較範囲外です')
    lo=int(key=='hp')
    first=None
    probabilities=[]
    for value in range(lo,limit+1):
        candidate=deepcopy(d)
        candidate['players'][1][key]=value
        g,t=position(candidate)
        rows=score(g,t,net)
        if not rows or (len(rows)>1 and rows[0][1]-rows[1][1]<1e-7):
            return dict(agreed=False)
        label,p,index=rows[0]
        signature=(tuple(t.actions),t.actions[index],label)
        if first is None:first=signature
        if signature!=first:return dict(agreed=False)
        probabilities.append(p)
    return dict(agreed=True,label=first[2],low=min(probabilities),high=max(probabilities),count=len(probabilities))

def rank(d,path):
    g,t=position(d)
    rows,_=recommend(g,t,model(path))
    return [r[:2] for r in rows]

def recommend(g,t,net):
    result=None if t.observation['mulligan'] else search(g,nodes=512,ms=180)
    rows=score(g,t,net)
    if result and result.line:
        index=t.actions.index(result.line[0])
        rows.sort(key=lambda row: row[2]!=index)
    return rows,result

@torch.inference_mode()
def score(g,t,net):
    from vision10_catalog import replay_only
    check(not replay_only(t.observation),'既存モデルの語彙外です。手動リプレイのみ利用できます。')
    scores=net(policy_inputs(t,net))
    check(torch.isfinite(scores).all().item(),'モデルの出力に異常があります')
    probs=scores.softmax(0).tolist()
    def label(a):
        if a[0]=='replace':
            return '交換せずキープ' if len(a)==1 else '交換 '+ '・'.join(f"{j+1} {CARDS[t.observation['hand'][j]['id']]['name']}" for j in a[1:])
        name=g.label(a)
        if len(a)>2 and isinstance(a[2],tuple):
            source=t.observation['hand'] if a[0]=='play' else t.observation['self']['board']
            name=CARDS[source[a[1]]['id']]['name']+' '+name
        for k,v in [('play ','プレイ '),('evo ','進化 '),('super ','超進化 ')]:
            name=name.replace(k,v)
        return name
    return [[label(t.actions[j]),probs[j],j] for j in sorted(range(len(probs)),key=probs.__getitem__,reverse=True)]

def supplemental_model():
    for name in ('rev23_local.json', 'rev23_model.json'):
        try:
            path = ROOT / name
            if path.stat().st_size > 4 * 1024 * 1024:
                continue
            data = json.loads(path.read_text(encoding='utf8'))
            if isinstance(data, dict) and data.get('format') == 'wb-retrain-23':
                json.dumps(data, allow_nan=False)
                return dict(model=data, local=name == 'rev23_local.json')
        except (ValueError, OSError):
            continue
    return None


def metadata(paths):
    cards={}
    for i,c in CARDS.items():
        if i<=0:continue
        cards[i]=[c['name'],c['cost'],c['type'],*c['stats'],c['abilities'],amulets.RULES.get(i,[None])[0],i in amulets.PERMANENT]
    decks={name:list(dict.fromkeys(json.loads((ROOT/name).read_text(encoding='utf-8-sig'))['cards']))
           for name in ('w_zikkentai.json','p1.json','p2.json')}
    return dict(cards=cards,decks=decks,rev23=supplemental_model(),models=[f.name for f in paths],
        crests={i:v['name'] or v['abilities'][:22] for i,v in EFFECTS.items()},
        quick=decks['w_zikkentai.json'])
class Handler(BaseHTTPRequestHandler):
    def reply(self,data,typ='application/json'):
        body=data if isinstance(data,bytes) else json.dumps(data,ensure_ascii=False).encode()
        self.send_response(200)
        self.send_header('Content-Type',typ+'; charset=utf-8')
        self.send_header('Cache-Control','no-store')
        self.send_header('Content-Length',str(len(body)))
        self.end_headers()
        self.wfile.write(body)
    def do_GET(self):
        if self.path=='/':self.reply((ROOT/'advisor.html').read_bytes(),'text/html')
        elif self.path in ('/rev23.js','/rev22.js','/rev21.js','/rev21_weights.js','/rev20.js','/rev19.js','/rev18.js','/rev12.js','/rev11.js','/vision10_hud.js','/vision10_refs.js','/vision8_draw_events.js','/vision8_extra.js','/vision8_count.js','/vision8_search_ui.js','/vision8_constraints.js','/vision7_queue.js','/vision7_board.js','/vision7_worker.js','/vision6_event_bridge.js','/vision6_log_meta.js','/vision6_log.js','/vision6_pp.js','/vision6_pp_refs.js','/vision6_history.js','/vision5_hybrid.js','/phase4_events.js','/phase5_review.js','/phase4_history.js','/live_capture.js','/state_tracker.js','/capture.js', '/capture_vision.js', '/phase3_vision.js', '/phase3_samples.js', '/capture_presets.js', '/capture.css',
                           '/portal_index.js', '/portal_match.js', '/vision4_position.js', '/vision4_number.js', '/vision4_number_refs.js', '/vision4_position_refs.js', '/vision3_card_search.js', '/vision3_refs.js', '/vision3_patch_search.js', '/vision3_patch_refs.js', '/battle_log.js','/scroll_reader.js','/scroll_capture.js',
                           '/ocr/worker.min.js','/ocr/tesseract.min.js','/ocr/tesseract-core-lstm.wasm.js'):
            mime='text/css' if self.path.endswith('.css') else 'text/javascript'
            self.reply((ROOT/self.path[1:]).read_bytes(),mime)
        elif self.path=='/ocr/jpn.traineddata.gz':
            self.reply((ROOT/'ocr/jpn.traineddata.gz').read_bytes(),'application/gzip')
        elif self.path=='/meta':self.reply(dict(metadata(paths),native_enabled=native_bridge is not None))
        else:self.send_error(404)
    def do_POST(self):
        if self.path.startswith('/native/'):
            return handle_native(self,native_bridge,url)
        with normal_lock:return self._normal_POST()
    def _normal_POST(self):
        if self.path not in ('/rank','/apply','/audit','/phase4','/phase5','/vision3','/vision5','/rev11') or self.headers.get('Content-Type')!='application/json' or self.headers.get('Origin',url)!=url:
            return self.send_error(403)
        try:
            n=int(self.headers['Content-Length'])
            check(0<n<(64*1024*1024 if self.path in ('/audit','/phase4','/phase5','/vision5','/rev11') else 7*1024*1024 if self.path=='/vision3' else 100000),'入力サイズを確認してください')
            d=json.loads(self.rfile.read(n))
            if self.path=='/rev11':
                import rev11,rev12
                op=d['op']
                if op=='opening':r=rev11.opening(d)
                elif op=='recover':r=rev11.recover(d['deck'],d['observed'])
                elif op=='second':r=rev12.second(d)
                elif op in ('trace','match'):
                    i=d.get('model')
                    if i is not None:check(type(i) is int and 0<=i<len(paths),'モデル番号不正')
                    r=(rev12.trace if op=='trace' else rev11.match)(d['before'],d['steps'],d['observed'],model(paths[i]) if i is not None else None)
                elif op=='audit':
                    r=rev11.audit(d['state'])
                    try:
                        check(type(d['model']) is int and 0<=d['model']<len(paths),'モデル番号不正')
                        _,t=environment(d['state'])
                        from vision10_catalog import replay_only
                        check(not replay_only(t.observation),'モデル語彙外')
                        r['fingerprint']=rev11.fingerprint(t,model(paths[d['model']]))
                    except (ValueError,KeyError,IndexError,TypeError,RuntimeError) as exc:
                        r['unavailable']=str(exc) or type(exc).__name__
                else:raise ValueError('Rev11操作不正')
                self.reply(r);return
            if self.path=='/vision5':
                import vision5_replay as hybrid
                check(type(d['model']) is int and 0<=d['model']<len(paths),'モデル番号不正')
                if d.get('operation','replay')=='handoff':
                    self.reply(hybrid.handoff(d['before'],d['steps'],d['draws'],d.get('observed')));return
                check(d.get('operation','replay')=='replay','実行確認操作不正')
                self.reply(hybrid.replay(d['before'],d['steps'],model(paths[d['model']]),capture_audit=d.get('capture_audit') is True));return
            if self.path=='/vision3':
                import vision3_card_search as cards
                self.reply(cards.verify_batch(d));return
            if self.path=='/phase5':
                import phase5_review as review
                op=d.get('operation')
                if op=='inspect':
                    self.reply(review.describe(d['state']))
                elif op=='apply':
                    self.reply(review.apply(d['state'],d['changes'],d['revision']))
                elif op=='sensitivity':
                    check(type(d['model']) is int and 0<=d['model']<len(paths),'モデル番号不正')
                    self.reply(review.sensitivity(d['state'],d['domains'],model(paths[d['model']])))
                else:raise ValueError('Phase 5操作不正')
                return
            if self.path=='/phase4':
                import phase4_sync as ps
                op=d.get('operation')
                if op=='verify22':
                    from rev22 import verify
                    self.reply(verify(d['before'],d['turns'],d['counts'],d['rows'],d.get('steps')))
                elif op=='recover16':
                    from rev16 import recover
                    self.reply(recover(d['before'],d['after']))
                elif op=='accumulate':
                    import vision6_accumulate as ac
                    self.reply(ac.reconcile(d['before'],d['events'],d['complete_fields'],d.get('observed'),d.get('manual_baseline',False)))
                elif op=='accumulate_replay':
                    import vision6_accumulate as ac
                    self.reply(ac.reconcile_replay(d['before'],d['steps'],d['events'],d['complete_fields'],d.get('observed')))
                elif op=='history':
                    self.reply(dict(rows=ps.history(d['rows'])))
                elif op=='legal':
                    _,t=environment(d['before']);self.reply(dict(actions=t.actions))
                elif op=='preview':
                    self.reply(ps.preview(d['before'],d['action'],d.get('observed'),d.get('paths'),d.get('known_draws')))
                elif op=='search_observations':
                    import vision8_search as vs
                    self.reply(vs.search(d['before'],d['observations'],d['targets'],depth=d.get('depth',3),beam=d.get('beam',24),nodes=d.get('nodes',192),ms=d.get('ms',350),frames=d.get('frames'),final_at=d.get('at'),action_count=d.get('action_count'),estimated_action_count=d.get('estimated_action_count'),estimated_action_range=d.get('estimated_action_range'),known_draws=d.get('known_draws'),public_random=d.get('public_random',False),draw_order_candidates=d.get('draw_order_candidates')))
                elif op=='auto_observations':
                    self.reply(ps.auto_observations(d['before'],d['values'],d.get('limit',64)))
                elif op=='auto_candidates':
                    self.reply(ps.auto_candidates(d['before'],d['observed'],d['evidence'],d.get('limit',64)))
                elif op=='candidates':
                    self.reply(ps.candidates(d['before'],d['observed'],d['paths'],d.get('limit',128)))
                else:raise ValueError('Phase 4操作不正')
                return
            check(type(d['model']) is int and 0<=d['model']<len(paths),'モデル番号が不正です')
            path=paths[d['model']]
            net=model(path)
            if self.path=='/audit':
                import input_audit as ia
                op=d.get('operation','current')
                check(op in ('current','compare','replay'),'監査操作が不正です')
                if op=='replay':
                    actual=ia.replay_report(d['reference'],net)
                else:
                    position=d['position'];env,t=environment(position)
                    actual=ia.audit(t,net,editor=position)
                self.reply(dict(actual=actual,sync=state_sync.inspect(position) if op!='replay' else None,comparison=ia.compare_reports(d['reference'],actual) if op!='current' else None))
                return
            w=getattr(net,'input_width',net.net[0].in_features)
            sync=state_sync.require(d)
            if self.path=='/rank' and 'compare13' in d:
                check(d.get('_sync',{}).get('reference') is True,'参考推論の許可が必要です')
                self.reply(consensus13(d,net,d['compare13']))
                return
            env,t=environment(d)
            verification=None
            if self.path=='/rank' and d.get('capture_audit') is True:
                from rev12 import verification as verify
                verification=verify(t,net)
            if self.path=='/rank':
                rows,result=recommend(env._game,t,net)
            else:
                rows,result=score(env._game,t,net),None
            line=result.line if result else ()
            first=d.get('first') if self.path=='/apply' else None
            if self.path=='/apply':
                check(not d['mulligan'] and type(first)==int and 0<=first<len(rows),'合法手を再選択してください')
            steps,notice=([], '') if d['mulligan'] else tp.plan(
                env,d,rows,lambda g,t:score(g,t,net),first,line=line)
            if line and (not steps or steps[-1]['state'].get('stop')!='勝利'):
                raise RuntimeError('確定手順の再現に失敗しました')
            replace=list(t.actions[rows[0][2]][1:]) if d['mulligan'] else None
            self.reply(dict(verification=verification,legal=t.actions,rows=rows,replace=replace,steps=steps,notice=notice,lethal=bool(line),
                            status=result.status if result else '',sync=sync,history=LAYOUT.get(w,('off',))[0]))
        except Exception as e:self.reply(dict(error=str(e) or type(e).__name__))
    def log_message(self,*args):pass
if __name__=='__main__':
    ap=argparse.ArgumentParser()
    ap.add_argument('--model',type=__import__('pathlib').Path)
    ap.add_argument('--port',type=int,default=8765)
    ap.add_argument('--no-browser',action='store_true')
    ap.add_argument('--native-backend',choices=['off','mss','dxgi'],default='off')
    ap.add_argument('--native-fps',type=int,default=10,choices=range(1,31),metavar='1..30')
    ap.add_argument('--native-buffer',type=int,default=3,choices=range(1,9),metavar='1..8')
    ap.add_argument('--native-monitor',type=int,default=1)
    ap.add_argument('--native-device',type=int,default=0)
    ap.add_argument('--native-output',type=int,default=0)
    ap.add_argument('--extended-replay',action='store_true',help='追加カードを手動リプレイに登録。既存モデルの語彙は変更しません')
    a=ap.parse_args()
    if a.extended_replay:
        from vision10_catalog import install
        install()
    torch.set_num_threads(1)
    paths=[a.model] if a.model else sorted((ROOT/'pt').glob('*.pt'))
    check(paths,'pt フォルダに学習済み方策を配置してください')
    if a.native_backend!='off':
        factory=(lambda:MSSBackend(a.native_monitor)) if a.native_backend=='mss' else (lambda:DXGIBackend(a.native_device,a.native_output))
        native_bridge=NativeBridge(factory,a.native_fps,a.native_buffer)
    server=(ThreadingHTTPServer if native_bridge else HTTPServer)(('127.0.0.1',a.port),Handler)
    url=f'http://127.0.0.1:{server.server_port}'
    print(url,flush=True)
    if not a.no_browser:webbrowser.open(url)
    try:server.serve_forever()
    finally:
        if native_bridge:native_bridge.close()
        server.server_close()
