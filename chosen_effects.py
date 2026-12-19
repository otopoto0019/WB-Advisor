from itertools import combinations
from catalog import CARDS
from mechanics import draws,evolve,cost,modified,HandCard,grant
from expansion_events import hit,earth
import amulets

# The domain is the zone in which the controlling player chooses a target.
PLAY={10061130:'ally',10741120:'ally',10653110:'ally',10641310:'ally',10572310:'hand',10574120:'hand',
      10643110:'hand',10842120:'hand',10844120:'hand',10853310:'hand',10972310:'hand',
      10843310:'enemy_or_leader',10972110:'enemy',10914110:'enemy',11022120:'enemy',
      10763210:'enemy',10563210:'enemy',10761210:'hand',10573310:'field'}
EVOLVE={10061130:'ally',10913110:'ally',10942120:'ally',10741120:'hand_follower',10853110:'hand_follower',
        10931120:'hand_boost',10932110:'experiment',10544120:'hand',10502110:'hand',10643110:'hand',
        10842120:'hand',10534120:'field_follower',10734110:'enemy'}
SUPER={10032110:'golem',10533110:'golem',10572110:'artifact_hand',10753110:'ally',11022120:'enemy'}

PLAY.update({10663210:'field',10664120:'field',90064320:'field',90014330:'unevolved'})
SUPER[10664110]='field'
EVOLVE.update({10861110:'enemy',11064120:'enemy'})

def domain(i,action):
    if action=='play':return PLAY.get(i)
    if action=='super' and i in SUPER:return SUPER[i]
    return EVOLVE.get(i)

def options(p,q,i,action,j,selectable):
    zone=domain(i,action)
    if action=='play' and CARDS[i]['type']!='スペル' and len(p.board+p.amulets)>=5:return []
    if i==10734110 and not any(amulets.STACK.get(a.id)=='土' and a.count>=1 for a in p.amulets):return [(action,j)]
    if (i==10914110 and p.combo>=2 or i==10972110 and len(p.deck)!=len(set(p.deck)) or i==11022120 and not p.amulets):
        return [(action,j)]
    if zone in ('ally','experiment','golem','unevolved'):
        keys=[('自軍',k) for k,v in enumerate(p.board) if (action=='play' or k!=j or zone!='ally') and (zone!='unevolved' or not v.evo) and (zone!='experiment' or abs(v.id)==10931110) and (zone!='golem' or 'ゴーレム' in CARDS[v.id]['traits'])]
    elif 'hand' in zone:
        keys=[('手札',k) for k,c in enumerate(p.hand) if not(action=='play' and k==j)
              and (zone!='hand_follower' or CARDS[c]['type']=='フォロワー')
              and (zone!='hand_boost' or '【スペルブースト時】' in CARDS[c]['abilities'])
              and (zone!='artifact_hand' or CARDS[c]['type']=='フォロワー' and cost(c)<=5 and 'アーティファクト' in CARDS[c]['traits'])]
    else:
        keys=[('敵軍',k) for k in selectable]
        if zone=='enemy_or_leader':keys.append(('敵リーダー',0))
        if zone in ('field','field_follower'):keys.extend(('自軍',k) for k in range(len(p.board)) if action=='play' or k!=j)
        if zone=='field':
            keys.extend(('自陣アミュレット',k) for k in range(len(p.amulets)))
            keys.extend(('敵陣アミュレット',k) for k,a in enumerate(q.amulets) if amulets.enemy_selectable(a))
    count={10664120:3,10502110:3,10844120:2}.get(i,1)
    if action != "play" or CARDS[i]["type"] != "スペル":
        count=min(count,len(keys))
    return [(action,j,*selection) for selection in combinations(keys,count)]

def draw_type(g,p,predicate):
    k=next((k for k in reversed(range(len(p.deck))) if predicate(CARDS[p.deck[k]])),None)
    if k is not None:g.draw_at(p,k)

def resolve(g,p,q,i,action,j,selection,u=None):
    if i in (10664110,10664120,10663210,90064320):
        zones={'敵軍':(q,q.board),'自軍':(p,p.board),'敵陣アミュレット':(q,q.amulets),'自陣アミュレット':(p,p.amulets)}
        chosen=[(zone,zones[zone][0],zones[zone][1][k]) for zone,k in selection]
        if action=='play' and i==10663210:amulets.place(g,p,i)
        if action=='play' and i==10664120:g.summon(p,i)
        for zone,owner,v in chosen:
            other=q if owner is p else p
            if 'アミュレット' in zone:
                amulets.destroy(g,owner,other,v)
            else:v.destroy()
            if zone=='自陣アミュレット':
                if i==10663210:p.pp=min(p.maxpp,p.pp+2)
                if i==10664110:
                    for enemy in q.board:enemy.damage(3, source=u)
                if i==90064320:q.damage(2, source=u);g.to_hand(p,i)
        g.deaths(p,q)
        return
    if action=='play':
        if CARDS[i]['type']=='フォロワー':u=g.summon(p,i)
        if CARDS[i]['type']=='アミュレット':amulets.place(g,p,i)
    v=None
    indices=[]
    for zone,k in selection:
        if zone=='手札':indices.append(k-int(action=='play' and k>j))
        elif zone=='敵軍':v=q.board[k]
        elif zone=='自軍':v=p.board[k]
    discarded=[]
    if i in (10572310,10574120,10643110,10842120,10844120,10544120,10502110,10972310):
        for k in sorted(indices,reverse=True):discarded.append(g.discard(p,k))
    if i in (10061130,10913110,10942120,10741120) and v:
        n={10061130:1,10913110:1,10942120:3,10741120:2}[i]
        v.atk+=n;v.hp+=n
        if i==10913110:v.rush=True
    elif i in (10741120,10853110) and indices:
        k=indices[0]
        card=modified(p.hand[k],'attack_bonus',2 if i==10741120 else 3)
        p.hand[k]=modified(card,'health_bonus',2) if i==10741120 else card
    elif i==90014330 and v:evolve(v)
    elif i==11064120 and v:g.banish(q,v)
    elif i==10861110 and v:g.silence(v);v.damage(2, source=u)
    elif i==10641310 and v:v.atk+=2;v.hp+=2
    elif i==10653110 and v:v.destroy();evolve(u)
    elif i==10572310:
        ids=list(dict.fromkeys(p.destroyed_followers))
        for c in g.rng.sample(ids,min(2,len(ids))):g.to_hand(p,c)
    elif i==10574120:draw_type(g,p,lambda c:c['type']=='スペル')
    elif i==10643110:hit(g,q.board,6, source=u)
    elif i==10842120:g.draw(p);p.heal(1)
    elif i==10844120:
        for enemy in q.board:enemy.damage(4, source=u)
        q.damage(4, source=u)
    elif i in (10761210,10853310):
        if indices:p.deck.insert(g.rng.randrange(len(p.deck)+1),p.hand.pop(indices[0]))
        for _ in range(1 if i==10761210 else 2):
            if g.winner is not None:break
            if i==10853310 and p.turn>=7-g.active and p.deck:p.deck[-1]=modified(p.deck[-1],'discount',1)
            g.draw(p)
    elif i==10972310:
        draw_type(g,p,bane_nemesis)
        if len(p.deck)==len(set(p.deck)):draws(g,p,2)
    elif i==10843310:
        if v:v.damage(1, source=u)
        else:q.damage(1, source=u)
        p.deck.insert(g.rng.randrange(len(p.deck)+1),int(i))
        if p.maxpp>=7:g.draw(p)
    elif i==10972110 and len(p.deck)==len(set(p.deck)):
        if v:v.damage(4, source=u)
        p.heal(4)
    elif i==10914110:
        for enemy in q.board if p.combo>=3 else ([v] if v else []):enemy.damage(4, source=u)
    elif i==11022120 and v:g.banish(q,v)
    elif i in (10763210,10563210) and v:v.damage(4 if i==10763210 else 5, source=u)
    elif i in (10573310,10534120) and selection:
        zone,k=selection[0]
        owner=p if zone.startswith('自') else q
        token=90061130 if i==10534120 else 90074140
        if 'アミュレット' in zone:
            owner.amulets.pop(k)
            g.transform_unit(owner,None,token)
        else:g.transform_unit(owner,k,token)
    elif i==10931120 and indices:
        k=indices[0];p.hand[k]=HandCard(p.hand[k],getattr(p.hand[k],'boosts',0)+4)
    elif i==10932110 and v:v.bane=True
    elif i==10502110:
        for c in list(p.hand[:3]):g.to_hand(p,c)
    elif i==10544120:
        p.maxpp=min(10,p.maxpp+1)
        if i+2 not in p.crests and len(p.crests)<5:p.crests.append(i+2)
    elif i==10734110 and earth(g,p,1) and v:v.destroy()
    elif i==10032110 and v:evolve(v);v.atk+=3;v.hp+=3
    elif i==10533110 and v:v.storm=True
    elif i==10572110 and indices:g.summon(p,p.hand[indices[0]])
    elif i==10753110 and v:
        v.destroy()
        if q.board:g.rng.choice(q.board).destroy()
    g.deaths(p,q)

def bane_nemesis(c):
    return c['class']=='ネメシス' and c['type']=='フォロワー' and '【必殺】' in c['abilities'].splitlines()
