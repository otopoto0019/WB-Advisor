"""Card events for the supported expansion cards. Sources are the bundled Japanese texts."""
import amulets
from catalog import CARDS
class HandCard(int):
    def __new__(cls,i,boosts=0):
        x=super().__new__(cls,i)
        x.__dict__.update(getattr(i,'__dict__',{}))
        x.boosts=boosts
        return x

def cost(i):
    reduction=getattr(i,'boosts',0) if '【スペルブースト時】これのコストを-1する。' in CARDS[i]['abilities'] else 0
    return max(0,CARDS[i]['cost']-reduction-getattr(i,'discount',0))

def modified(i,attr,value):
    card=HandCard(i,getattr(i,'boosts',0))
    setattr(card,attr,getattr(card,attr,0)+value)
    return card

def boost(p,count=1):
    for k,i in enumerate(p.hand):
        if '【スペルブースト時】' in CARDS[i]['abilities']:
            p.hand[k]=HandCard(i,getattr(i,'boosts',0)+count)

def grant(p,which,count):
    if which not in p.crests and len(p.crests)<5:
        p.crests.append(which)
        p.counts[which]=count

def tick(g,p):
    for k in list(p.counts):
        p.counts[k]-=1
        if p.counts[k]==0:
            del p.counts[k]
            p.crests.remove(k)
            if k==11074122:g.summon(p,11074120)
            if k==10844112:g.to_hand(p,modified(10844110,'discount',CARDS[10844110]['cost']-2))
            if k==10704112:
                ally=g.summon(p,10704110)
                if ally:evolve(ally)
            if k==10864122:
                ally=g.summon(p,10864120)
                if ally:evolve(ally)
            if k==10532112:
                q=g.players[1-g.active]
                for unit in p.board+q.board:
                    if not (unit.evo==2 and any(unit is own for own in p.board)):unit.damage(3)
                g.deaths(p,q)
            if k in (10712312,10713312):
                g.to_hand(p,10713310 if k==10712312 else 10712310)

def evolve(u):
    if not u.evo:
        u.evo=1
        u.atk+=2
        u.hp+=2
        if hasattr(u,"on_evolution"):u.on_evolution(u)

def draws(g,p,count):
    for _ in range(count):
        if g.winner is None:g.draw(p)

def event(g,kind,p,q,i,u=None,target=None,paid=0):
    import extra_cards
    extra_cards.event(g,kind,p,q,i,u,target,paid)
    if kind=='end' and i==10461120 and u.evo and u in p.board:
        for v in p.board+q.board:v.damage(2,source=u)
        g.deaths(p,q)
    if kind=='play':
        if i in (10552310,10951110):
            minimum=min(p.hp,q.hp)
            for leader in (p,q):
                if i==10951110 or leader.hp==minimum:
                    leader.damage(2 if i == 10951110 else 3, source=u)
        if i==10601120 and target is not None:target.destroy()
        if i==10651310:
            draws(g,p,2)
            if g.winner is None and len(p.grave)+p.bonus_shadows-p.spent_shadows>=4:
                p.spent_shadows+=4
                p.heal(2)
            p.grave.append(int(i))
        if i==11051310:g.to_hand(p,90051130)
        if i==11052310:amulets.place(g,p,90001210)
        if i in (11001110,11052310):g.to_hand(p,90001210)
        if i==10732120:amulets.add_stack(g,p,'土',2)
        if i==10032310:
            for owner in (p,q):
                for unit in owner.board:
                    if owner is not p or unit.evo!=2:unit.damage(2, source=u)
        if i in (10032310,10731110) and any(amulets.STACK.get(a.id)=='土' for a in p.amulets):
            amulets.add_stack(g,p,'土',-1)
            if i==10032310:g.draw(p)
            else:evolve(u)
        if i==10621110 and paid==3:u.atk+=1;u.hp+=1
        if i==10622120:
            for unit in q.board:
                if unit.hp==1:unit.destroy()
        if i==10822120:
            for unit in q.board:unit.damage(6, source=u)
        if i==10941120 and p.maxpp>=7:evolve(u)
        gifts={10071120:(90071120,1),10611110:(90011120,1),10612110:(90011120,1),10872120:(90071160,1),10831120:(90031310,1)}
        if i in gifts:
            card,count=gifts[i]
            for _ in range(count):g.to_hand(p,card)
        summons={10562110:(i,3),10631310:(10631110,2),10842110:(i,1),10721120:(90021110,1),10744120:(90041120,1)}
        if i in summons:
            card,count=summons[i]
            for _ in range(count):g.summon(p,card)
        if i==10721120:g.to_hand(p,90021120)
        if i==10011120:p.combo+=1
        if i in (10011130,10611120) and p.combo>=3:evolve(u)
        if i==10712110 and p.combo>=3:u.storm=True
        if i==10911110 and p.combo>=3:g.draw(p)
        if i==10012110 and p.combo>=3 and target is not None:target.damage(3, source=u)
        if i==10801120:p.ep=min(2,p.ep+1)
        if i==10804120:p.sep=min(2,p.sep+2)
        if i==10051130 and len(p.grave)+p.bonus_shadows-p.spent_shadows>=4:
            u.storm=True
            p.spent_shadows+=4
        if i in (10571310,10532120):g.draw(p)
        if i==10832110:
            draws(g,p,2)
            if g.winner is None:g.draw(q)
        if i in (10131320,10831310) and target:target.damage(2+getattr(i,'boosts',0), source=u)
        if i==10832310:
            p.heal(2)
            boost(p)
        if i==10833310:
            draws(g,p,2)
            if getattr(i,'boosts',0)>=5:
                p.heal(2)
                p.pp=min(p.maxpp,p.pp+2)
        if i==10531120:
            for v in g.rng.sample(q.board,min(3,len(q.board))):v.damage(3, source=u)
            boost(p,3)
        if i in (10632120,10042120) and paid in (6,7):
            for _ in range(2 if i==10632120 else 1):g.summon(p,i if i==10632120 else 90041120)
        if i==10744120:grant(p,10744122,2)
        if i==10712310:p.heal(1)
        if i==10713310 and q.board:g.rng.choice(q.board).damage(2, source=u)
        if i in (10712310,10713310) and p.combo>=3:grant(p,i+2,1)
        if i==10512310:
            damage=2 if p.combo>=3 else 1
            q.damage(damage, source=u)
            for v in q.board:v.damage(damage, source=u)
        if i==10513310:draws(g,p,p.combo)
        if i==10522310:
            for _ in range(4 if paid==4 else 2):g.summon(p,90021110)
        if i==10551310:
            if target:target.damage(5, source=u)
            p.deck.insert(g.rng.randrange(len(p.deck)+1),int(i))
        if i==10561310:
            if p.hand:
                p.deck.insert(g.rng.randrange(len(p.deck)+1),p.hand.pop(g.rng.randrange(len(p.hand))))
            draws(g,p,3)
        if i==10611310:
            for v in q.board:v.damage(4, source=u)
            for _ in range(2):g.summon(p,90011120)
        if i==90031310 and q.board:g.rng.choice(q.board).damage(3, source=u)
    elif kind=='evo':
        if i==10511110:g.draw(p)
        if i==10611110:g.summon(p,90011120)
    elif kind=='super':
        if i==10702110:
            for _ in range(2):g.summon(p,i)
        if i==10744120 and 10744122 in p.counts:p.counts[10744122]+=2
    elif kind=='attack' and i==10011130:p.heal(2)
    elif kind=='death':
        if i==11051110:amulets.place(g,p,90001210)
        if i in (11051110,11041110,11061110,11071110):
            for _ in range(2 if i in (11061110,11071110) else 1):g.to_hand(p,90001210)
        if i in (10052110,10751110):g.to_hand(p,90051120)
        if i==10872110:g.to_hand(p,90071140)
        if i==10702110:g.draw(p)
        if i in (10532120,10632120):boost(p)
    elif kind=='end':
        if i==90051130:g.banish(p,u)
        if i==10842110:g.to_hand(p,90041130)
        if i==10704120:g.draw(p)
        if i==90011120:evolve(u)
