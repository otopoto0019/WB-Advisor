from itertools import combinations
from functools import lru_cache
from catalog import CARDS
from mechanics import HandCard,cost,draws,grant
import amulets

CORES={90071210:90072110,90071220:90072120}
AMULET={11072310,11073310,11074110}
FUSIBLE=set(CORES)|set(CORES.values())|AMULET|{90073110,10933110,10934110}

def accepts(i,c):
    if i in CORES:return CARDS[c]['type']=='アミュレット' and 'アーティファクト' in CARDS[c]['traits']
    if i in CORES.values():return 'アーティファクト' in CARDS[c]['traits']
    if i in AMULET:return CARDS[c]['type']=='アミュレット'
    if i==90073110:return c in (90073120,90073130)
    return True

@lru_cache(256)
def _choices(j,materials):
    return tuple(("fuse",j,*ks) for n in range(1,len(materials)+1)
                 for ks in combinations(materials,n))

def moves(p):
    for j,i in enumerate(p.hand):
        if i not in FUSIBLE or getattr(i,'fusion_turn',None)==p.turn:continue
        materials=[k for k,c in enumerate(p.hand) if k!=j and accepts(i,c)]
        yield from _choices(j,tuple(materials))

def apply(g,p,q,j,ks):
    i=p.hand[j]
    cards=[p.hand[k] for k in ks]
    remaining=HandCard(i,getattr(i,'boosts',0))
    remaining.materials=getattr(i,'materials',())+tuple(map(int,cards))
    remaining.fusion_turn=p.turn
    transform=CORES.get(i)
    if i in CORES.values():
        value=sum(cost(c) for c in cards)
        if value:transform=(90073110,90073120,90073130)[min(3,value)-1]
    if i==90073110 and {90073120,90073130}<=set(remaining.materials):transform=90074110
    p.hand[j]=transform or remaining
    for k in reversed(ks):p.hand.pop(k)
    if i in AMULET:amulets.place(g,p,90001210)
    if i==10934110 and p.pp>=2:p.pp-=2;g.summon(p,10931110)
    has_amulet=any(CARDS[c]['type']=='アミュレット' for c in cards)
    for ally in list(p.board):
        if ally.id==11074120:ally.rush=True
        if has_amulet and ally.id==11072110:
            for v in q.board:v.damage(1,source=ally)
        if has_amulet and ally.id==11073110:
            live=[v for v in q.board if v.hp>0]
            if live:g.rng.choice(live).destroy()
            p.heal(2)
    if 11074122 in p.counts:
        p.counts[11074122]-=1
        if p.counts[11074122]==0:
            p.counts.pop(11074122);p.crests.remove(11074122)
            g.summon(p,11074120)
    g.deaths(p,q)

def event(g,kind,p,q,i,u,target):
    if kind=='play':
        if i in (10071110,10071310):g.to_hand(p,90071210)
        if i in (10072110,10071310):g.to_hand(p,90071220)
        if i==10071310 and target:target.destroy()
        if i in (11072110,11073110):
            for _ in range(2):g.to_hand(p,90001210)
        if i==10671120:
            ally=g.summon(p,90073110)
            if ally:ally.bane=ally.granted_ward=True
        if i==11072120:
            for c in (90072110,90071140):g.summon(p,c)
        if i==90074110:
            for v in q.board:v.damage(5, source=u)
            p.heal(5)
        if i in (10933110,10934110):
            if i==10933110:draws(g,p,2)
            for _ in range(1 if i==10933110 else 2):g.summon(p,10931110)
        if i==11072310:
            for v in q.board:v.damage(8 if getattr(i,'materials',()) else 4, source=u)
        if i==11073310:
            p.heal(2)
            if any(amulets.STACK.get(a.id)=='証拠' and a.count>=2 for a in p.amulets):
                amulets.add_stack(g,p,'証拠',-2)
                from expansion_events import strongest
                strongest(g,q)
        if i==11074110:
            if target:
                for v in q.board:
                    if abs(v.id)==abs(target.id):v.destroy()
            if getattr(i,'materials',()):
                q.max_hp=(q.max_hp+1)//2
                q.hp=min(q.hp,q.max_hp)
    elif kind=='end':
        if i==90073110:p.heal(3)
        if i==90073120:q.damage(3, source=u)
        if i==90073130:
            for v in q.board:v.damage(3, source=u)
    elif kind=='evo' and i==11072110:
        k=next((k for k in reversed(range(len(p.deck))) if '【融合】' in CARDS[p.deck[k]]['abilities']),None)
        if k is not None:g.draw_at(p,k)
    elif kind=='super':
        if i==11074120:u.storm=True
        if i==10934110 and 10934112 not in p.crests and len(p.crests)<5:p.crests.append(10934112)
    elif kind=='death' and i==11074120:grant(p,11074122,2)
