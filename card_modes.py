from itertools import combinations
import amulets
from catalog import CARDS
from expansion_events import all_hit,hit,strongest,earth,distribute
from mechanics import draws,modified,boost,evolve,grant

from catalog import MODE_IDS as IDS
EVO={10514120,10733110,10854110,10944120}

def selections(i,p):
    both=(i==10623310 and p.pp>=3 or i==10633310 and p.pp>=6
          or i==10771310 and len(p.artifacts)>=3 or i==10823310 and len(p.board+p.amulets)>=2
          or i==10912310 and p.combo>=2 or i==10962310 and any(CARDS[v.id]['cost']>=6 for v in p.board+p.amulets))
    if both:return [(0,1)]
    if i in (10852310,11043310):return list(combinations(range(4),2))
    count=3 if i in (10514120,10803310,10804110,10864120) else 2
    return [(m,) for m in range(count)]

def apply(g,p,q,i,u,modes,evolution=False):
    if i==10504110:
        for k in reversed(range(len(p.hand))):g.discard(p,k)
    if i==10723110:
        for _ in range(3):g.summon(p,90021110)
    if i==10743110:strongest(g,q)
    if i==10733110 and not earth(g,p,1):return
    if i==10864120:u.damage(3, source=u)
    for m in modes:
        if i==10031110:
            if m==0:boost(p,2)
            elif earth(g,p,1):u.atk+=2;u.hp+=2;u.granted_ward=True
        elif i==10504110:
            if m==0:draws(g,p,8)
            else:
                for _ in range(2):
                    if g.winner is not None:break
                    if p.deck:p.deck[-1]=modified(p.deck[-1],'discount',8)
                    g.draw(p)
        elif i==10514120:
            if m==0:
                for _ in range(2):g.to_hand(p,90011110)
            elif m==1:p.pp=min(p.maxpp,p.pp+2)
            else:distribute(g,q,3, source=u)
        elif i==10564110:
            if m==0:evolve(u)
            else:
                allies=[v for v in p.board if v is not u and not v.evo and (v.granted_ward or not v.lost_ward and '【守護】' in CARDS[v.id]['abilities'].splitlines())]
                if allies:
                    v=g.rng.choice(allies);evolve(v);v.atk+=1;v.hp+=1
        elif i==10613310:
            if m==0:strongest(g,q)
            else:g.summon(p,90011120)
        elif i==10623310:
            if m==0:g.draw(p)
            else:hit(g,q.board,3, source=u)
        elif i==10633310:
            for _ in range(m+1):
                ally=g.summon(p,10631110)
                if ally:ally.atk+=1;ally.storm=m==0
        elif i==10723110:
            for v in p.board:
                if v is u:continue
                if m==0:v.atk+=1;v.rush=True
                else:v.hp+=1;v.granted_ward=True
        elif i==10733110:
            if m==0:all_hit(q.board,3, source=u)
            else:draws(g,p,2)
        elif i==10743110:
            if m==0:evolve(u)
            else:u.hidden=True
        elif i==10771310:g.to_hand(p,(90071130,90071140)[m])
        elif i==10803310:
            if m==0:hit(g,q.board,3, source=u)
            elif m==1:
                from extra_cards import reanimate
                reanimate(g,p,2)
            else:
                for v in p.board:v.atk+=1
        elif i==10804110:
            for owner in (p,q):
                if m==0:
                    for v in list(owner.board):
                        if v is not u:g.banish(owner,v)
                elif m==1:
                    for a in list(owner.amulets):amulets.vanish(owner,a)
                else:owner.crests.clear();owner.counts.clear()
        elif i in (10823310,10962310):
            if m==0:hit(g,q.board,4 if i==10823310 else 3, source=u)
            else:p.heal(2)
        elif i==10852310:
            if m==0:q.damage(1, source=u)
            elif m==1:p.heal(2)
            elif m==2:hit(g,q.board,3, source=u)
            else:p.bonus_shadows+=4
        elif i==10854110:
            if evolution:
                if m==0:draws(g,p,2)
                else:p.pp=min(p.maxpp,p.pp+2)
            elif m==0:q.damage(4, source=u);p.heal(4)
            else:all_hit(q.board,5, source=u);p.ep=min(2,p.ep+1)
        elif i==10864120:
            if m==0:all_hit(q.board,3, source=u)
            elif m==1:q.damage(3, source=u)
            else:p.heal(3)
        elif i==10912310:
            if m==0:hit(g,q.board,4, source=u)
            else:g.to_hand(p,90011310);g.to_hand(p,90011110)
        elif i==10944120:
            if m==0:g.draw(p);p.heal(3)
            else:
                for v in q.board:v.hp-=4
        elif i==10954120:
            if m==0:u.storm=True;p.damage(2, source=u)
            else:u.granted_ward=True;all_hit(q.board,8, source=u)
        elif i==10971310:
            if m==0:all_hit(q.board,5, source=u)
            else:
                for _ in range(2):g.summon(p,90071150)
        elif i==11031120:
            if m==0:
                if earth(g,p,1):hit(g,q.board,2, source=u)
            else:amulets.add_stack(g,p,'土',2)
        elif i==11043310:
            if m==0:g.summon(p,11012110)
            elif m==1:
                for v in p.board[:2]:v.atk+=1
            elif m==2:
                for _ in range(3):g.to_hand(p,90001210)
            else:hit(g,q.board,4, source=u)
        elif i==11063310:
            if m==0:hit(g,q.board,4, source=u);grant(p,11063312,2)
            else:g.summon(p,90061140)
        if g.winner is not None or min(p.hp,q.hp)<=0:break
    g.deaths(p,q)
