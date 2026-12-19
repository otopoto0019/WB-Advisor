from catalog import CARDS
from mechanics import draws, modified
import amulets

def entry(g,p,u):
    if u.id==90071130:g.draw(p)
    for ally in list(p.board):
        if ally.id==10632110 and u.id==10631110:p.heal(1)
        if ally.id==10541120 and '海洋' in CARDS[u.id]['traits']:p.heal(2)
        if ally.id==10852110 and u.id==90051120:u.rush=True

def event(g,kind,p,q,i,u,target,paid):
    if kind=='end' and i==10642120:
        from mechanics import evolve
        evolve(u)
    if kind=='end' and i==10962110:p.heal(1)
    if kind=='attack' and i==10631110 and 10634112 in p.crests:u.atk+=1
    if kind=='attack' and i==11061120:
        u.atk+=2
        u.hp+=2
        u.barrier=True
    if kind in ('play','evo'):
        if i==10912120 and q.hand:g.to_hand(p,g.rng.choice(q.hand))
        if i==10772110:g.to_hand(p,90071140)
        if i==10971120:g.summon(p,90071130)
        if i==11011120:
            for _ in range(2):g.summon(p,i)
        if i==10852120:
            p.damage(1, source=u)
            q.damage(1, source=u)
            for enemy in q.board:enemy.damage(1, source=u)
    if kind=='play':
        if i==10822310:
            if q.board:
                strongest=max(v.atk for v in q.board)
                victim=g.rng.choice([v for v in q.board if v.atk==strongest])
                victim.hp-=10
                victim.atk=max(0,victim.atk-10)
            if paid==6:
                for _ in range(3):g.summon(p,90022110)
        if i==10964110 and target:target.destroy()
        if i==10912110:g.to_hand(p,modified(90011110,'bane',1) if p.combo>=3 else 90011110)
        if i==11071310:g.to_hand(p,modified(90071120,g.rng.choice(('bane','granted_ward')),1))
        if i==10722310:
            for _ in range(2 if p.rally>=10 else 1):g.to_hand(p,modified(90021120,'rush',1))
        if i==10772310:
            for ally in p.board:ally.atk+=1
            if p.turn>=7-g.active:
                for k,c in enumerate(p.hand):
                    if CARDS[c]['type']=='フォロワー':p.hand[k]=modified(c,'attack_bonus',1)
        if i==10932310:
            ally=g.summon(p,10931110)
            if ally:ally.atk+=1
            g.to_hand(p,modified(10931110,'attack_bonus',1))
        if i==10802310:
            if q.hand:g.to_hand(p,modified(g.rng.choice(q.hand),'discount',1))
            g.draw(p)
        if i==10674120 and any(CARDS[v.id]['cost']>=5 for v in p.board):g.to_hand(p,90074320)
        if i==10711110:g.summon(p,i,copy_from=u)
        if i==10551110 and paid==6:
            u.hp+=6
            u.bane=u.barrier=True
        if i==11021310:
            from mechanics import evolve
            for _ in range(2):
                ally=g.summon(p,90021120)
                if ally:
                    evolve(ally)
                    ally.barrier=True
        if i==10813110:
            g.summon(p,10812120)
            for ally in p.board:ally.barrier=True
        if i==10634110:
            for _ in range(2):g.summon(p,10631110)
        if i==10744110:
            for enemy in q.board:enemy.damage(9, source=u)
        if i==11004110 and target:target.damage(9, source=u)
        if i==10962110:u.hidden=True
        if i==10532110:
            from mechanics import grant
            grant(p,10532112,2)
        if i==10613110:g.summon(p,90011120)
        if i in (10612310,90054330,10731310):draws(g,p,2)
        if i==10731310:amulets.add_stack(g,p,'土',1)
        if i==10654120 and len(p.grave)+p.bonus_shadows-p.spent_shadows>=4:
            from mechanics import evolve
            p.spent_shadows+=4
            evolve(u)
        if i==10561120 and paid==4:
            g.draw(p)
            u.bane=True
        if i==10571120:
            k=next((k for k in reversed(range(len(p.deck))) if CARDS[p.deck[k]]['type']=='スペル'),None)
            if k is not None:g.draw_at(p,k)
        summons={10633110:(10631110,10631110),10632110:(10631110,10631110),
                 10631120:(10002120,),10541120:(90041130,),10941310:(90041110,),
                 10663110:(i,),10552110:(90051130,90051110),10571110:(90071120,90071110),
                 10852110:(90051120,)*3,11062120:(90061110,),10922120:(90021120,)*2}
        for token in summons.get(i,()):
            ally=g.summon(p,token)
            if ally and i==10571110 and paid==7:ally.storm=True
            if ally and i==10922120 and paid==7:
                ally.atk+=3
                ally.rush=True
        if i==10922120 and paid==7:
            u.atk+=3
            u.rush=True
        if i==10941310 and paid==3 and q.board:g.rng.choice(q.board).damage(3, source=u)
        if i in (10873110,10973110,10861130,10814110) and target:target.destroy()
        if i==10561110 and target:target.damage(2, source=u)
        if i==10873110:g.summon(p,90071160)
        if i==10973110 and len(set(p.deck))==len(p.deck):u.storm=True
        if i==10814110:
            for ally in p.board:
                if ally is not u:ally.atk+=1;ally.hp+=1
        if i==10622110 and paid==4:u.atk+=2;u.hp+=2
        if i==10573110:p.pp=min(p.maxpp,p.pp+len(p.board)-1)
        if i==10932120:
            count=len(p.hand)
            p.deck.extend(p.hand)
            p.hand.clear()
            g.rng.shuffle(p.deck)
            draws(g,p,count)
        if i==11031110:amulets.place(g,p,90001210)
        if i==11053310:
            evidence=[a for a in p.amulets if amulets.STACK.get(a.id)=='証拠']
            damage=sum(a.count for a in evidence)
            for enemy in q.board:enemy.damage(damage, source=u)
            for a in evidence:amulets.vanish(p,a)
        if i==10952310:
            for _ in range(2 if paid==4 else 1):
                live=[enemy for enemy in q.board if enemy.hp>0]
                if live:g.rng.choice(live).damage(3, source=u)
                p.damage(1, source=u)
                q.damage(1, source=u)
                if min(p.hp,q.hp)<=0:break
    elif kind=='evo':
        if i==10532110 and 10532112 in p.crests:
            p.crests.remove(10532112)
            p.counts.pop(10532112,None)
            for unit in p.board+q.board:
                if not (unit.evo==2 and any(unit is own for own in p.board)):unit.damage(3)
            g.deaths(p,q)
        if i==10964110 and 10964112 not in p.crests and len(p.crests)<5:p.crests.append(10964112)
        if i==10552110:g.summon(p,90051140)
        if i==10052120:
            for _ in range(2):
                ghost=g.summon(p,90051130)
                if ghost and u.evo==2:ghost.drain=True
        if i==10633110:
            for ally in p.board:
                if ally.id==10631110:ally.atk+=1
        if i==11062120:
            for ally in p.board:
                if ally is not u:ally.atk+=1;ally.hp+=1
    elif kind=='super':
        if i==10732110 and any(amulets.STACK.get(a.id)=='土' and a.count>=2 for a in p.amulets):
            amulets.add_stack(g,p,'土',-2)
            for _ in range(2):g.summon(p,i)
        crest={10634110:10634112,10744110:10744112,11004110:11004112}.get(i)
        owner=q if i==10744110 else p
        if crest and crest not in owner.crests and len(owner.crests)<5:owner.crests.append(crest)
        if i==10022120:
            for k in reversed(range(len(p.deck))):
                if p.deck[k]==i:p.deck[k]=modified(p.deck[k],'storm',1);g.draw_at(p,k)
    if kind=='super' and i==10631120:
        for ally in p.board:
            if ally is not u:ally.rush=True
    elif kind=='death':
        if i==10732110:amulets.add_stack(g,p,'土',2)
        if i==10573110:draws(g,p,2)
        if i==10751120:g.summon(p,90051110)
        if i==10951120 and u.last_words:
            ally=g.summon(p,i)
            if ally:
                ally.atk+=1
                ally.rush=True
                ally.last_words=False
