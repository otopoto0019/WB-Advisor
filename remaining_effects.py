from catalog import CARDS
from mechanics import draws,evolve,grant,modified,cost
from expansion_events import all_hit,hit
import amulets

FAITH={10614120,10624120,10634120,10664120}

def steal_faith(p,amount):
    if p.faith<amount:return False
    p.faith-=amount
    return True

def amulet_destroyed(g,p,q,a):
    p.dead_amulets.append(a.id)
    if 10664120 in p.faith_cards:p.faith+=1
    for u in list(p.board):
        if u.id==10964120:
            stage=getattr(u,'amulet_step',0)%3
            u.amulet_step=stage+1
            if stage==0:
                for v in g.rng.sample(q.board,min(2,len(q.board))):v.damage(3, source=u)
            if stage==1:p.heal(2)
            if stage==2:g.summon(p,90061110)

def restore_amulets(g,p,n):
    choices=list(dict.fromkeys(c for c in p.dead_amulets if CARDS[c]['cost']<=2 and '【ラストワード】' in CARDS[c]['abilities']))
    for c in g.rng.sample(choices,min(n,len(choices))):amulets.place(g,p,c)

def banished(g,p,card,unit=None):
    q=g.players[1] if p is g.players[0] else g.players[0]
    if q.own_turn and CARDS[card]['type']=='フォロワー':
        for u in list(q.board):
            if u.id==11064120 and unit is not None:g.summon(q,unit.id,copy_from=unit)
    if not p.own_turn:return
    for u in list(p.board):
        if u.id==11052110:
            dead=[v for v in p.board if '死者' in CARDS[v.id]['traits']]
            if dead:
                v=g.rng.choice(dead);v.atk+=2;v.hp+=2;v.rush=True
        if u.id==11053110:p.heal(2)
        if u.id==11054110:
            v=g.summon(p,90051110)
            if v:v.atk+=2;v.hp+=4;v.granted_ward=True

def sloth(g,p,used,harmful):
    remaining=set(range(3))-used
    if not remaining:return
    mode=g.rng.choice(sorted(remaining));used.add(mode)
    if mode==0:
        n=-1 if harmful else 1
        for k,c in enumerate(p.hand):
            v=modified(c,'discount',n);v.temporary=getattr(c,'temporary',0)+n;p.hand[k]=v
    if mode==1:
        n=-2 if harmful else 2
        for u in p.board:u.atk=max(0,u.atk+n);u.hp+=n
    if mode==2:
        if harmful:p.hp-=3
        else:p.heal(3)

def event(g,kind,p,q,i,u,target,paid):
    if kind=='play':
        if i==10554110:
            from extra_cards import reanimate
            for n in (4,2):reanimate(g,p,n)
        if i==10614120 and steal_faith(p,10):g.to_hand(p,90014330);p.evo_faith+=1
        if i==10624120:g.to_hand(p,90024320)
        if i==10634120:
            for _ in range(2):
                ally=g.summon(p,10631110)
                if ally:ally.storm=True
        if i==90034330:
            ally=g.summon(p,10631110)
            x=y=z=0
            for _ in range(p.faith):
                n=g.rng.randrange(3)
                x+=int(n==0);y+=int(n==1);z+=int(n==2)
            if ally:ally.atk+=x;ally.hp+=x
            p.heal(y);q.damage(z, source=u)
        if i==10664110:restore_amulets(g,p,2)
        if i==10814120 and paid==4:
            for v in list(p.board):v.atk+=1;v.hp+=1
        if i==10864110:
            keys=[k for k,c in enumerate(p.deck) if CARDS[c]['type']=='フォロワー' and cost(c)<=2]
            if keys and len(p.board+p.amulets)<5:
                v=g.summon(p,p.deck.pop(g.rng.choice(keys)))
                if v and not v.evo:
                    v.evo=2;v.atk+=3;v.hp+=3;g.evolution_triggers(p,v)
        if i==11052110:g.summon(p,90051140)
        if i in (11053110,11054110):
            v=g.summon(p,90051130)
            if v:v.bane=True
        if i==90024320 and target:target.damage(3 if paid==1 else 1, source=u)
    if kind=='evo':
        if i==10624120 and steal_faith(p,5):p.enhance_faith+=1
        if i==10634120:g.to_hand(p,90034330)
        if i==10964120:
            for a in list(p.amulets):
                amulets.destroy(g,p,q,a)
        if i==11052110:amulets.place(g,p,90001210)
        if i==11054110:g.to_hand(p,11052310)
    if kind=='super':
        if i==10864110 and i+2 not in p.crests and len(p.crests)<5:p.crests.append(i+2)
        if i==10654110:u.attack_limit=3
        if i==11053110:
            v=g.summon(p,90051130)
            if v:v.bane=True
    if kind=='end':
        if i==10574110 and u.evo:
            if i+2 not in q.crests:q.sloth_used=set()
            grant(q,i+2,3)
            g.banish(p,u)
        if i==10664120 and steal_faith(p,10):g.to_hand(p,90064320)
    if kind=='death':
        if i==10812110:g.to_hand(p,90011110)
        if i==10861110:g.draw(p)
