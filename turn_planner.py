"""Roll out one player's turn. Draws from a hypothetical deck are always marked."""
from collections import Counter
import json, random
from catalog import ROOT, CARDS
from mechanics import HandCard, cost
from rl_api import RESOURCES, UNIT_FIELDS

PLAYER_KEYS = ('crest_pp','face','last_face','heal_penalty_used','crest_evolved','orca_given',
               'inquiry_step','evo_faith','enhance_faith','gold_mode')
UNIT_KEYS = ('buff_turn','double_attack','orca_bonus','vanish_at_end')
CARD_KEYS = ('temporary','rush','storm','bane','granted_ward','discount','attack_bonus','health_bonus','boosts','drain','fused','fused_this_turn')
DECKS = {name:json.loads((ROOT/name).read_text(encoding='utf-8-sig'))['cards']
         for name in ('w_zikkentai.json','p1.json','p2.json')}

def attrs(o,keys):
    return {k:getattr(o,k) for k in keys if hasattr(o,k)}

def restore(o,data,keys):
    for k in keys:
        if k in data:
            setattr(o,k,data[k])

def pack_card(c):
    return dict(id=int(c), **{k:v for k,v in attrs(c,CARD_KEYS).items() if v}, materials=list(getattr(c,'materials',())))

EXACT_ATTRS = set(CARD_KEYS) | {'materials','fusion_turn','fused','fused_this_turn','drain','atk','hp'}
def hand_view(h):
    return {k:h[k] for k in ('id','cost','boosts','atk','hp','fusion','materials','fusion_turn',*CARD_KEYS) if k in h}

def unpack_exact(i,raw):
    if not isinstance(raw,dict) or set(raw)-EXACT_ATTRS:raise ValueError('保存カードの属性不正')
    if not raw:return int(i)
    c=HandCard(i);c.__dict__.clear()
    for k,v in raw.items():
        if k=='materials':v=tuple(v)
        elif type(v) not in (int,bool):raise ValueError('保存カードの属性値不正')
        setattr(c,k,v)
    return c

def unpack_card(data):
    c=HandCard(data['id'])
    restore(c,data,CARD_KEYS)
    if data.get('materials'):c.materials=tuple(data['materials'])
    return c

def prepare(g,d):
    seat=g.active
    seed=d.get('seed',0)
    rng=random.Random(seed)
    for j in range(2):
        p=g.players[seat^j]
        r=d['players'][j]
        saved=r.get('_deck',[])
        if len(saved)==len(p.deck):
            p.deck=[unpack_card(c) for c in saved]
        else:
            pool=list(DECKS[d.get('deck','w_zikkentai.json')])
            if not j:
                for c in p.hand:
                    if c in pool:pool.remove(c)
            pool=pool or list(DECKS['w_zikkentai.json'])
            rng.shuffle(pool)
            p.deck=(pool*(1+len(p.deck)//len(pool)))[:len(p.deck)]
        if j:
            p.hand=[10001110]*len(p.hand)
    # Do not enter the opponent's turn or deal a fictitious opponent draw.
    g.start=lambda:None

def snapshot(g,seat,d):
    players=[]
    for j in range(2):
        p=g.players[seat^j]
        r=attrs(p,RESOURCES+PLAYER_KEYS)
        r.update(deck_size=len(p.deck),_deck=[pack_card(c) for c in p.deck],
                 hand_size=len(p.hand),shadows=len(p.grave)+p.bonus_shadows-p.spent_shadows,
                 destroyed=[dict(id=i,count=n) for i,n in Counter(p.destroyed_followers).items()],
                 crests=[dict(id=i,count=p.counts.get(i,-1)) for i in p.crests],
                 board=[dict(id=abs(u.id),silenced=u.id<0,**attrs(u,UNIT_FIELDS+UNIT_KEYS)) for u in p.board]
                    +[dict(id=a.id,count=a.count,used=a.used,stage=a.stage) for a in p.amulets],
                 played_costs=sorted(p.played_costs),artifacts=sorted(p.artifacts),
                 dead_amulets=list(p.dead_amulets),faith_cards=sorted(p.faith_cards))
        for key in ('played_cards','other_destroyed'):
            if key in d['players'][j]:
                r[key]=[dict(entry) for entry in d['players'][j][key]]
        players.append(r)
    p=g.players[seat]
    hand=[]
    for c in p.hand:
        h=pack_card(c)
        h.update(cost=cost(c),boosts=getattr(c,'boosts',0),atk=getattr(c,'attack_bonus',0),
                 hp=getattr(c,'health_bonus',0),fusion=(2 if getattr(c,'fusion_turn',None)==p.turn
                 else 1 if h['materials'] else 0))
        if hasattr(c,'fusion_turn'):h['fusion_turn']=c.fusion_turn
        h['_raw_attrs']=dict(getattr(c,'__dict__',{}))
        h['_raw_view']=hand_view(h)
        hand.append(h)
    return dict(seat=seat,players=players,hand=hand,history=d['history'],mulligan=False,
                deck=d.get('deck','w_zikkentai.json'),seed=d.get('seed',0)+1,
                draws=d.get('draws',[]))

def advance(g,seat,d,action):
    """Run exactly one legal action, recording uncertainty and consumed draw overrides."""
    draws=list(d.get('draws',[]))
    notes=[]
    draw_at=g.draw_at
    def record(p,index):
        if p is g.players[seat]:
            known=bool(draws)
            if known:
                i=draws.pop(0)['id']
                if p.deck[index]!=i:
                    if i in p.deck:
                        k=p.deck.index(i)
                        p.deck[k],p.deck[index]=p.deck[index],p.deck[k]
                    else:p.deck[index]=i
            notes.append(('指定ドロー ' if known else '仮ドロー ')+CARDS[p.deck[index]]['name'])
        else:notes.append('相手ドロー（仮）')
        return draw_at(p,index)
    g.draw_at=record
    g.rng.seed(d.get('seed',0))
    before=g.rng.getstate()
    played_id=int(g.players[seat].hand[action[1]]) if action[0] in ('play','alternative') else None
    deck_lens=[len(p.deck) for p in g.players]
    try:
        g.step(action)
    finally:
        g.draw_at=draw_at
    if before!=g.rng.getstate():notes.append('ランダム結果の一例')
    if not notes and deck_lens!=[len(p.deck) for p in g.players]:notes.append('山札変化（仮）')
    state=snapshot(g,seat,{**d,'draws':draws})
    if played_id and 'played_cards' in state['players'][0]:
        entries=state['players'][0]['played_cards']
        entry=next((e for e in entries if e['id']==played_id),None)
        if entry:entry['count']+=1
        else:entries.append(dict(id=played_id,count=1))
    if g.winner is not None:
        state['stop']='勝利' if g.winner==seat else '敗北'
    elif action[0]=='end':
        state['stop']='ターン終了'
    return state,notes

def plan(env,d,rows,score,first=None,limit=40,line=()):
    g=env._game
    seat=g.active
    prepare(g,d)
    steps=[]
    for k in range(limit):
        try:
            if k:
                rows=score(g,env._transition())
            target = first
            if line and first is None:
                target = env._actions.index(line[k])
            label,prob,index=rows[0] if target is None else next(r for r in rows if r[2]==target)
            action=env._actions[index]
            d,notes=advance(g,seat,d,action)
            steps.append(dict(label=label,prob=prob,index=index,state=d,notes=notes))
            if d.get('stop') or first is not None:
                return steps,''
        except Exception as exc:
            return steps,'手順を中断しました。'+(str(exc) or type(exc).__name__)
    return steps,f'{limit}手で表示を打ち切りました。'
