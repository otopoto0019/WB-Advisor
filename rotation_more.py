"""Follower entry, play and evolution effects for additional rotation cards."""
from collections import Counter
from catalog import CARDS
from mechanics import evolve, draws, grant, cost
import amulets

def entry(p,u):
    if u.id==10931110:
        if p.experiments>=5:
            u.atk+=3
            u.hp+=3
        p.experiments+=1
    if u.id==11012110:
        others=[v for v in p.board+p.amulets if v is not u]
        if sum(CARDS[v.id]['cost']==1 for v in others)>=2:
            u.atk+=2
            u.hp+=1

def event(g,kind,p,q,i,u,target,paid):
    if kind=='play':
        if i in (10553310,11012310,10622310):
            if i==11012310:amulets.place(g,p,90001210)
            grant(p,i+2,2)
            if i==10622310 and paid==3 and i+2 in p.counts:p.counts[i+2]+=2
        if i==11033310:
            g.to_hand(p,90001210)
            if 11033312 not in p.crests and len(p.crests)<5:
                p.crests.append(11033312)
                p.inquiry_step=0
        if i==10641120 and paid==6:
            for _ in range(2):g.summon(p,i)
        if i==10512110 and p.combo>=5:
            other=g.summon(p,i)
            if other:evolve(other)
            evolve(u)
        if i==10531110:amulets.add_stack(g,p,'土',2)
        if i in (10542110,10802110):
            if target:target.damage(7 if i==10542110 else 4, source=u)
            if i==10542110:g.summon(p,90041120)
        if i==10921310:
            for _ in range(5 if paid==6 else 1):
                knight=g.summon(p,90021120)
                if knight:knight.granted_ward=True
        if i==10652120 and paid==7:u.storm=True
        if i==11003110:
            for enemy in q.board:enemy.damage(2, source=u)
            for _ in range(2):g.to_hand(p,90001210)
        if i==10741310:
            p.maxpp=min(10,p.maxpp+1)
            for zone in (p.hand,p.deck):
                for j,card in enumerate(zone):
                    if card==i:zone[j]=10742310
        if i==10933310:
            g.summon(p,10931110)
            for _ in range(2):
                live=[v for v in q.board if v.hp>0]
                if live:g.rng.choice(live).damage(7, source=u)
    if kind in ('play','evo'):
        if i==10662120:g.summon(p,90061110)
        if i==10811120:
            for _ in range(2):g.summon(p,90011110)
    if kind=='evo' and i==10802110:u.storm=True
    if kind=='super' and i==10531110:
        for _ in range(2):g.summon(p,90031120)
    if kind=='death':
        if i==10641120:p.heal(1)
        if i==10641110:draws(g,p,2)
        if i==10722110:g.summon(p,90021110)
        if i==10871110 and u.last_words:
            copy=g.summon(p,i)
            if copy:copy.last_words=False

def end_effects(g,p,q):
    if 10964112 in p.crests and any(CARDS[v.id]["cost"]>=6 for v in p.board+p.amulets):
        q.hp-=1
        p.heal(1)
    for a in list(p.amulets):
        if a.id==10703210:
            if a.stage==0:
                if q.board:g.rng.choice(q.board).damage(2)
            elif a.stage==1:p.heal(2)
            else:q.hp-=2;amulets.decrease(g,p,q,a,max(1,a.count))
            a.stage+=1
        if a.id==90064210 and len(p.amulets)>=3:
            for v in q.board:v.damage(3)
            q.hp-=3
        if a.id==10863210:
            g.draw(p)
            p.heal(max((v.evo for v in p.board),default=0))
        if a.id==11002210:
            if q.board:g.banish(q,g.rng.choice(q.board))
            amulets.place(g,q,90001210)
        if a.id==10603210:
            for unit in p.board+q.board:
                if 'アサイラント' not in CARDS[unit.id]['traits']:
                    if not (unit.evo==2 and any(unit is v for v in p.board)):unit.damage(2)
            g.deaths(p,q)
    if 10553312 in p.crests and g.winner is None:
        g.draw(p)
        if g.winner is None and max(Counter(map(cost,p.hand)).values(),default=0)>=4:
            skeleton=g.summon(p,90051110)
            if skeleton:skeleton.granted_ward=True

def after_act(g,p,q):
    if 11033312 not in p.crests or g.winner is not None:return
    if p.inquiry_step==0:
        if q.board:g.rng.choice(q.board).damage(3)
        g.deaths(p,q)
    elif p.inquiry_step==1:p.heal(2)
    else:
        p.ep=min(2,p.ep+1)
        p.crests.remove(11033312)
    p.inquiry_step+=1
