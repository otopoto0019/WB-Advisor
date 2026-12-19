from collections import Counter
from itertools import combinations
import amulets
from catalog import CARDS
from mechanics import cost, draws, evolve, modified, grant, boost

def hit(g,board,n,source=None):
    live=[u for u in board if u.hp>0]
    if live:g.rng.choice(live).damage(n, source=source)

def all_hit(board,n,source=None):
    for u in board:u.damage(n, source=source)

def distribute(g,q,n,leader=False,source=None):
    living=[v for v in q.board if v.hp>0]
    for k,follower in enumerate(living):
        assigned=n if not leader and k==len(living)-1 else min(n,follower.hp)
        follower.damage(assigned, source=source)
        n-=assigned
        if not n:break
    if leader:q.damage(n, source=source)


def earth(g,p,n):
    if any(amulets.STACK.get(a.id)=='土' and a.count>=n for a in p.amulets):
        amulets.add_stack(g,p,'土',-n)
        return True
    return False

def strongest(g,q):
    if q.board:
        power=max(u.atk for u in q.board)
        g.rng.choice([u for u in q.board if u.atk==power]).destroy()

def count_one(p):
    return sum(CARDS[u.id]['cost']==1 for u in p.board+p.amulets)

def entry(g,p,u):
    q=g.players[1] if p is g.players[0] else g.players[0]
    traits=CARDS[u.id]['traits']
    for ally in list(p.board):
        if '妖精' in traits and ally.id==10511120:q.damage(1, source=ally)
        if '人形' in traits and ally.id==10972120:q.damage(1, source=ally)
        if '海洋' in traits and ally.id==10542120:ally.rush=ally.bane=True
        if 'ゴーレム' in traits and ally.id==11032120:hit(g,q.board,3, source=ally)
        if ally.id==10674110 and ally is not u and CARDS[u.id]['cost']>=5:evolve(u)
        if 'アーティファクト' in traits and ally.id==10974120:
            live=[v for v in q.board if v.hp>0]
            if live:g.rng.choice(live).destroy()
    if '妖精' in traits:
        for a in p.amulets:
            if a.id==10011210:hit(g,q.board,1)

def after_act(g,p,q,a):
    p.acted=True
    evidence=amulets.STACK.get(a.id)=='証拠'
    p.evidence_acted|=evidence
    for k,c in enumerate(p.hand):
        if c==11032110:p.hand[k]=modified(c,'discount',1)
        if evidence and c in (11021110,11022110,11023110,11024110):
            atk,hp=CARDS[c]['stats']
            power=atk+getattr(c,'attack_bonus',0)
            health=hp+getattr(c,'health_bonus',0)
            result=modified(c,'attack_bonus',health+1-power)
            p.hand[k]=modified(result,'health_bonus',power-health)
    for u in p.board:
        if u.id==11032110:p.heal(1)
        if u.id in (11034110,11033110):hit(g,q.board,3 if u.id==11034110 else 5, source=u)
    if 11034112 in p.crests and not p.crest_pp:
        p.crest_pp=True
        p.pp=min(p.maxpp,p.pp+1)
    g.deaths(p,q)

def event(g,kind,p,q,i,u,target,paid):
    if kind in ('play','evo'):
        if i in (10511120,10513110):
            for _ in range(1 if i==10511120 else 3):g.summon(p,90011110)
        if i==10562120:g.draw(p)
        if i==10563110:p.heal(1)
        if i==11032120 and earth(g,p,1):g.summon(p,90031120)
    if kind in ('play','super'):
        if i==10963110:p.heal(2)
        if i==10974120:g.summon(p,90074150)
        if i==10554120:
            for _ in range(2):
                n=len(p.hand)
                p.deck.extend(p.hand)
                p.hand.clear()
                g.rng.shuffle(p.deck)
                draws(g,p,n)
                if g.winner is not None:return
                if max(Counter(map(cost,p.hand)).values(),default=0)>=4:
                    all_hit(q.board,4, source=u)
                    q.damage(4, source=u)
                    g.deaths(p,q)
                if q.hp<=0:return
    if kind=='play':
        if i==10503310:
            draws(g,p,2)
            strongest(g,q)
            if paid==10:
                all_hit(q.board,4, source=u)
                q.damage(4, source=u)
        if i==10514110:u.atk+=p.combo;u.hp+=p.combo
        if i==10521120 and sum(CARDS[c]['type']=='スペル' for c in p.hand)>=2:
            u.atk+=1;u.hp+=1;u.granted_ward=True
        if i==10542120:g.to_hand(p,90041130)
        if i==10603110:
            for attr in g.rng.sample(['storm','bane','intimidate','drain','aura','barrier'],3):setattr(u,attr,True)
        if i==10511310:
            distribute(g,q,3, source=u)
            g.to_hand(p,90011110)
        if i==10753310:
            distribute(g,q,6, source=u)
            if len(p.grave)+p.bonus_shadows-p.spent_shadows-1>=6:p.spent_shadows+=6;q.damage(2, source=u)
        if i==10532310 and earth(g,p,2):
            for mode in sorted(g.rng.sample(range(3),2)):
                if mode==0:g.summon(p,90031110)
                if mode==1:p.heal(2)
                if mode==2:amulets.add_stack(g,p,'土',3)
        if i in (10673110,10672310,10674110):
            tokens={10673110:(i,i),10672310:(10673110,10671110,10672110),10674110:(10671110,10672110)}
            for token in tokens[i]:
                ally=g.summon(p,token)
                if ally and i==10672310:ally.hp+=1
        if i==10623110:
            if target:target.destroy()
            if paid==6:p.pp=min(p.maxpp,p.pp+3);g.to_hand(p,10621110)
        if i==10624110:
            for attr,minimum in [('bane',0),('drain',7),('storm',8)]:
                if paid>=minimum:
                    ally=g.summon(p,10621110)
                    if ally:setattr(ally,attr,True)
        if i==10713110 and target:target.damage(u.atk, source=u)
        if i==10944110 and p.last_face:u.storm=True
        if i==10941110:
            if p.last_face:u.storm=True
            if getattr(i,'no_last_words',False):u.last_words=False
        if i==10943110:
            for _ in range(2 if p.last_face else 1):hit(g,q.board,4, source=u)
        if i==10943310:distribute(g,q,6 if p.last_face else 3, source=u)
        if i==10953110:all_hit(q.board,3, source=u);p.damage(3, source=u);q.damage(3, source=u)
        if i==10972120:
            for token in (90071120,90071110):g.summon(p,token)
        if i in (11011110,11013110,11023310,11032110,11032310,11034110):amulets.place(g,p,90001210)
        if i==11023310 and p.evidence_acted:g.summon(p,11021110)
        if i==11032310 and p.acted:hit(g,q.board,3, source=u)
        if i==11013310:
            hit(g,q.board,5, source=u)
            g.to_hand(p,modified(11012110,'storm',1) if count_one(p)>=2 else 11012110)
        if i==11014110:
            for token in (11013110,11012110):g.summon(p,token)
        if i==11033110:g.summon(p,11031110)
        if i==11034120:distribute(g,q,sum(a.count for a in p.amulets if amulets.STACK.get(a.id)=='土'),True, source=u)
        if i==11041120:
            for _ in range(3 if paid==7 else 1):hit(g,q.board,3, source=u)
            if paid==7:u.atk+=5;u.hp+=5
        if i==11044120:distribute(g,q,max(0,q.max_hp-q.hp), source=u)
        if i in (11021110,11024110) and (i==11024110 or paid==4):
            copy=g.summon(p,i,copy_from=u)
            if i==11024110:
                if u.atk<u.hp:
                    if copy:copy.bane=True
                    u.drain=True
                if u.atk>u.hp:
                    if copy:copy.granted_ward=True
                    u.storm=True
        if i==11023110:
            for _ in range(2):
                copy=g.summon(p,11021110)
                if copy:copy.atk=u.atk;copy.hp=u.hp
        if i==11022110:
            if target:target.damage(u.atk, source=u)
            amulets.place(g,p,90001210)
        if i==11022310 and target:target.damage(10 if p.evidence_acted else 5, source=u)
        if i==11063110:
            if target:g.banish(q,target)
            for _ in range(2):g.summon(p,90061140)
        if i in (11042310,11043110,11044110):
            indices=[k for k,c in enumerate(p.hand) if amulets.STACK.get(c)=='証拠']
            if i==11042310:hit(g,q.board,4, source=u)
            if i==11044110:p.deck[:]=[c for c in p.deck if CARDS[c]['cost']>4]
            chosen=indices if i==11044110 else g.rng.sample(indices,min(1,len(indices)))
            for k in reversed(chosen):g.discard(p,k)
            if chosen and i==11043110:p.maxpp=min(10,p.maxpp+1)
            if chosen and i==11042310:
                k=next((k for k in reversed(range(len(p.deck))) if CARDS[p.deck[k]]['cost']>=5),None)
                if k is not None:g.draw_at(p,k)
            if i==11044110:
                for _ in chosen:hit(g,q.board,8, source=u)
    if kind=='evo':
        if i==10864120:grant(p,10864122,1)
        if i==10502120:
            def total(owner):return sum(sorted((CARDS[c]['cost'] for c in owner.hand),reverse=True)[:3])
            if total(p)>total(q):
                for enemy in q.board:enemy.destroy()
        if i in (10521120,10522120):
            for _ in range(1 if i==10521120 else 2):g.to_hand(p,90021350)
        if i==10514110:
            for k in reversed(range(len(p.hand))):g.discard(p,k)
            for c in g.rng.sample(q.deck,min(6,len(q.deck))):g.to_hand(p,modified(c,'discount',1) if u.evo==2 else c)
        if i==10544110:u.lost_ward=u.intimidate=True
        if i==10943110:g.summon(p,10942110)
        if i in (11011110,11013110) and count_one(p)>=2:
            if i==11011110:p.heal(2)
            else:g.summon(p,11012110)
        if i==11033110:p.pp=min(p.maxpp,p.pp+1)
        if i==11034110 and 11034112 not in p.crests and len(p.crests)<5:p.crests.append(11034112)
        if i==11022110:g.summon(p,11021110)
        if i==11023110:
            for ally in p.board:
                if ally is not u:ally.bane=True
    if kind=='super':
        if i==10513110:
            for ally in p.board:
                if '妖精' in CARDS[ally.id]['traits']:ally.bane=True
        if i in (10523110,10624110,11014110):
            power={10523110:3,10624110:1,11014110:2}[i]
            for ally in p.board:
                if ally is not u:
                    ally.atk+=power
                    if i!=11014110:ally.hp+=power
        if i==10543110:
            kept=[c for c in p.deck if cost(c) not in (1,3,5,7,9)]
            n=len(p.deck)-len(kept);p.deck[:]=kept;distribute(g,q,n, source=u)
        if i==10674110:q.damage(sum((CARDS[v.id]['cost'] >= 5 for v in p.board)), source=u)
        if i==10953110:draws(g,p,2);p.damage(1, source=u);q.damage(1, source=u)
        if i==10563110:p.heal(1)
        if i==11063110:draws(g,p,2);p.heal(2)
        if i==11044120:u.storm=u.granted_ward=True
    if kind in ('end','evo') and i==10673110:distribute(g,q,3, source=u)
    if kind=='end':
        if i==10564110 and u.evo:
            for v in p.board+q.board:
                if v is not u:v.atk=max(0,v.atk-1);v.hp-=1
        if i==10522120 and sum(CARDS[c]['type']=='スペル' for c in p.hand)>=2:all_hit(q.board,5, source=u)
        if i==10523110:g.summon(p,90021120)
        if i==10544110:
            if u.evo:q.damage(8, source=u)
            else:
                for enemy in g.rng.sample(q.board,min(2,len(q.board))):enemy.damage(8, source=u)
                p.heal(8)
        if i==10713110 and p.combo>=3:g.draw(p)
        if i==10942110:u.atk-=u.turn_bonus;u.turn_bonus=0
    if kind=='attack' and i==10942110 and p.last_face:u.atk+=1;u.turn_bonus+=1
    if kind=='death':
        if i==10941110 and u.last_words:g.to_hand(p,modified(i,'no_last_words',1))
        if i==90074150:p.heal(2)
        if i==11021110:amulets.place(g,p,90001210)
