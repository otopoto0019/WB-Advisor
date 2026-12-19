import amulets
from catalog import CARDS
from mechanics import modified,draws,cost,grant,evolve
from expansion_events import earth,all_hit,hit,distribute
from chosen_effects import draw_type,bane_nemesis

def buff_card(c,power,health):
    return modified(modified(c,'attack_bonus',power),'health_bonus',health)

def refresh_hand(g,p):
    for k in sorted(g.rng.sample(range(len(p.hand)),min(2,len(p.hand))),reverse=True):
        p.deck.insert(g.rng.randrange(len(p.deck)+1),p.hand.pop(k))
    draws(g,p,2)

def event(g,kind,p,q,i,u,target,paid):
    if kind=='play':
        if i==10032110 and earth(g,p,1):g.summon(p,90031120)
        if i==10522110:g.draw(p);p.heal(3)
        if i==10533110:
            for _ in range(2):g.summon(p,90031120)
        if i==10533310:
            pool=[c for c in p.deck if CARDS[c]['type']=='フォロワー']
            if pool:
                for k in range(len(p.board)):g.transform_unit(p,k,g.rng.choice(pool))
        if i==10534120 and target:target.damage(10, source=u)
        if i==10544120:g.summon(p,90041130)
        if i==10553110:
            for owner in (p,q):
                for k,v in enumerate(owner.board):
                    if v is not u:g.transform_unit(owner,k,90051110)
        if i==10564120:
            if i+2 not in p.crests and len(p.crests)<5:p.crests.append(i+2)
            refresh_hand(g,p)
        if i==10572110:g.to_hand(p,90073120)
        if i==10643310:all_hit(q.board,cost(i), source=u)
        if i==90044330:q.damage(1, source=u);p.heal(1)
        if i==10673310:
            allies=[v for v in p.board if CARDS[v.id]['cost']>=5 and not v.evo]
            if allies:evolve(g.rng.choice(allies))
            hit(g,q.board,6, source=u)
        if i==10714110:
            if target:target.hp-=u.atk
            p.combo+=1
        if i==10714120:
            for _ in range(2):g.to_hand(p,90011310)
        if i==10724110 and p.rally>=20:grant(p,i+2,1);evolve(u)
        if i==10734110 and earth(g,p,1):grant(p,i+2,1)
        if i==10753110:g.summon(p,90051140);g.summon(p,90051110)
        if i==10844110:
            n=p.drakes-1
            u.atk+=n;u.hp+=n
            if n>=2:evolve(u)
        if i==10853110 and target:target.hp-=3
        if i==10854120 and len(p.grave)+p.bonus_shadows-p.spent_shadows>=20:
            p.spent_shadows+=20
            for k,c in enumerate(p.hand):
                if CARDS[c]['class']=='ナイトメア':p.hand[k]=modified(c,'discount',2)
        if i==10901110:
            if target:target.damage(6, source=u)
            hit(g,[v for v in q.board if v is not target],2, source=u)
        if i==10901310:
            if p.destroyed_followers:
                value=max(CARDS[c]['cost'] for c in p.destroyed_followers)
                c=g.rng.choice([c for c in p.destroyed_followers if CARDS[c]['cost']==value])
                p.deck.insert(g.rng.randrange(len(p.deck)+1),c)
            g.draw(p)
        if i==10903110:
            g.to_hand(p,10901110)
            for v in g.rng.sample(q.board,min(2,len(q.board))):v.damage(sum(CARDS[c]['class']=='ニュートラル' for c in p.hand), source=u)
        if i==10904110 and target:target.damage(9, source=u)
        if i==10913110 and p.combo>=3:draws(g,p,2)
        if i==10913310:
            if target:target.destroy()
            g.draw(p)
        if i==10914120 and target:target.damage(4, source=u)
        if i==10922310:
            if target:target.damage(5, source=u)
            if cost(i)==3:g.to_hand(p,modified(int(i),'discount',2))
        if i==10931120:
            if target:target.damage(7, source=u)
            q.damage(4, source=u)
        if i==10932110:
            for _ in range(3 if paid==8 else 2):
                ally=g.summon(p,10931110)
                if ally and paid==8:ally.granted_ward=True
        if i==10942120:p.heal(3);p.pp=min(p.maxpp,p.pp+3)
        if i==10954110:
            from extra_cards import reanimate
            for _ in range(3):reanimate(g,p,2)
            all_hit(q.board,2, source=u)
    if kind in ('play','super'):
        if i==10604110:
            repeat=True
            while repeat and min(p.hp,q.hp)>0:
                repeat=False
                for m in sorted(g.rng.sample(range(4),2)):
                    if m==0:
                        live=[v for v in q.board if v.hp>0]
                        if live:g.rng.choice(live).destroy()
                    elif m==1:q.damage(2, source=u)
                    elif m==2:p.pp=min(p.maxpp,p.pp+2)
                    else:u.atk+=4;u.hp+=4;repeat=True
        if i==11014120:
            for _ in range(2):
                if g.winner is not None:break
                c=p.deck[-1] if p.deck else None
                n=len(p.hand)
                g.draw(p)
                if len(p.hand)>n and c is not None and CARDS[c]['class']=='エルフ' and CARDS[c]['type']=='フォロワー' and len(p.board+p.amulets)<5:g.summon(p,p.hand.pop(n))
    if kind=='evo':
        if i==10553110:
            for v in p.board+q.board:
                if v is not u:v.damage(1, source=u)
        if i==10644120:
            for _ in range(3 if u.evo==2 else 1):g.to_hand(p,90044330)
        if i==10714110:grant(p,i+2,3)
        if i==10903110:p.pp=min(p.maxpp,p.pp+1)
        if i==10974110:
            draw_type(g,p,bane_nemesis)
            if len(p.deck)==len(set(p.deck)) and i+2 not in p.crests and len(p.crests)<5:p.crests.append(i+2)
        if i==11054120 and i+2 not in p.crests and len(p.crests)<5:p.crests.append(i+2)
    if kind=='super':
        if i==10574120:
            pool=list(dict.fromkeys(c for c in p.deck if CARDS[c]['type']=='スペル' and cost(c)==1))
            for c in g.rng.sample(pool,min(2,len(pool))):g.draw_at(p,p.deck.index(c))
        if i==10714120:grant(p,i+2,3)
        if i==10844120:draws(g,p,3)
        if i==10914110:u.storm=True
        if i==10954110 and i+2 not in p.crests and len(p.crests)<5:p.crests.append(i+2)
    if kind=='end':
        if i==10524110:
            if not u.evo:all_hit(q.board,7, source=u)
            else:
                for _ in range(3):
                    v=g.rng.choice([v for v in p.board+q.board if v is not u and v.hp>0]+[p,q])
                    if v is p or v is q:v.damage(7, source=u)
                    else:v.damage(7, source=u)
                    if min(p.hp,q.hp)<=0:break
        if i==10714120:distribute(g,q,u.atk, source=u)
        if i==10854120:p.heal(4)
    if kind=='death':
        if i==10844110:grant(p,i+2,2)
        if i==10704110:grant(p,i+2,2)
        if i==10914120:g.summon(p,i)
        if i==11054120 and len(p.grave)+p.bonus_shadows-p.spent_shadows>=2:
            p.spent_shadows+=2;g.draw(p)

def end(g,p,q):
    if 11054122 in p.crests:p.bonus_shadows+=2
    if p.combo>=3:
        if 10714122 in p.crests:g.to_hand(p,90011310)
        if 10714112 in p.crests:
            for j,c in enumerate(p.deck):
                if CARDS[c]['type']=='フォロワー':p.deck[j]=buff_card(c,1,1)
        for k,c in enumerate(p.hand):
            if c==10913310:p.hand[k]=modified(c,'discount',1)
    if 10734112 in q.crests:
        ally=g.summon(q,10734110)
        if ally:evolve(ally)
    if set(range(1,9))<=p.played_costs:
        if 10904110 in p.deck and len(p.board+p.amulets)<5:
            p.deck.remove(10904110);g.summon(p,10904110)
        for a in list(p.amulets):
            if a.id==10903210:amulets.decrease(g,p,q,a,max(1,a.count))
    if 10954112 in p.crests:
        eligible=[v for v in p.board+p.amulets if ('【ラストワード】' in CARDS[v.id]['abilities'] and getattr(v,'last_words',True)) or getattr(v,'revivals',0)]
        if eligible:
            v=g.rng.choice(eligible)
            if q.board:g.rng.choice(q.board).destroy()
            if v in p.amulets:amulets.decrease(g,p,q,v,max(1,v.count))
            else:v.destroy()
    for v in list(p.board):
        if getattr(v,'vanish_at_end',False):g.banish(p,v)
    # Advisor may skip opaque private-zone cleanup at the terminal boundary.
    # Normal simulation uses the original iteration and mutation unchanged.
    cleanup=getattr(g,"end_private_cleanup",None)
    for owner in (p,q):
        for zone in (owner.hand,owner.deck):
            if cleanup is not None and not cleanup(zone):continue
            for k,c in enumerate(zone):
                temp=getattr(c,'temporary',0)
                if temp:
                    card=modified(c,'discount',-temp)
                    card.temporary=0
                    zone[k]=card
