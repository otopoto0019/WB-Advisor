"""Additional rotation effects, including effects on summoned followers."""
import remaining_effects
import late_events
import board_effects
import expansion_events
import fusion
import follower_events
import rotation_more
from catalog import CARDS
from mechanics import cost, draws, evolve

def reanimate(g,p,limit):
    eligible=[card for card in p.destroyed_followers if CARDS[card]['cost']<=limit]
    if eligible:
        highest=max(CARDS[card]['cost'] for card in eligible)
        g.summon(p,g.rng.choice([card for card in eligible if CARDS[card]['cost']==highest]))

def on_entry(g,p,u):
    board_effects.entry(g,p,u)
    expansion_events.entry(g,p,u)
    follower_events.entry(g,p,u)
    rotation_more.entry(p,u)
    if u.id==10661110:
        p.heal(2)
    if u.id==90061140:
        if p.hand:
            minimum=min(map(cost,p.hand))
            choices=[k for k,card in enumerate(p.hand) if cost(card)==minimum]
            p.hand.pop(g.rng.choice(choices))
        evolve(u)

def event(g,kind,p,q,i,u,target,paid):
    fusion.event(g,kind,p,q,i,u,target)
    remaining_effects.event(g,kind,p,q,i,u,target,paid)
    late_events.event(g,kind,p,q,i,u,target,paid)
    board_effects.event(g,kind,p,q,i,u,target,paid)
    expansion_events.event(g,kind,p,q,i,u,target,paid)
    follower_events.event(g,kind,p,q,i,u,target,paid)
    rotation_more.event(g,kind,p,q,i,u,target,paid)
    if kind=='play':
        if i==10614110:
            for _ in range(3):g.summon(p,90011120)
        if i==10724120:
            for _ in range(2):g.summon(p,90021120)
            for ally in p.board:
                if ally is not u and CARDS[ally.id]['class']=='ロイヤル':
                    ally.atk+=1
                    ally.hp+=3
                    ally.granted_ward=True
        if i==10551120:reanimate(g,p,2)
        if i==10752120:
            if target:
                target.destroy()
                g.deaths(p,q)
            reanimate(g,p,2)
        if i==10652110 and paid==8:reanimate(g,p,9)
        if i==10951310:
            g.summon(p,90051130)
            g.summon(p,90051140)
        elif i==10671110:draws(g,p,3)
        elif i==11062310:
            for _ in range(4 if paid==8 else 2):g.summon(p,90061140)
        elif i==10672110:
            copy=g.summon(p,i)
            if copy:evolve(copy)
            evolve(u)
        elif i==10621310:
            for _ in range(3):
                soldier=g.summon(p,10621110)
                if soldier and paid==7:
                    soldier.atk+=2
                    soldier.hp+=2
        elif i==10752310:
            for token in (90051130,90051120,90051110):
                follower=g.summon(p,token)
                if follower:evolve(follower)
        elif i==10812120:g.summon(p,10813110)
        elif i==10952120:
            if target:target.destroy()
            q.damage(2, source=u)
        elif i==11011310:
            for _ in range(3 if paid==6 else 1):
                fairy=g.summon(p,90011110)
                if fairy:evolve(fairy)
        elif i==11062110:g.to_hand(p,90061140)
        elif i==10841110 and p.hp<=10:evolve(u)
        elif i==10861120:
            sister=g.summon(p,10061110)
            if sister:
                sister.atk+=2
                sister.hp-=2
                sister.storm=True
        elif i==11041310:
            g.draw(p)
            if g.winner is None:
                p.heal(1)
                if p.maxpp>=7:p.maxpp=min(10,p.maxpp+1)
        elif i==90011310:p.heal(1)
    elif kind=='evo':
        if i==10551120:reanimate(g,p,2)
        if i==10072120:
            for _ in range(2 if u.evo==2 else 1):g.summon(p,i)
        if i==11062110:p.pp=min(p.maxpp,p.pp+1)
    elif kind=='death':
        if i==10862110 and u.last_words:
            replacement=g.summon(p,i)
            if replacement:replacement.last_words=False
        if i==90061140:q.damage(2, source=u)
        if i==10651120:g.to_hand(p,90051130)
        if i==10851120:g.to_hand(p,90051120)
        if i==10952110:
            living=[v for v in q.board if v.hp>0]
            if living:g.rng.choice(living).destroy()
            p.heal(2)
        if i==90051140 and u.last_words:
            zombie=g.summon(p,i)
            if zombie:zombie.last_words=False
    elif kind=='attack':
        if i==11052120 and len(p.grave)+p.bonus_shadows-p.spent_shadows>=4:
            p.spent_shadows+=4
            for enemy in q.board:enemy.damage(4, source=u)
        if i==11042120:
            candidates=[v for v in p.board if v is not u and not v.evo]
            if candidates:evolve(g.rng.choice(candidates))
        if i==10851120:
            p.damage(1, source=u)
            q.damage(1, source=u)
    elif kind=='end' and i==11012120:
        g.to_hand(p,90011310)
        g.to_hand(p,90011110)
