from dataclasses import dataclass

# ID -> (initial countdown, activation cost). None means no Act ability.
RULES={10022210:(4,None),10061210:(2,2),10062210:(4,1),10072210:(2,None),
       10661210:(3,1),10662210:(4,None),10961210:(3,3)}

@dataclass(eq=False)
class Amulet:
    id:int
    count:int
    used:bool=False
    stage:int=0

def place(g,p,i):
    if len(p.board)+len(p.amulets)>=5:return
    merged=[a for a in p.amulets if i in STACK and STACK.get(a.id)==STACK[i]]
    count=RULES[i][0]+sum(a.count for a in merged)
    # The incoming amulet occupies its slot before banish-triggered summons.
    p.amulets.append(Amulet(i,count))
    for previous in merged:
        vanish(p,previous)


def decrease(g,p,q,a,n):
    a.count-=n
    if a.count>0:return
    p.amulets.remove(a)
    p.grave.append(a.id)
    from remaining_effects import amulet_destroyed,restore_amulets
    amulet_destroyed(g,p,q,a)
    if a.id==10663210:restore_amulets(g,p,1)
    if a.id in CRYSTALS:g.summon(p,CRYSTALS[a.id])
    tokens={10061210:90061130,10062210:90061110,10961210:90061120}
    if a.id in tokens:g.summon(p,tokens[a.id])
    if a.id==10661210:
        g.draw(p)
        if q.board and g.winner is None:g.rng.choice(q.board).destroy()
    if a.id in (10503210,10161210):
        from mechanics import draws
        draws(g,p,2)
    if a.id==10903210:
        pool=list(dict.fromkeys(p.destroyed_followers))
        for c in g.rng.sample(pool,min(4,len(pool))):g.summon(p,c)
        for v in p.board:v.atk+=3;v.hp+=3
    if a.id==90021210:q.hp-=2
    if a.id==10662210:
        for _ in range(2):
            if g.winner is None:g.draw(p)
        for v in q.board:v.damage(2)
        p.heal(2)
    if a.id==10961210 and q.board:g.rng.choice(q.board).damage(4)
    g.deaths(p,q)

STACK={90001210:'証拠',11003210:'証拠',10031210:'土',90031210:'土'}
RULES.update({i:(1,1) for i in STACK})

def enemy_selectable(a):
    from catalog import CARDS
    return a.id not in STACK and '【オーラ】' not in CARDS[a.id]['abilities'].splitlines()

def destroy(g,p,q,a):
    if a in p.amulets and STACK.get(a.id)!='土':
        decrease(g,p,q,a,max(1,a.count))

def vanish(p,a):
    p.amulets.remove(a)
    if a.id==11003210:p.heal(2)
    from remaining_effects import banished
    banished(p.game,p,a.id)

def add_stack(g,p,kind,count):
    for a in p.amulets:
        if STACK.get(a.id)==kind:
            a.count+=count
            if kind=="土" and count<0:
                from mechanics import modified
                for k,c in enumerate(p.hand):
                    if c in (10731310,10733310):p.hand[k]=modified(c,"discount",1)
            if a.count<=0:
                q=g.players[1] if p is g.players[0] else g.players[0]
                decrease(g,p,q,a,0)
            return
    if count>0 and len(p.board)+len(p.amulets)<5:
        p.amulets.append(Amulet(90031210 if kind=='土' else 90001210,count))

RULES[10603210]=(2,None)

PERMANENT={10001210,10602210,10562210,10762210,10963210,10002210}
RULES.update({i:(0,int(i==10963210)) for i in PERMANENT})
RULES[11002210]=(3,None)

def permanent_act(g,p,q,a,targets):
    if a.id==10163220:
        destroy(g,p,q,a)
        for v in p.board+q.board:v.destroy()
        g.deaths(p,q)
        return
    from catalog import CARDS
    if a.id!=10602210:
        p.amulets.remove(a)
        p.grave.append(a.id)
        from remaining_effects import amulet_destroyed
        amulet_destroyed(g,p,q,a)
    if a.id==10001210 and targets:
        enemy=q.board[targets[0]]
        enemy.granted_ward=False
        enemy.lost_ward=True
    if a.id in (10563210,10761210):
        if a.id==10563210:
            from late_events import refresh_hand
            refresh_hand(g,p)
        else:
            if targets:p.deck.insert(g.rng.randrange(len(p.deck)+1),p.hand.pop(targets[0]))
            g.draw(p)
    if a.id==10763210 and targets:q.board[targets[0]].damage(2);g.deaths(p,q)
    if a.id==10602210 and targets and q.deck:p.hand[targets[0]]=g.rng.choice(q.deck)
    if a.id==10002210 and targets:p.board[targets[0]].rush=True
    if a.id==10562210:
        count=sum(u.granted_ward or (not u.lost_ward and '【守護】' in CARDS[u.id]['abilities'].splitlines()) for u in p.board)
        for _ in range(count):
            if g.winner is None:g.draw(p)
    if a.id==10762210:
        for u in q.board:u.damage(1)
        g.deaths(p,q)
    if a.id==10963210:
        g.draw(p)
        if g.winner is None:p.heal(1)

RULES.update({10011210:(2,None),90021210:(7,None),90064210:(1,None),10863210:(2,None)})

PERMANENT.update({10563210,10761210,10763210,10903210})
RULES.update({10503210:(5,None),10563210:(0,0),10761210:(0,0),10763210:(0,0),10903210:(0,None)})

PERMANENT.add(10911210)
RULES.update({10663210:(2,None),10703210:(1,1),10911210:(0,None)})

CRYSTALS = {10661112:10661110, 10662112:10662110, 10663112:10663110,
            10952112:10952110, 10962122:10962120}
RULES.update({i:(4 if i==10952112 else 3, 1 if i==10962122 else None) for i in CRYSTALS})
