"""Shadowverse: Worlds Beyond — rotation CUI simulator."""
from itertools import combinations
import argparse
import json
import random
import secrets
from dataclasses import dataclass, field
from pathlib import Path

from catalog import CARDS, EFFECTS, ROOT, deck, implemented
from catalog import CHOICES, ADDITIONAL, CARDS_HANDLED
import remaining_effects
import chosen_effects
import late_events
from catalog import ALTERNATE, FORM_PARENT, ENHANCES
import fusion
import board_effects
import card_modes
import expansion_events
import rotation_more
import target_cards
import extra_cards
import amulets
from mechanics import evolve, draws, cost, boost as boost_hand, event, tick
ENEMY_TARGET = {
    10041110,10041310,10071310,10131320,10524120,10534120,10542110,10551310,
    10552120,10561110,10601120,10623110,10671310,10701310,10712120,10713110,
    10714110,10721110,10721310,10723310,10731120,10733310,10742110,10752110,
    10752120,10762120,10764120,10772120,10802110,10812310,10814110,10831110,
    10831310,10853110,10861130,10873110,10873310,10874110,10901110,10904110,
    10913310,10914120,10922310,10923110,10931120,10952120,10964110,10973110,
    11002110,11004110,11022110,11022310,11063110,11064110,11074110,90024320,
}
KNIGHT = 90021110
def name(i):
    return CARDS[i]["name"]

@dataclass(eq=False)
class Unit:
    id: int
    atk: int
    hp: int
    granted_ward: bool = False
    hidden: bool = False
    storm: bool = False
    attacks: int = 0
    last_words: bool = True
    bane: bool = False
    lost_ward: bool = False
    aura: bool = False
    intimidate: bool = False
    spell_used: bool = False
    attack_limit: int = 1
    fused: bool = False
    turn_bonus: int = 0
    barrier: bool = False
    attack_locked: bool = False
    revivals: int = 0
    rush: bool = False
    drain: bool = False
    fresh: bool = True
    spent: bool = False
    evo: int = 0

    def __setattr__(self,key,value):
        old=self.__dict__.get(key)
        object.__setattr__(self,key,value)
        if key in ('atk','hp') and old is not None and value>old:
            callback=self.__dict__.get('on_buff')
            if callback:callback(self)

    def destroy(self):
        if self.id!=10654110 and not (self.evo==2 and getattr(self,'owner',None) and self.owner.own_turn):
            self.hp=0

    def damage(self,amount,source=None):
        if amount<=0 or (self.evo==2 and getattr(self,"owner",None) and self.owner.own_turn):return 0
        if self.barrier:
            self.barrier=False
            return 0
        if self.id==10711110:amount=min(3,amount)
        self.hp-=amount
        if source is not None:source.hidden=False
        return amount

@dataclass
class Player:
    deck: list
    hand: list = field(default_factory=list)
    board: list = field(default_factory=list)
    max_hp: int = 20
    hp: int = 20
    combo: int = 0
    destroyed_followers: list = field(default_factory=list)
    inquiry_step: int = 0
    artifacts: set = field(default_factory=set)
    bonus_shadows: int = 0
    played_costs: set = field(default_factory=set)
    drakes: int = 0
    dead_amulets: list = field(default_factory=list)
    faith_cards: set = field(default_factory=set)
    faith: int = 0
    evo_faith: int = 0
    enhance_faith: int = 0
    gold_mode: int = 0
    rally: int = 0
    experiment_storm: bool = False
    experiments: int = 0
    spent_shadows: int = 0
    amulets: list = field(default_factory=list)
    counts: dict = field(default_factory=dict)
    maxpp: int = 0
    crests: list = field(default_factory=list)
    grave: list = field(default_factory=list)
    turn: int = 0
    pp: int = 0
    ep: int = 2
    sep: int = 2
    extra: bool = False
    evolved: bool = False

    acted: bool = False
    evidence_acted: bool = False
    crest_pp: bool = False
    face: bool = False
    last_face: bool = False
    own_turn: bool = False
    heal_penalty_used: bool = False

    def damage(self,amount,source=None):
        if amount>0:
            self.hp-=amount
            if source is not None:source.hidden=False

    def heal(self,amount):
        restored=min(amount,self.max_hp-self.hp)
        if restored<=0:return
        self.hp+=restored
        if self.own_turn:
            for ally in list(self.board):
                if ally.id==10563110:self.game.summon(self,10061120)
                if ally.id==10963110:
                    q=self.game.players[1-self.game.active]
                    if q.board:self.game.rng.choice(q.board).destroy()
                    self.game.deaths(self,q)
                if ally.id==10961110:evolve(ally)
            if 10744112 in self.crests and not self.heal_penalty_used:
                self.heal_penalty_used=True
                self.hp-=1

class Game:
    def __init__(self, seed=None, p1=None, p2=None):
        # シード省略時は対戦ごとに新しい乱数シードを生成する。
        self.seed = secrets.randbits(64) if seed is None else seed
        self.rng = random.Random(self.seed)
        self.players = [Player(list(p1 or deck(ROOT/"p1.json",False))), Player(list(p2 or deck(ROOT/"p2.json",False)), extra=True)]
        self.active = 0
        self.winner = None
        self.last_public_play = None
        for p in self.players:
            p.game=self
            p.faith_cards=set(p.deck)&remaining_effects.FAITH
            self.rng.shuffle(p.deck)
            p.hand = [p.deck.pop() for _ in range(4)]

    def replace(self, p, indexes):
        old = [p.hand[i] for i in indexes]
        for i in indexes:
            p.hand[i] = p.deck.pop()
        p.deck.extend(old)
        self.rng.shuffle(p.deck)

    def draw(self, p, neutral=False):
        if neutral:
            idx = next((j for j in range(len(p.deck)-1,-1,-1) if CARDS[p.deck[j]]["class"]=="ニュートラル"), None)
            if idx is None:
                return
        elif not p.deck:
            self.winner = 1 if p is self.players[0] else 0
            return
        else:
            idx = -1
        return self.draw_at(p,idx)

    def draw_at(self,p,idx):
        card = p.deck.pop(idx)
        if card==10522110:
            delta=cost(card)-3
            card=late_events.modified(card,'discount',delta)
            card.temporary=getattr(card,'temporary',0)+delta
        self.to_hand(p,card)
        if p.own_turn and 10564122 in p.crests and cost(card) in range(1,7):
            self.summon(p if cost(card)%2 else self.players[1-self.active],self.rng.choice([10061120,90061110]))
        if p.own_turn:
            for ally in p.board:
                if ally.id==10562120:
                    q=self.players[1-self.active]
                    expansion_events.all_hit(q.board,1,source=ally)
                    self.deaths(p,q)
                if ally.id==10561120:ally.rush=True

        return card

    def discard(self,p,k):
        c=p.hand.pop(k)
        p.grave.append(int(c))
        if c==10641310 and cost(c)==4 or c==10643310 and cost(c) in (5,7):
            self.to_hand(p,late_events.modified(int(c),'discount',CARDS[c]['cost']-cost(c)+2))
        if c==10644120:self.summon(p,int(c))
        if c==90044330:p.heal(1);self.players[1-self.active].hp-=1
        return c

    def banish(self,p,v):
        if not any(x is v for x in p.board):return
        p.board[:]=[x for x in p.board if x is not v]
        remaining_effects.banished(self,p,abs(v.id),v)

    def silence(self,v):
        key=-abs(v.id)
        CARDS[key]=dict(CARDS[abs(key)],abilities="")
        v.id=key
        for attr in ('hidden','rush','drain','bane','aura','intimidate','barrier','storm',
                     'granted_ward','attack_locked','vanish_at_end','last_words'):setattr(v,attr,False)
        v.revivals=0;v.attack_limit=1;v.spent=v.attacks>=1
        v.on_buff=None

    def bind_unit(self,p,unit):
        unit.owner=p
        unit.on_evolution=lambda evolved:self.evolution_triggers(p,evolved)
        def on_buff(v):
            if not p.own_turn or getattr(v,'buff_turn',None)==p.turn:return
            v.buff_turn=p.turn
            if v.id==10812110:self.summon(p,90011110)
            if v.id==10814120:self.to_hand(p,90014110)
        if unit.id in (10812110,10814120):unit.on_buff=on_buff

    @staticmethod
    def make_unit(c):
        unit=Unit(int(c),*CARDS[c]['stats'])
        unit.fused=bool(getattr(c,'materials',()))
        unit.hp+=getattr(c,'health_bonus',0)
        unit.atk+=getattr(c,'attack_bonus',0)
        for attr in ('rush','bane','storm','granted_ward'):
            if getattr(c,attr,False):setattr(unit,attr,True)
        unit.hidden='【潜伏】' in CARDS[c]['abilities'].splitlines()
        unit.barrier='【バリア】' in CARDS[c]['abilities'].splitlines()
        return unit

    def transform_unit(self,p,k,c):
        unit=self.make_unit(c)
        self.bind_unit(p,unit)
        if k is None:p.board.append(unit)
        else:p.board[k]=unit
        return unit

    def to_hand(self,p,card):
        if card<0:card=abs(card)
        (p.hand if len(p.hand)<9 else p.grave).append(card)

    def start(self):
        p=self.players[self.active]
        p.last_face,p.face=p.face,False
        p.acted=p.evidence_acted=p.crest_pp=False
        p.crest_evolved=p.orca_given=False
        p.experiment_storm=False
        p.own_turn=True
        p.heal_penalty_used=False
        self.players[1-self.active].own_turn=False
        p.turn+=1
        if 10744112 in p.crests:
            p.hp-=2
            if p.hp<=0:
                self.winner=1-self.active
                return
        p.maxpp=min(10,p.maxpp+1)
        p.pp=p.maxpp
        if self.active==1 and p.turn==6:
            p.extra=True
        p.evolved=False
        p.combo=0
        for u in p.board:
            u.spent=u.fresh=False
            u.attacks=0
            u.spell_used=False
        if 11012312 in p.crests:self.summon(p,11012110)
        if 11064112 in p.crests:self.summon(p,90061140)
        if 11063312 in p.crests:p.heal(1);self.to_hand(p,90001210)
        if 10574112 in p.crests:remaining_effects.sloth(self,p,p.sloth_used,True)
        for unit in list(p.board):
            if unit.id==10574110:
                if not hasattr(unit,'sloth_used'):unit.sloth_used=set()
                remaining_effects.sloth(self,p,unit.sloth_used,False)
        self.deaths(p,self.players[1-self.active])
        tick(self,p)
        for a in list(p.amulets):
            if self.winner is not None:return
            a.used=False
            if a not in p.amulets or a.id in amulets.STACK or a.id in amulets.PERMANENT:continue
            amulets.decrease(self,p,self.players[1-self.active],a,1)
        if self.winner is not None:return
        self.draw(p)
        self.deaths(p,self.players[1-self.active])

    def moves(self):
        if self.winner is not None:
            return []
        p,q=self.players[self.active],self.players[1-self.active]
        out=[("end",),*fusion.moves(p)]
        for j,a in enumerate(p.amulets):
            charge=amulets.RULES[a.id][1]
            if a.used or charge is None or p.pp<charge:continue
            if a.id in (10001210,10763210):
                targets=[k for k,v in enumerate(q.board) if not v.hidden and not v.aura and "【オーラ】" not in CARDS[v.id]["abilities"].splitlines()]
            elif a.id==10002210:targets=range(len(p.board))
            elif a.id in (10602210,10761210,10703210):targets=range(len(p.hand))
            else:targets=None
            if targets is None:out.append(("act",j))
            else:out.extend([("act",j,k) for k in targets] or [("act",j)])
        if p.extra:
            out.append(("extra",))
        selectable=[j for j,v in enumerate(q.board) if not v.hidden and not v.aura and "【オーラ】" not in CARDS[v.id]["abilities"].splitlines()]
        for j,i in enumerate(p.hand):
            if i in ALTERNATE and p.pp < cost(i):
                form=ALTERNATE[i]
                if p.pp>=CARDS[form]['cost'] and (form not in amulets.CRYSTALS or len(p.board+p.amulets)<5):
                    out.append(('alternative',j))
                continue
            if i in fusion.CORES or cost(i)>p.pp:
                continue
            if 10554112 in p.crests and CARDS[i]["type"]=="フォロワー":
                if len(p.board+p.amulets)<5:out.append(("play",j))
                continue
            if i in chosen_effects.PLAY:
                out.extend(chosen_effects.options(p,q,i,"play",j,selectable))
                continue
            if i in card_modes.IDS:
                if CARDS[i]["type"]=="スペル" or len(p.board+p.amulets)<5:
                    out.extend(("play",j,*modes) for modes in card_modes.selections(i,p))
                continue
            if i in target_cards.IDS:
                out.extend(target_cards.options(p,q,j,selectable))
                continue
            if i in (10653310,90021350):
                out.extend(("play",j,k) for k in (0,1))
                continue
            if i==10531310:
                out.extend(("play",j,k) for k in range(len(p.hand)) if k!=j)
                continue
            if i in (10052310,10632310,10012310):
                targets=[k for k,u in enumerate(p.board) if i!=10632310 or abs(u.id)==10631110]
                if i==10012310:targets.extend(len(p.board)+k for k in range(len(p.amulets)))
                out.extend([("play",j,k) for k in targets] or ([("play",j)] if CARDS[i]["type"]!="スペル" else []))
                continue
            if i in ENEMY_TARGET or (i==10012110 and p.combo>=2):
                if CARDS[i]['type']!='スペル' and len(p.board+p.amulets)>=5:continue
                targets=list(selectable)
                if i==10701310:targets.extend(len(q.board)+k for k,a in enumerate(q.amulets) if amulets.enemy_selectable(a))
                out.extend([("play",j,k) for k in targets] or ([("play",j)] if CARDS[i]["type"]!="スペル" else []))
            elif CARDS[i]["type"]=="スペル" or len(p.board)+len(p.amulets)<5:
                out.append(("play",j))
        visible=[j for j,v in enumerate(q.board) if not v.hidden and not v.intimidate and "【威圧】" not in CARDS[v.id]["abilities"].splitlines()]
        guards=[j for j,u in enumerate(q.board) if j in visible and (u.granted_ward or not u.lost_ward and "【守護】" in CARDS[u.id]["abilities"].splitlines())]
        for j,u in enumerate(p.board):
            if not p.evolved and not u.evo:
                if p.ep and p.turn>=5-self.active:
                    out.extend(self.evolution_moves("evo",j,u,p,selectable))
                if p.sep and p.turn>=7-self.active:
                    out.extend(self.evolution_moves("super",j,u,p,selectable))
            if u.spent or u.attack_locked or u.id in (10523110,11064120):
                continue
            storm=u.storm or "【疾走】" in CARDS[u.id]["abilities"].splitlines()
            blockers=[] if u.id in (10851110,10944110) else guards
            if not u.fresh or storm or u.evo or u.rush or "【突進】" in CARDS[u.id]["abilities"].splitlines():
                out.extend(("attack",j,k) for k in (blockers or visible))
            if not blockers and (storm or not u.fresh):
                out.append(("attack",j,-1))
        return out

    def evolution_moves(self,action,j,unit,player,enemies):
        if chosen_effects.domain(unit.id,action):
            return chosen_effects.options(player,self.players[1-self.active],unit.id,action,j,enemies)
        if unit.id in card_modes.EVO:return [(action,j,*modes) for modes in card_modes.selections(unit.id,player)]
        if action=="super" and unit.id==10933110 and unit.fused:
            return [(action,j,k) for k,v in enumerate(player.board) if abs(v.id)==10931110] or [(action,j)]
        if unit.id==10874120:
            return [(action,j,k) for k,v in enumerate(player.board) if k!=j and not v.evo] or [(action,j)]
        targets=enemies
        if unit.id in (10042110,10062110):
            if action=="super":return [(action,j)]
            if unit.id==10062110:
                board=self.players[1-self.active].board
                targets=[k for k in enemies if board[k].hp<=3]
            count=1
        elif unit.id in (10712120,10552120,11002110,10731120,10752110,10831110,10923110,10722120,10821120,11043110,10652120,10722110,10561110,10861130,10663110,10622110,10751120):count=1
        elif unit.id==10541110:
            count=2 if action=="super" else 1
        elif action=="super" and unit.id in (10764120,10012120,10614110,10724120,10862110):
            count=1
        elif action=="super" and unit.id==10871120:
            count=1
            targets=[k for k in range(len(player.board)) if k!=j]
        else:
            return [(action,j)]
        return [(action,j,*selection) for selection in combinations(targets,min(count,len(targets)))]

    def evolution_triggers(self,p,u):
        if u.id==10461120:u.attack_locked=True
        from mechanics import modified
        q=self.players[1] if p is self.players[0] else self.players[0]
        for k,c in enumerate(p.hand):
            if c==10612310:p.hand[k]=modified(c,'discount',1)
            if u.evo==2 and c==10862120:p.hand[k]=modified(c,'discount',3)
            if u.evo==2 and c==10721110:p.hand[k]=modified(c,'discount',cost(c)-1)
        if u.id==10554110 and u.evo==2 and u.id+2 not in p.crests and len(p.crests)<5:
            p.crests.append(u.id+2)
        for ally in list(p.board):
            if ally.id==10613110:p.heal(1)
        if 10614120 in p.faith_cards:p.faith+=1
        if p.evo_faith:q.hp-=p.evo_faith
        if u.id==10554110:
            live=[v for v in p.board+q.board if v is not u]
            for v in self.rng.sample(live,min(6,len(live))):v.destroy()
        if u.id==10653110:
            ally=self.summon(p,90051120)
            if ally:evolve(ally)
        if u.id==10724110:
            for _ in range(2):self.summon(p,90021120)
        if u.id==10863110:
            for _ in range(2):expansion_events.hit(self,q.board,1, source=u)
        if u.id==10874110:
            guards=[v for v in q.board if v.granted_ward or not v.lost_ward and '【守護】' in CARDS[v.id]['abilities'].splitlines()]
            for v in self.rng.sample(guards,min(2,len(guards))):v.destroy()
        if u.id==10654120:self.to_hand(p,90054330)
        if u.id==10642120:
            for enemy in q.board:enemy.damage(3, source=u)
            q.damage(3, source=u)
            self.deaths(p,q)

    def summon(self,p,i,copy_from=None):
        if i<0 and copy_from is None:i=abs(i)
        if len(p.board)+len(p.amulets)<5:
            unit=self.make_unit(i)
            was_played=getattr(self,"play_source",None) is i
            if copy_from is not None:
                # Field copies inherit damage, evolution and effects. Attack
                # history and event callbacks belong to the new instance.
                for key,value in vars(copy_from).items():
                    if key not in ('owner','on_buff','on_evolution','fresh','spent','attacks'):
                        setattr(unit,key,value.copy() if isinstance(value,set) else value)
            if was_played:
                self.play_source=None
                if 11004112 in p.crests:
                    unit.revivals+=1
                    unit.attack_locked=True
            if i==10931110 and p.own_turn and 10934112 in p.crests and not p.experiment_storm:
                unit.storm=p.experiment_storm=True
            if "アーティファクト" in CARDS[i]["traits"]:p.artifacts.add(int(i))
            if not was_played:p.rally+=1
            p.board.append(unit)
            self.bind_unit(p,unit)
            for a in p.amulets:
                if a.id==10022210:
                    unit.atk+=1
                    unit.hp+=1
            if 10841132 in p.crests and "海洋" in CARDS[i]["traits"]:
                unit.atk+=1
                unit.hp+=1

            if i==10631110:
                if 10634120 in p.faith_cards:p.faith+=1
                for k,c in enumerate(p.hand):
                    if c==10634120:p.hand[k]=late_events.modified(c,'discount',1)
            if i==10844110:p.drakes+=1
            for ally in list(p.board):
                if ally.id==10753110 and "死者" in CARDS[i]["traits"]:unit.storm=True
                if ally.id==10724110 and ally is not unit and p.own_turn:unit.rush=True
                if ally.id==10533110 and "ゴーレム" in CARDS[i]["traits"] and expansion_events.earth(self,p,1):evolve(unit)
            if p.own_turn and 10724112 in p.crests:self.players[1-self.active].hp-=1
            if CARDS[i]['cost']>=5:
                for k,c in enumerate(p.hand):
                    if c==10673310:
                        card=late_events.modified(c,'discount',1);card.temporary=getattr(c,'temporary',0)+1;p.hand[k]=card
            extra_cards.on_entry(self,p,unit)
            if was_played and 10974112 in p.crests and not p.crest_evolved:
                p.crest_evolved=True;evolve(unit)
            other=self.players[1] if p is self.players[0] else self.players[0]
            for trap in list(other.amulets):
                if trap.id==10911210:
                    unit.destroy()
                    amulets.decrease(self,other,p,trap,max(trap.count,1))
            return unit

    def deaths(self,p,q):
        fallen=[]
        for owner,other in ((p,q),(q,p)):
            for unit in owner.board[:]:
                if unit.hp<=0:
                    owner.board=[x for x in owner.board if x is not unit]
                    if unit.id==90051130:
                        remaining_effects.banished(self,owner,unit.id,unit)
                        continue
                    owner.destroyed_followers.append(abs(unit.id))
                    owner.grave.append(abs(unit.id))
                    fallen.append((unit,owner,other))
        for unit,owner,other in fallen:
            if self.winner is not None or min(p.hp,q.hp)<=0:break
            if abs(unit.id)==90051110:
                for leader in (p,q):
                    for watcher in list(leader.board):
                        if watcher.id==10553110:leader.heal(1)
            event(self,"death",owner,other,unit.id,unit)
            for _ in range(unit.revivals):self.summon(owner,unit.id)
            if unit.id in (10001120,10021120):self.draw(owner)
            if unit.id==10601110:other.hp-=1
            if unit.id==10651110:
                self.draw(owner)
                owner.hp-=1
            if unit.id==11051120:owner.hp-=2
            if unit.id==10841120:
                for _ in range(3):
                    if self.winner is None:self.draw(owner)
            if unit.id==10022110:self.summon(owner,KNIGHT)

        if fallen and self.winner is None and min(p.hp,q.hp)>0 and any(v.hp<=0 for player in (p,q) for v in player.board):
            self.deaths(p,q)

    def step(self,m):
        if m not in self.moves():
            raise ValueError("非合法手")
        return self._apply_legal(m)

    def _apply_legal(self,m):
        # Internal only: m came from the current immutable action tuple.
        p,q=self.players[self.active],self.players[1-self.active]
        op=m[0]
        if op=="fuse":fusion.apply(self,p,q,m[1],m[2:])
        elif op=="act":
            a=p.amulets[m[1]]
            charge=amulets.RULES[a.id][1]
            p.pp-=charge
            a.used=True
            if a.id==10703210:
                if len(m)>2:self.discard(p,m[2])
                a.count+=1
            elif a.id in amulets.PERMANENT:amulets.permanent_act(self,p,q,a,m[2:])
            elif a.id in amulets.STACK:
                if amulets.STACK[a.id]=="土":a.count+=1
                else:
                    self.draw(p)
                    amulets.add_stack(self,p,"証拠",-1)
            else:amulets.decrease(self,p,q,a,charge)
            expansion_events.after_act(self,p,q,a)
            rotation_more.after_act(self,p,q)
            for unit in p.board:
                if unit.id==11031110:unit.atk+=1;unit.hp+=1
                if unit.id==10062120:unit.storm=True
        elif op=="end":
            for a in p.amulets:
                if a.id==10072210:self.to_hand(p,90071110)
            for u in list(p.board):event(self,"end",p,q,u.id,u)
            if p.hp<=12:
                from mechanics import modified
                for k,c in enumerate(p.hand):
                    if c==10954120:p.hand[k]=modified(c,"discount",1)
            if 11024122 in p.crests:
                from mechanics import modified
                c=(90021310,90021320)[p.gold_mode%2]
                self.to_hand(p,modified(c,"discount",CARDS[c]["cost"]))
                p.gold_mode+=1
            if 10524122 in p.crests:self.to_hand(p,90021350)
            late_events.end(self,p,q)
            rotation_more.end_effects(self,p,q)
            if 10744122 in p.crests:self.summon(p,90041120)
            for u in q.board:
                if u.id in (90071110,90071120):u.destroy()
            self.deaths(p,q)
            if self.winner is not None:return
            for ally in p.board:
                ally.attack_locked=False
                ally.atk-=getattr(ally,"orca_bonus",0);ally.orca_bonus=0
                ally.attack_limit=3 if ally.id==10654110 and ally.evo==2 else (2 if getattr(ally,"double_attack",False) else 1)
            for enemy in q.board:
                if enemy.id==10962110:enemy.hidden=False
            if min(p.hp,q.hp)>0:
                self.active=1-self.active
                self.start()
        elif op=="extra":
            p.extra=False
            p.pp+=1
        elif op in ("play","alternative"):
            i=p.hand.pop(m[1])
            if op=="alternative":i=ALTERNATE[i]
            self.play_source=i
            p.played_costs.add(CARDS[i]['cost'])
            matching_one=any(CARDS[v.id]["cost"]==1 for v in p.board+q.board+p.amulets+q.amulets)
            matching_cost=any(CARDS[v.id]['cost']==CARDS[i]['cost'] for v in p.board+q.board+p.amulets+q.amulets)
            for k,c in enumerate(p.hand):
                if c==10914120:
                    card=late_events.modified(c,'discount',1);card.temporary=getattr(c,'temporary',0)+1;p.hand[k]=card
            p.combo+=1
            suppressed=10554112 in p.crests and CARDS[i]["type"]=="フォロワー"
            enhanced_cost=max((value for value in ENHANCES[i] if value<=p.pp), default=0)
            was_enhanced=bool(enhanced_cost and not suppressed)
            paid=enhanced_cost if was_enhanced else cost(i)
            trigger_march=10622312 in p.crests and was_enhanced
            form = "normal"
            if op == "alternative":
                form = "crystallize" if i in amulets.CRYSTALS else "accelerate"
            elif was_enhanced:
                form = "enhance"
            self.last_public_play = (int(FORM_PARENT[i] if op == "alternative" else i),
                                     int(i), form, paid)
            p.pp-=paid
            if CARDS[i]["type"]=="スペル":
                if i!=10651310:p.grave.append(int(i))
                boost_hand(p)
                for unit in p.board:
                    if unit.id==10572120:evolve(unit)
            if suppressed:
                ally=self.summon(p,i)
                if ally:evolve(ally)
            elif i in chosen_effects.PLAY:
                chosen_effects.resolve(self,p,q,i,"play",m[1],m[2:])
            elif i in card_modes.IDS:
                u=self.summon(p,i) if CARDS[i]["type"]=="フォロワー" else None
                card_modes.apply(self,p,q,i,u,m[2:])
            elif i in target_cards.IDS:
                target_cards.resolve(self,p,q,i,m[1],m[2:],paid)
            elif i in CHOICES:
                k=m[2] if len(m)>2 else None
                if i==10653310:
                    if k==0:p.ep=min(2,p.ep+1)
                    else:
                        for unit in q.board:unit.damage(2)
                elif i==90021350:
                    if k==0:self.draw(p)
                    elif q.board:self.rng.choice(q.board).damage(2)
                elif i==10523310:
                    for _ in range(4 if paid==5 else 2):self.to_hand(p,90021350)
                elif i==10531310:
                    if k is not None:self.discard(p,k-int(k>m[1]))
                    draws(self,p,2)
                elif i in (10052310,10632310):
                    if k is not None:p.board[k].destroy()
                    draws(self,p,2)
                elif i==10012310:
                    if k is not None:
                        returned=p.board.pop(k) if k<len(p.board) else p.amulets.pop(k-len(p.board))
                        if returned.id!=90051130:self.to_hand(p,abs(returned.id))
                        else:remaining_effects.banished(self,p,returned.id,returned)
                    if q.board:self.rng.choice(q.board).damage(2)
                elif i==10671310:
                    if k is not None:q.board[k].damage(4)
                    if any(CARDS[u.id]["cost"]>=5 for u in p.board):self.draw(p)
                self.deaths(p,q)
            elif i in FORM_PARENT and i not in amulets.CRYSTALS:
                if i in (10671112,10672112,10673112):
                    for _ in range(2 if i==10672112 else 1):self.summon(p,FORM_PARENT[i])
                elif i==10844122:p.maxpp=min(10,p.maxpp+1)
                elif i==10901112:expansion_events.hit(self,q.board,2)
                self.deaths(p,q)
            elif i in amulets.RULES:
                amulets.place(self,p,i)
                self.new_amulet=p.amulets[-1] if p.amulets else None
                if i==10031210:self.draw(p)
                if i==10072210:self.to_hand(p,90071110)
                if i==10011210:self.to_hand(p,90011110)
                if i==10002210:
                    idx=next((k for k in reversed(range(len(p.deck))) if CARDS[p.deck[k]]['type']=='フォロワー'),None)
                    if idx is not None:self.draw_at(p,idx)
                if i==10963210:
                    for v in p.board+q.board:v.destroy()
                    self.deaths(p,q)
                if i==10762210 and paid==4:
                    for v in q.board:v.damage(1)
                    self.deaths(p,q)
            elif i in ADDITIONAL or i in CARDS_HANDLED:
                selected_enemy=q.board[m[2]] if len(m)==3 else None
                u=self.summon(p,i) if CARDS[i]["type"]=="フォロワー" else None
                event(self,"play",p,q,i,u,selected_enemy,paid)
                self.deaths(p,q)
            elif i==10541310:
                idx=next((j for j in reversed(range(len(p.deck))) if CARDS[p.deck[j]]["type"]=="フォロワー"),None)
                if idx is not None:
                    drawn=self.draw_at(p,idx)
                    if q.board:
                        self.rng.choice(q.board).damage(cost(drawn))
                        self.deaths(p,q)
            elif i==10542310:
                targets=p.board+q.board
                for u in targets:
                    if not (u.evo==2 and any(u is own for own in p.board)):u.damage(len(targets))
                self.deaths(p,q)
            elif i==10543310:
                for _ in range(2):
                    live=[u for u in q.board if u.hp>0]
                    if live:self.rng.choice(live).damage(2)
                if p.maxpp>=7:q.hp-=2
                self.deaths(p,q)
            elif i==10661310:
                for _ in range(2):
                    idx=next((k for k in reversed(range(len(p.deck))) if CARDS[p.deck[k]]["type"]=="アミュレット"),None)
                    if idx is not None:self.draw_at(p,idx)
            elif i==10742310:
                p.heal(3)
                if p.maxpp>=7:self.draw(p)
            elif i in (10743310,10842310):
                targets=list(q.board) if i==10743310 else self.rng.sample(q.board,min(1,len(q.board)))
                for unit in targets:unit.damage(5 if i==10743310 else 4)
                q.hp-=3 if i==10743310 else 4
                self.deaths(p,q)
            elif i==10812310:
                if len(m)>2:q.board[m[2]].destroy()
                p.heal(2)
                self.deaths(p,q)
            elif i==10872310:
                for _ in range(2):
                    if self.winner is None:self.draw(p)
                if p.turn>=7-self.active:p.heal(2)
            elif i==10931310:
                for _ in range(3):self.to_hand(p,10031320)
            elif i==10042310:
                p.maxpp=min(10,p.maxpp+1)
                if p.maxpp==10:self.draw(p)
            elif i==10031310:self.draw(p)
            elif i==10102310: # optional Advisor replay definition
                self.draw(p)
                if self.winner is None:self.draw(p)
            elif i in (10031320,11031310):
                for _ in range(3 if i==11031310 else 1):
                    token=self.summon(p,90031110)
                    if token:token.storm=was_enhanced
            elif i==10041310:
                if len(m)>2:q.board[m[2]].damage(4 if p.maxpp>=7 else 2)
                self.deaths(p,q)
            elif i==10701310:
                if len(m)>2:(self.banish(q,q.board[m[2]]) if m[2]<len(q.board) else amulets.vanish(q,q.amulets[m[2]-len(q.board)]))  # 消滅ではラストワードは働かない
            else:
                boost=3 if i==10001110 and was_enhanced else int(i==10501110 and matching_one)
                u=self.summon(p,i)
                u.atk+=boost
                u.hp+=boost
                if i in (10841130,10011110):
                    tokens=[90041130] if i==10841130 else [90011110]*2
                    for token in tokens:
                        self.to_hand(p,token)
                if i==10742110 and len(m)==3:
                    q.board[m[2]].destroy()
                    self.deaths(p,q)
                if i==10741110 and was_enhanced:
                    for _ in range(2):self.summon(p,i)
                if i==10961120:
                    for _ in range(2):self.summon(p,i)
                if i==10041130:q.damage(6, source=u)
                if i==10051120:p.damage(1, source=u)
                if i==10061110:p.heal(5)
                if i==10041110 and len(m)==3:
                    q.board[m[2]].damage(1, source=u)
                    self.deaths(p,q)
            if CARDS[i]["type"]=="スペル":
                if 10833112 in p.crests and 'マナリア' in CARDS[i]['traits']:q.hp-=1
                for a in list(p.amulets):
                    if a.id==90021210:amulets.decrease(self,p,q,a,1)
                for ally in list(p.board):
                    if not ally.spell_used and ally.id in (10822110,11021120):
                        ally.spell_used=True
                        if ally.id==10822110:expansion_events.hit(self,q.board,2, source=ally)
                        else:expansion_events.all_hit(q.board,2, source=ally);q.damage(2, source=ally)
                        self.deaths(p,q)
                    if ally.id==10574120 and ally.evo:self.summon(p,90074140)
                    if ally.id==10571120:
                        for enemy in q.board:enemy.damage(3, source=ally)
                        self.deaths(p,q)
            if matching_cost:
                for a in list(p.amulets):
                    if a.id==10503210 and a is not getattr(self,"new_amulet",None):amulets.decrease(self,p,q,a,1)
            self.new_amulet=None
            self.play_source=None
            if CARDS[i]["type"]=="フォロワー":p.rally+=1
            if was_enhanced:
                if 10624120 in p.faith_cards:p.faith+=1
                for ally in p.board:ally.atk+=p.enhance_faith;ally.hp+=p.enhance_faith
            if trigger_march and self.winner is None:self.summon(p,10621110)
        elif op in ("evo","super"):
            u=p.board[m[1]]
            super_evo=op=="super"
            u.evo=2 if super_evo else 1
            p.evolved=True
            p.sep-=int(super_evo)
            p.ep-=int(not super_evo)
            boost=(3 if super_evo else 2)+(5 if u.id==10801110 else 0)
            u.atk+=boost
            u.hp+=boost
            self.evolution_triggers(p,u)
            event(self,"evo",p,q,u.id,u)
            if super_evo:event(self,"super",p,q,u.id,u)
            if len(m)==2:self.deaths(p,q)
            if super_evo and u.id==10042110:
                for enemy in q.board:enemy.damage(4, source=u)
                self.deaths(p,q)
            if super_evo and u.id==10062110:
                for enemy in list(q.board):
                    if enemy.hp<=3:self.banish(q,enemy)
            if chosen_effects.domain(u.id,op):chosen_effects.resolve(self,p,q,u.id,op,m[1],m[2:],u)
            elif u.id in card_modes.EVO:card_modes.apply(self,p,q,u.id,u,m[2:],True)
            elif u.id in (10712120,10552120,11002110,10731120,10752110,10831110,10923110) or (u.id==10764120 and super_evo):
                board_effects.targeted(self,p,q,u,q.board[m[2]] if len(m)>2 else None)
                self.deaths(p,q)
            elif len(m)>2:
                if u.id==10874120:evolve(p.board[m[2]])
                elif u.id==10821120:q.board[m[2]].attack_locked=True
                elif u.id==10933110:p.board[m[2]].drain=True
                elif u.id==10062110:self.banish(q,q.board[m[2]])
                elif u.id==10871120:p.board[m[2]].hidden=True
                elif u.id==10012120:
                    returned=q.board.pop(m[2])
                    if returned.id!=90051130:self.to_hand(q,abs(returned.id))
                    else:remaining_effects.banished(self,q,returned.id,returned)
                else:
                    for k in m[2:]:
                        target=q.board[k]
                        damage={10722120:3,11043110:4,10561110:2,10622110:3,10751120:3,10541110:5,10652120:4,10722110:3,10042110:4}.get(u.id)
                        if damage is None:target.destroy()
                        else:target.damage(damage, source=u)
                    self.deaths(p,q)
            if u.id==10841130 and 10841132 not in p.crests and len(p.crests)<5:p.crests.append(10841132)
            if u.id==10001120:
                self.draw(p)
            if u.id==10701110:
                self.draw(p,neutral=True)
            if u.id==10002110:
                p.heal((4 if super_evo else 2))
        elif op=="attack":
            u=p.board[m[1]]
            u.attacks+=1
            u.spent=u.attacks >= max(u.attack_limit,{10924120:3,10614110:2,11061120:2}.get(u.id,1))
            u.hidden=False
            if m[2]<0:p.face=True
            defender=q.board[m[2]] if m[2]>=0 else None
            if u.id==10843110:
                u.barrier=True
                if defender:u.attack_limit=max(2,u.attack_limit);u.spent=u.attacks>=u.attack_limit
            if u.id==10823110 and defender:
                for _ in range(3 if u.evo else 1):
                    if defender.hp>0:defender.damage(3, source=u)
            if defender and 10864112 in p.crests and u.evo==2:
                u.attack_limit=max(u.attack_limit,2);u.spent=u.attacks>=u.attack_limit
            if defender and u.id==10654110:defender.destroy()
            if defender and defender.id==10654110:u.destroy()
            if defender and u.id==10704110:u.barrier=True;defender.attack_locked=True;defender.vanish_at_end=True
            if defender and u.id==10854120:defender.damage(4, source=u)
            if defender and defender.id==10854120 and u.evo!=2:u.damage(4, source=defender)
            if 10544122 in p.crests and "海洋" in CARDS[u.id]["traits"]:
                u.atk+=1;u.orca_bonus=getattr(u,"orca_bonus",0)+1
                if not p.orca_given:self.to_hand(p,90041130);p.orca_given=True
            event(self,"attack",p,q,u.id,u)
            self.deaths(p,q)
            if not any(v is u for v in p.board) and min(p.hp,q.hp)>0:return
            if defender is not None and not any(v is defender for v in q.board):
                if min(p.hp,q.hp)>0:return
            if min(p.hp,q.hp)<=0:
                self.winner=(1-self.active if p.hp<=0 else self.active)
                return
            drain=u.drain or "【ドレイン】" in CARDS[u.id]["abilities"].splitlines()
            if m[2]<0:
                q.hp-=u.atk
                if drain:p.heal(u.atk)
            else:
                v=defender
                dealt=v.damage(u.atk)
                if u.evo!=2:u.damage(v.atk)
                if drain:p.heal(dealt)
                if (u.bane or "【必殺】" in CARDS[u.id]["abilities"].splitlines()):v.destroy()
                if (v.bane or "【必殺】" in CARDS[v.id]["abilities"].splitlines()):u.destroy()
                if u.evo==2 and v.hp<=0:q.hp-=1
                self.deaths(p,q)
        self.deaths(p,q)
        active,other=self.players[self.active],self.players[1-self.active]
        if self.winner is None and min(active.hp,other.hp)<=0:
            self.winner=1-self.active if active.hp<=0 else self.active

    def label(self,m):
        p,q=self.players[self.active],self.players[1-self.active]
        if len(m)>2 and ((m[0]=="play" and p.hand[m[1]] in card_modes.IDS) or (m[0] in ("evo","super") and p.board[m[1]].id in card_modes.EVO)):
            card=p.hand[m[1]] if m[0]=="play" else p.board[m[1]].id
            return f"{m[0]} {m[1]+1} {name(card)} → モード "+ "・".join(str(k+1) for k in m[2:])
        if len(m)>2 and isinstance(m[2],tuple):
            return f"{m[0]} {m[1]+1} → "+ "・".join(f"{zone}{k+1}" for zone,k in m[2:])
        if m[0]=="alternative":
            form=CARDS[ALTERNATE[p.hand[m[1]]]]
            return f"手札{m[1]+1} {form['name']} [{form['cost']}PP] {form['abilities']}"
        if m[0]=="fuse":return f"融合 手札{m[1]+1} {name(p.hand[m[1]])} ← "+ "・".join(f"手札{k+1}" for k in m[2:])
        if m[0]=="act":
            card=p.amulets[m[1]].id
            zone={10763210:"敵軍",10761210:"手札",10001210:"敵軍",10602210:"手札",10002210:"自軍"}.get(card,"")
            return "アクト "+name(card)+(f" → {zone}{m[2]+1}" if len(m)>2 else "")
        if m[0]=="end":return "ターン終了"
        if m[0]=="extra":return "エクストラPP"
        if m[0]=="play" and len(m)>2 and p.hand[m[1]] in target_cards.IDS:
            i=p.hand[m[1]]
            return f"手札{m[1]+1} {name(i)} → {target_cards.label(p,i,m[2:])}"
        if m[0]=="play" and len(m)==3:
            i=p.hand[m[1]]
            kind={10653310:"モード",90021350:"モード",10531310:"手札",10052310:"自軍",10632310:"自軍",10012310:"自軍"}.get(i,"敵")
            return f"手札{m[1]+1} {name(i)} → {kind}{m[2]+1}"
        if m[0]=="play":
            return f"手札{m[1]+1} {name(p.hand[m[1]])} をプレイ"+(f" → 敵{m[2]+1}" if len(m)>2 else "")
        action={"attack":"攻撃","evo":"進化","super":"超進化"}[m[0]]
        if m[0] in ("evo","super") and len(m)>2:
            side="自軍" if p.board[m[1]].id in (10871120,10933110,10874120) else "敵軍"
            targets="・".join(f"{side}{k+1}" for k in m[2:])
            return f"{action} 自軍{m[1]+1} {name(p.board[m[1]].id)} → {targets}"
        target="" if len(m)<3 else (" → 相手リーダー" if m[2]<0 else f" → 敵{m[2]+1} {name(q.board[m[2]].id)}")
        return f"{action} 自軍{m[1]+1} {name(p.board[m[1]].id)}{target}"

    def show(self):
        p=self.players[self.active]
        for j,t in enumerate(self.players):
            print(f"P{j+1} HP {t.hp} 山札 {len(t.deck)} 手札 {len(t.hand)} PP {t.pp}/{t.maxpp} クレスト {[EFFECTS[i]['name'] for i in t.crests]} EP {t.ep} SEP {t.sep}")
            if t.faith_cards:print("信仰値",t.faith)
            print("アミュレット",[(name(a.id),a.count) for a in t.amulets])
            print("場", " / ".join(f"{k+1}.{name(u.id)} {u.atk}/{u.hp}"+["","[進化]","[超進化]"][u.evo] for k,u in enumerate(t.board)) or "空")
        print(f"P{self.active+1}の第{p.turn}ターン")
        for j,i in enumerate(p.hand):
            print(f"手札{j+1}: [{cost(i)}] {name(i)} {CARDS[i]['abilities']}")

