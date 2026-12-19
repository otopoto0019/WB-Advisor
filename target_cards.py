"""Player-selected targets for hand, board and discard effects."""
from itertools import combinations, product
from catalog import CARDS, TARGET_CARDS as IDS
from mechanics import draws



def options(p,q,j,selectable):
    i=p.hand[j]
    follower=CARDS[i]['type']=='フォロワー'
    spell=CARDS[i]['type']=='スペル'
    if follower and len(p.board)+len(p.amulets)>=5:return []
    hand=[k for k in range(len(p.hand)) if k!=j]
    if i in (10051310,10732310):return [('play',j,mode) for mode in (0,1)]
    if i==10973310 and len(set(p.deck))==len(p.deck):return [('play',j)]
    if (i==10971110 and len(set(p.deck))!=len(p.deck)) or (i==10762110 and len(p.amulets)<3):return [('play',j)]
    if i==90021310:choices=[(k,) for k in [-1,*selectable]]
    elif i==90074320:choices=[(k,) for k,u in enumerate(p.board) if CARDS[u.id]['cost']>=5]
    elif i in (10953310,11061310,90021340,90021330,90034350):choices=[(k,) for k in range(len(p.board))]
    elif i in (10521110,10644110,10642110):choices=[(k,) for k in hand]
    elif i==10862310:
        if p.pp>=5:return [('play',j)]
        choices=[(k,) for k in selectable if q.board[k].hp<=3]
    elif i==10521310:choices=[(k,) for k in hand if CARDS[p.hand[k]]['type']=='スペル']
    elif i in (10711310,10942310):choices=combinations(hand,2 if spell else min(2,len(hand)))
    elif i in (10902110,10751310):
        count=2 if spell else min(2,len(p.board))
        choices=combinations(range(len(p.board)),count)
    elif i==11042110:choices=combinations(selectable,2 if spell else min(2,len(selectable)))
    elif i==10642310:
        # Separate hand and enemy selections; -1 means this zone has no eligible target.
        choices=product(hand,selectable) if spell else (product(hand or [-1],selectable or [-1]) if hand or selectable else [()])
    elif i in (10703110,10021310,10711120,10811130,10621120,10641110):choices=[(k,) for k in hand]
    else:choices=[(k,) for k in selectable if i!=10672120 or q.board[k].hp<=3]
    moves=[('play',j,*targets) for targets in choices]
    return moves or ([] if spell else [('play',j)])

def resolve(g,p,q,i,j,targets,paid=0):
    source=g.summon(p,i) if CARDS[i]['type']=='フォロワー' else None
    if i in (10521110,10644110,10642110):
        spell=False
        if targets:
            k=targets[0]
            discarded=g.discard(p,k-int(k>j))
            spell=CARDS[discarded]['type']=='スペル'
        if i==10521110:p.heal((6 if spell else 3))
        elif i==10644110:
            for _ in range(2):g.to_hand(p,10642310)
    elif i==90021310:
        if targets[0]==-1:q.hp-=1
        else:q.board[targets[0]].damage(1)
    elif i in (90021330,90021340,90034350) and targets:
        v=p.board[targets[0]]
        if i==90021330:v.atk+=1;v.rush=True
        elif i==90021340:v.hp+=1;v.granted_ward=True
        else:v.attack_limit=2;v.double_attack=True;v.spent=v.attacks>=2
    elif i==90074320 and targets:
        from mechanics import modified
        g.to_hand(p,modified(p.board[targets[0]].id,"discount",3))
    elif i==11061310 and targets:
        ally=p.board[targets[0]]
        ally.atk+=2
        ally.hp+=2
        ally.barrier=True
    elif i==10953310 and targets:p.board[targets[0]].revivals+=1
    elif i==10973310:
        victims=[q.board[targets[0]]] if targets else (q.board if len(set(p.deck))==len(p.deck) else [])
        for victim in victims:victim.destroy()
    elif i in (10971110,10762110):
        if targets:q.board[targets[0]].damage(5,source=source)
    elif i==10051310:
        if targets[0]==0:
            k=next((k for k in reversed(range(len(p.deck))) if CARDS[p.deck[k]]['type']=='フォロワー'),None)
            if k is not None:g.draw_at(p,k)
        else:
            from extra_cards import reanimate
            reanimate(g,p,2)
    elif i==10732310:
        import amulets
        if targets[0]==0:amulets.add_stack(g,p,'土',4)
        elif any(amulets.STACK.get(a.id)=='土' and a.count>=2 for a in p.amulets):
            amulets.add_stack(g,p,'土',-2)
            for v in q.board:v.damage(2)
    elif i==10862310:
        if targets:g.banish(q,q.board[targets[0]])
        elif paid>=5:
            for u in list(q.board):
                if u.hp<=3:g.banish(q,u)
    elif i in (10521310,10942310):
        for k in sorted(targets,reverse=True):g.discard(p,k-int(k>j))
        for _ in range(2 if i==10521310 else 1):
            living=[u for u in q.board if u.hp>0]
            if living:g.rng.choice(living).damage(3)
        if i==10942310:q.hp-=3
    elif i in (10711310,10021310,10621120,10711120,10811130):
        for k in sorted(targets,reverse=True):
            card=p.hand.pop(k-int(k>j))
            p.deck.insert(g.rng.randrange(len(p.deck)+1),card)
        if i==10711310:draws(g,p,2)
        elif i==10711120:
            for _ in range(2):g.to_hand(p,90011110)
        elif i==10811130:g.draw(p)
        else:
            for _ in range(2):
                eligible=[idx for idx,c in enumerate(p.deck) if CARDS[c]['class']=='ロイヤル' and CARDS[c]['type']=='フォロワー']
                if eligible:g.draw_at(p,g.rng.choice(eligible))
    elif i in (10902110,10751310):
        for k in targets:
            u=p.board[k]
            u.hp+=3 if i==10902110 else 1
            if i==10902110:u.atk+=3
        if i==10751310:g.draw(p)
    elif i in (10672120,10652310):
        if targets:
            unit=q.board[targets[0]]
            g.banish(q,unit)
            if i==10652310:g.summon(p,unit.id,copy_from=unit)
    elif i==11042110:
        for k in targets:q.board[k].destroy()
        for _ in range(2):g.to_hand(p,90001210)
    elif i in (10642310,10703110,10641110):
        if targets and targets[0]>=0:
            k=targets[0]
            g.discard(p,k-int(k>j))
        if i==10642310 and len(targets)>1 and targets[1]>=0:q.board[targets[1]].destroy()
        elif i==10703110:
            for unit in q.board:unit.damage(2,source=source)
    g.deaths(p,q)

def label(p,i,targets):
    if i==90021310 and targets==(-1,):return "敵リーダー"
    zones={90021330:["自軍"],90021340:["自軍"],90034350:["自軍"],10642110:["手札"],11061310:["自軍"],90074320:['自軍'],10521110:['手札'],10644110:['手札'],10953310:['自軍'],10051310:['モード'],10732310:['モード'],10521310:['手札'],10942310:['手札','手札'],10711310:['手札','手札'],10021310:['手札'],10902110:['自軍','自軍'],
           10751310:['自軍','自軍'],10703110:['手札'],10642310:['手札','敵軍']}
    labels=zones.get(i,['手札'] if i in (10711120,10811130,10621120,10641110) else ['敵軍']*len(targets))
    return '・'.join(f'{zone}{idx+1}' for zone,idx in zip(labels,targets) if idx>=0)
