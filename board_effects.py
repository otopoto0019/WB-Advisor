import amulets
from catalog import CARDS
from mechanics import cost,boost,draws,evolve,grant,modified
from expansion_events import all_hit,hit,earth,distribute

def lock(v):v.attack_locked=True

def entry(g,p,u):
    q=g.players[1] if p is g.players[0] else g.players[0]
    for ally in list(p.board):
        if 'アーティファクト' in CARDS[u.id]['traits']:
            if ally.id==10771110:p.heal(1)
            if ally.id==10773110:u.rush=True
            if ally.id==10774120:hit(g,q.board,3, source=ally)
        if ally.id==10834120 and u is not ally:u.rush=True;boost(p)
        if ally.id==10824120 and '兵士' in CARDS[u.id]['traits']:u.atk+=2;u.rush=True;ally.atk+=1
        if ally.id==10754110 and u is not ally and CARDS[u.id]['class']=='ナイトメア':u.rush=True
        if ally.id==10754120 and p.own_turn and '死者' in CARDS[u.id]['traits']:
            u.atk+=1;u.rush=u.granted_ward=True;q.damage(1, source=ally)
    if u.id==10534110 and 10534112 in p.crests:
        q.max_hp=max(0,q.max_hp-2);q.hp=min(q.hp,q.max_hp)

def targeted(g,p,q,u,v):
    i=u.id
    if i in (10712120,11002110,10731120,10752110,10831110,10923110):
        if v:v.damage({10712120:4,11002110:2,10731120:1,10752110:3,10831110:1,10923110:3}[i], source=u)
        if i==10712120:p.combo+=1
        if i==11002110:g.to_hand(p,90001210)
        if i==10731120:amulets.add_stack(g,p,'土',1)
        if i==10752110:g.summon(p,90051110)
        if i==10831110:boost(p)
        if i==10923110:amulets.place(g,p,90021210)
    if i==10552120:
        if v:lock(v)
        g.draw(p)
    if i in (10762120,10764120):
        if v:g.banish(q,v)
        if len(p.amulets)>=3:p.heal(3)

def event(g,kind,p,q,i,u,target,paid):
    if kind=='play':
        if u:targeted(g,p,q,u,target)
        if i in (10721310,10723310):
            if target:target.damage(3 if i==10721310 else 6, source=u)
            if p.rally>=10:
                if i==10721310:
                    if target:lock(target)
                else:all_hit(q.board,len(p.board), source=u)
        if i==10721110 and target:target.damage(3, source=u)
        if i==10722120:
            draws(g,p,2)
            for _ in range(2):g.summon(p,90021110)
        if i==10733310:
            if target:target.destroy()
            amulets.add_stack(g,p,'土',2)
        if i==10734120:all_hit(q.board,6, source=u)
        if i==10742120 and p.maxpp==10:evolve(u)
        if i==10754120 and len(p.grave)+p.bonus_shadows-p.spent_shadows>=10:
            p.spent_shadows+=10
            for _ in range(3):g.summon(p,90051140)
        if i in (10754110,10813310):
            pool=list(dict.fromkeys(int(c) for c in p.deck if CARDS[c]['type']=='フォロワー' and CARDS[c]['cost']<=2 and (i==10813310 or CARDS[c]['class']=='ナイトメア')))
            for c in g.rng.sample(pool,min(2,len(pool))):
                if len(p.board+p.amulets)>=5:break
                idx=g.rng.choice([k for k,value in enumerate(p.deck) if value==c])
                g.summon(p,p.deck.pop(idx))
            if i==10813310:
                for v in p.board:v.atk+=1;v.hp+=1
        if i==10761110 and len(p.amulets)>=3:g.summon(p,i)
        if i==10761120:
            for _ in range(2):
                k=next((k for k in reversed(range(len(p.deck))) if CARDS[p.deck[k]]['type']=='アミュレット'),None)
                if k is not None:g.draw_at(p,k)
        if i==10763110 and len(p.amulets)>=3:
            evolve(u)
            u.barrier=True
        if i==10764110:amulets.place(g,p,90064210)
        if i==10771120:
            for _ in range(2 if len(p.artifacts)>=3 else 1):g.summon(p,i)
        if i==10772120:
            if target:target.destroy()
            if len(p.artifacts)>=3:g.summon(p,90071140);g.summon(p,90071150)
        if i==10773110:
            g.summon(p,90071130)
            if paid==5:g.summon(p,90071150)
        if i in (10773310,10774110):
            all_hit(q.board,len(p.artifacts), source=u)
            if i==10773310:q.damage(1, source=u)
        if i==10811110:
            for v in g.rng.sample(q.board,max(0,len(q.board)-len(p.board))):v.destroy()
        if i==10824110:
            g.summon(p,i)
            if p.rally>=20:q.damage(4, source=u)
        if i==10824120:
            for _ in range(3):g.summon(p,90021110)
        if i==10832320:
            if q.board:
                n=max(v.atk for v in q.board)
                g.rng.choice([v for v in q.board if v.atk==n]).damage(8, source=u)
            q.damage(2, source=u)
            if earth(g,p,2):g.to_hand(p,i)
        if i==10833110:
            for _ in range(2):g.to_hand(p,90031310)
        if i==10834110:
            for n,token in ((10,90034340),(20,90034350)):
                if getattr(i,'boosts',0)>=n:g.to_hand(p,token)
        if i==10871130:
            pool=[c for c in p.destroyed_followers if 'アーティファクト' in CARDS[c]['traits']]
            if pool:g.to_hand(p,g.rng.choice(pool))
        if i==10873310:
            if target:target.damage(6, source=u)
            if len(p.artifacts)>=3:p.ep=min(2,p.ep+1)
        if i==90034340:all_hit(q.board,5, source=u)
        if i==90024330:
            for _ in range(2):hit(g,q.board,4, source=u)
        if i==10823110 and p.turn>=7-g.active:evolve(u)
        if i==10863110 and any(v.evo for v in p.board):evolve(u)
        if i==10874110:
            if target:target.granted_ward=True
            if paid==9:evolve(u);u.storm=True
        if i==10874120:g.to_hand(p,90071130)
        if i==10534110 and i+2 not in p.crests and len(p.crests)<5:p.crests.append(i+2)
        if i==10524120:
            if target:g.banish(q,target)
            g.to_hand(p,90021350)
        if i in (10921110,10922110,10923310,10924110):
            for _ in range(2 if i==10923310 and paid==6 else 1):amulets.place(g,p,90021210)
            if i==10922110:g.to_hand(p,90021320)
            if i==10923310:all_hit(q.board,4 if paid==6 else 2, source=u)
            if i==10924110:
                for a in list(p.amulets):
                    if a.id==90021210:amulets.decrease(g,p,q,a,5)
        if i==90021320:p.heal(2)
        if i==11064110:
            if target:g.banish(q,target)
            g.summon(p,90061140)
        if i==11024120:g.to_hand(p,90021350)
        if i==11021120:g.to_hand(p,90021340)
    if kind in ('play','evo'):
        if i==10803110 and p.destroyed_followers:g.to_hand(p,g.rng.choice(p.destroyed_followers))
        if i==10821130:
            ally=g.summon(p,90021120)
            if ally:setattr(ally,'rush' if kind=='play' else 'granted_ward',True)
        if i==10851130 and p.hp>q.hp:
            for _ in range(2):g.summon(p,90051120)
        if i==10834120:
            for _ in range(2 if kind=='play' else 1):g.summon(p,90031120)
    if kind in ('play','super') and i==10821110:g.summon(p,90021130);all_hit(q.board,3, source=u)
    if kind=='evo':
        if i==10761120:all_hit(q.board,sum(CARDS[c]['type']=='アミュレット' for c in p.hand), source=u)
        if i==10764110:
            rings=[a for a in p.amulets if a.id==90064210]
            if rings:g.rng.choice(rings).count+=1
        if i==10771110:g.summon(p,90071150)
        if i==10774120:g.summon(p,90071140)
        if i==10824110:g.to_hand(p,90024330)
        if i==10822110:g.to_hand(p,90021350)
        if i==10921110:g.to_hand(p,90021330)
        if i==11064110:grant(p,11064112,1)
        if i==11024120:
            if 11024122 not in p.crests:p.gold_mode=0
            grant(p,11024122,2)
        if i==10833110:
            for k,c in enumerate(p.hand):
                if CARDS[c]['type']=='スペル' and 'マナリア' in CARDS[c]['traits']:p.hand[k]=modified(c,'discount',1)
    if kind=='super':
        if i==10734120:g.summon(p,i)
        if i==10754110:
            for v in p.board:
                if v is not u and CARDS[v.id]['class']=='ナイトメア':v.atk+=2;v.hp+=2
        if i==10774120 and len(p.artifacts)>=3:u.storm=True
        if i==10824120:g.summon(p,90021110)
        if i==10534110:
            for _ in range(10):p.deck.insert(g.rng.randrange(len(p.deck)+1),int(i))
        if i==10524120:grant(p,10524122,4)
        if i in (11024120,11064110) and i+2 in p.counts:p.counts[i+2]+=2 if i==11024120 else 1
        if i==10923110:
            for c in (90021310,90021340):g.to_hand(p,modified(c,'discount',CARDS[c]['cost']))
        if i==10833110 and i+2 not in p.crests and len(p.crests)<5:p.crests.append(i+2)
    if kind=='end' and i==10742120:p.heal(2 if u.evo else 1)
    if kind=='death':
        if i==10734120 and earth(g,p,2):q.damage(3, source=u)
        if i==10761110:g.draw(p)
        if i==10763110:p.heal(3)
