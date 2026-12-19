"""H2 rollout-only fast path. Public API transitions and logging keep snapshots."""
from functools import lru_cache
from operator import attrgetter
from types import SimpleNamespace

import numpy as np
import torch

from action_context import NATIVE_DRAIN, resolve_action
from catalog import CARDS, ALTERNATE
from mechanics import cost, HandCard
from rl_api import ShadowverseEnv, RESOURCES, UNIT_FIELDS, VOCAB
import cpu_features as cf
import policy as tp


class WorkerEnv(ShadowverseEnv):
    """Private, synchronous worker only. Encode this view before the next step."""
    def reset(self, seed=None):
        self._zones = [ZoneCache(), ZoneCache()]
        return super().reset(seed)

    def _observe(self, seat, own, other):
        return LiveView(own, other, self._mulligan is not None,
                        self._previous_plays[1-seat], self._zones)


class ZoneCache:
    """One snapshot per seat, discarded on reset. Keys are visible scalar values."""
    __slots__ = ('units', 'board', 'hand', 'hand_rows')

    def __init__(self):
        self.units = self.hand = None


class LiveView:
    __slots__ = ('own','other','mulligan','past','zones')

    def __init__(self, own, other, mulligan, past, zones):
        self.zones = zones
        self.own, self.other, self.mulligan, self.past = own, other, mulligan, past


_resources = attrgetter(*RESOURCES)
_unit = attrgetter('id', *UNIT_FIELDS)
_EMPTY = (bytes(32),bytes(16))


@lru_cache(8192)
def _hand(cid, price, boosts=0, atk=0, hp=0, materials=False, fused_now=False,
          fused=False, flag=False, drain=False, shown_atk=0, shown_hp=0):
    # Only immutable, model-visible values in this key. Equal IDs may differ.
    token = VOCAB[abs(cid)]
    row = cf._pack((token,price,boosts,atk,hp,materials,fused_now))
    base_atk,base_hp = CARDS[cid]['stats']
    extra = (boosts, materials or fused, fused_now or flag, 1, 0,
             drain or cid in NATIVE_DRAIN, base_atk+atk, base_hp+hp)
    return row,cf._packed_slot(extra,(token,price,shown_atk,shown_hp))


@lru_cache(2048)
def _plain(cid):
    return _hand(cid, cost(cid))


@lru_cache(4096)
def _boosted(cid, boosts):
    return _hand(cid, cost(HandCard(cid, boosts)), boosts)


def _card(c,turn,form=None):
    if type(c) is int and form is None:
        return _plain(c)
    if form is None and type(c) is HandCard and len(c.__dict__) == 1 and 'boosts' in c.__dict__:
        return _boosted(int(c), c.boosts)
    cid = int(c) if form is None else form
    price = cost(c) if form is None else CARDS[form]['cost']
    if type(c) is int:
        return _hand(cid,price)
    d = vars(c)
    return _hand(cid,price,d.get('boosts',0),d.get('attack_bonus',0),
                 d.get('health_bonus',0),bool(d.get('materials')),d.get('fusion_turn')==turn,
                 bool(d.get('fused')),bool(d.get('fused_this_turn')),bool(d.get('drain')),
                 d.get('atk',0),d.get('hp',0))


@lru_cache(8192)
def _field(cid,atk=0,hp=0,fused=False,drain=False,can_attack=False):
    extra = (0,fused,0,1,can_attack,drain or cid in NATIVE_DRAIN,0,0)
    return cf._packed_slot(extra,(VOCAB.get(abs(cid),0),0,atk,hp))


@lru_cache(4096)
def _unit_row(values):
    cid = values[0]
    return cf._pack((VOCAB[abs(cid)], cid < 0, *values[1:]))


@lru_cache(1024)
def _permanents(amulets, crests):
    parts = [cf._pack((VOCAB[cid], count, used, stage))
             for cid, count, used, stage in amulets]
    parts.append(cf._ZERO[(5-len(amulets))*4])
    parts.extend(cf._pack((VOCAB[i], count)) for i, count in crests)
    parts.append(cf._ZERO[(5-len(crests))*2])
    return b''.join(parts)


_EMPTY_BOARD = cf._ZERO[5*cf._UNIT_WIDTH]
_EMPTY_PERMANENTS = _permanents((), ())
_amulet = attrgetter('id', 'count', 'used', 'stage')


def _players(parts, p, cache):
    units, amulets, crests = p.board, p.amulets, p.crests
    if max(len(units),len(amulets),len(crests)) > 5:
        raise ValueError('Engine zone exceeds the supported encoding size.')
    parts.append(cf._pack((*_resources(p),len(p.deck),len(p.hand),
                           len(p.grave)+p.bonus_shadows-p.spent_shadows)))
    if units:
        key = tuple(map(_unit, units))
        if key != cache.units:
            cache.units = key
            cache.board = (b''.join(map(_unit_row, key))
                           + cf._ZERO[(5-len(key))*cf._UNIT_WIDTH])
        parts.append(cache.board)
    else:
        parts.append(_EMPTY_BOARD)
    parts.append(_permanents(tuple(map(_amulet, amulets)),
                             tuple((i, p.counts.get(i, -1)) for i in crests))
                 if amulets or crests else _EMPTY_PERMANENTS)


def context(t):
    v = t.observation
    p = v.own
    if len(p.hand)>9:
        raise ValueError('Engine hand exceeds the supported encoding size.')
    parts = [cf._pack((t.player,v.mulligan))]
    cache = v.zones[t.player]
    _players(parts,p,cache)
    _players(parts,v.other,v.zones[1-t.player])
    cards = [_plain(c) if type(c) is int else _card(c,p.turn) for c in p.hand]
    if cards != cache.hand:
        cache.hand = cards
        cache.hand_rows = (b''.join(row for row, _ in cards)
                           + cf._ZERO[(9-len(cards))*7])
    hand = [slot for _, slot in cards]
    parts.append(cache.hand_rows)
    parts.append(cf._past(v.past))
    return torch.from_numpy(np.frombuffer(bytearray().join(parts),dtype=np.float32)),hand


@lru_cache(4096)
def _target_slots(action,cid,own_len,enemy_len):
    """Compile uncommon target routes with the original resolver, once per layout.

    It reads only the source ID and board lengths to select zones. Markers
    identify target slots, including combined board+amulet and empty slots.
    """
    def markers(zone,n):
        return [{'id':cid,'ref':(zone,k)} for k in range(n)]
    enemy={'board':markers(2,enemy_len),'amulets':markers(4,5),'ref':(5,0)}
    own={'board':markers(1,own_len),'amulets':markers(3,5)}
    view=SimpleNamespace(observation={'self':own,'opponent':enemy,'hand':markers(0,9)})
    _,targets=resolve_action(view,action,keep_empty=True)
    return tuple(obj.get('ref',(6,0)) for obj in targets)


@lru_cache(16384)
def _row(action,slots):
    pad,tail=tp._PADDING[len(slots)]
    extra,details=zip(*slots)
    return b''.join((tp._prefix_bytes(action),*extra,pad,*details,tail))


def moves(t,hand):
    p,q=t.observation.own,t.observation.other
    actions=t.actions
    end=1
    if len(actions)>16 and actions[1][0]=='fuse':
        while end<len(actions) and actions[end][0]=='fuse':
            end+=1
    bulk=end>16
    regular=(actions[0],*actions[end:]) if bulk else actions
    attacking={a[1] for a in regular if a[0]=='attack'}
    own=[_field(int(u.id),u.atk,u.hp,u.fused,u.drain,j in attacking)
         for j,u in enumerate(p.board)]
    enemy=[_field(int(u.id),u.atk,u.hp,u.fused,u.drain,False) for u in q.board]
    leader=_field(0,0,q.hp)
    zones=None
    rows=[]
    for a in regular:
        op=a[0]
        if len(a)==1:
            slots=(_EMPTY,)
        elif op=='fuse':
            slots=tuple(hand[j] for j in a[1:])
        elif op=='replace':
            slots=(_EMPTY,*(hand[j] for j in a[1:]))
        elif op=='attack':
            slots=(own[a[1]],leader if a[2]<0 else enemy[a[2]])
        else:
            j=a[1]
            if op=='play':
                src=hand[j]
            elif op=='alternative':
                src=_card(p.hand[j],p.turn,ALTERNATE[p.hand[j]])[1]
            elif op=='act':
                src=_field(int(p.amulets[j].id))
            else:
                src=own[j]
            if len(a)==2:
                slots=(src,)
            else:
                if zones is None:
                    zones=(hand,own,enemy,[_field(int(x.id)) for x in p.amulets],
                           [_field(int(x.id)) for x in q.amulets],[leader],[_EMPTY])
                cid=(p.hand[j] if op in ('play','alternative') else
                     p.amulets[j].id if op=='act' else p.board[j].id)
                refs=_target_slots(a,int(cid),len(own),len(enemy))
                slots=(src,*(zones[z][k] for z,k in refs))
        rows.append(_row(a,slots))
    normal=np.frombuffer(bytearray().join(rows),dtype=np.float32).reshape(len(rows),-1)
    if not bulk:
        return torch.from_numpy(normal)
    return cf.fusion_block(actions,end,normal,[_EMPTY,*hand])


def parts(t):
    c,hand=context(t)
    return c,moves(t,hand)
