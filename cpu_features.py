"""Exact H2 worker inputs. Cache immutable values, never objects from live games."""
from functools import lru_cache
from operator import itemgetter
from struct import Struct

import numpy as np
import torch

import policy as tp
from rl_api import RESOURCES, UNIT_FIELDS, VOCAB, PLAY_FORMS

_RES = itemgetter(*RESOURCES, "deck_size", "hand_size", "shadows")
_UNIT = itemgetter(*UNIT_FIELDS)
_UNIT_WIDTH = 2 + len(UNIT_FIELDS)
_ZERO = tuple(bytes(4*n) for n in range(5*_UNIT_WIDTH+1))


@lru_cache(32)
def _struct(n):
    return Struct(f"={n}f")


_compressed = lru_cache(4096)(tp.compress)


@lru_cache(8192)
def _pack(values):
    return _struct(len(values)).pack(*map(_compressed, values))


@lru_cache(512)
def _past(plays):
    ids = tuple((VOCAB[abs(c)], VOCAB[abs(i)], PLAY_FORMS.index(form)+1, pp)
                for c,i,form,pp in plays)
    return tp._history_array(ids).tobytes()


def context(t):
    obs = t.observation
    parts = [_pack((t.player, int(obs["mulligan"])))]
    for p in (obs["self"], obs["opponent"]):
        parts.append(_pack(_RES(p)))
        units, amulets, crests = p["board"], p["amulets"], p["crests"]
        if max(len(units), len(amulets), len(crests)) > 5:
            raise ValueError("Engine zone exceeds the supported encoding size.")
        for u in units:
            cid = u["id"]
            parts.append(_pack((VOCAB[abs(cid)], cid < 0, *_UNIT(u))))
        parts.append(_ZERO[(5-len(units))*_UNIT_WIDTH])
        for a in amulets:
            parts.append(_pack((VOCAB[a["id"]], a["count"], a["used"], a["stage"])))
        parts.append(_ZERO[(5-len(amulets))*4])
        for i, count in crests:
            parts.append(_pack((VOCAB[i], count)))
        parts.append(_ZERO[(5-len(crests))*2])
    turn = obs["self"]["turn"]
    if len(obs["hand"]) > 9:
        raise ValueError("Engine hand exceeds the supported encoding size.")
    for c in obs["hand"]:
        parts.append(_pack((VOCAB[abs(c["id"])], c["cost"], c.get("boosts",0),
                            c.get("attack_bonus",0), c.get("health_bonus",0),
                            bool(c.get("materials")), c.get("fusion_turn")==turn)))
    parts.append(_ZERO[(9-len(obs["hand"]))*7])
    parts.append(_past(tuple((p["card_id"],p["played_id"],p["form"],p["paid_pp"])
                             for p in obs["opponent_last_turn_plays"])))
    return torch.from_numpy(np.frombuffer(bytearray().join(parts), dtype=np.float32))


@lru_cache(4096)
def _packed_slot(extra, detail):
    cid, cost, atk, hp = detail
    return _pack(extra), tp._SLOT_DETAIL.pack(cid,tp.compress(cost),tp.compress(atk),tp.compress(hp))


@lru_cache(96)
def _fusion_layout(actions):
    # Index 0 is padding. Other indices are one-based hand slots.
    indices = np.zeros((len(actions),10),dtype=np.intp)
    for j,a in enumerate(actions):
        indices[j,:len(a)-1] = a[1:]
        indices[j,:len(a)-1] += 1
    prefix = np.frombuffer(b"".join(map(tp._prefix_bytes, actions)),dtype=np.float32)
    return prefix.reshape(len(actions),-1), indices.ravel()


def moves(t):
    actions = t.actions
    attackers = tp.attacking_units(t)
    turn = t.observation["self"]["turn"]
    slots = {}

    def slot(obj):
        key = id(obj) if obj else None
        pair = slots.get(key)
        if pair is None:
            extra, detail = tp.slot_features(obj, turn, attackers, True)
            # Retain temporary alternate-form objects until this decision ends.
            pair = (*_packed_slot(tuple(extra),detail), obj)
            slots[key] = pair
        return pair

    # Game.moves lists end, all fusion choices, then the other actions.
    # Keep arbitrary layouts valid by applying this shortcut only to that run.
    end = 1
    if len(actions) > 16 and actions[1][0] == 'fuse':
        while end < len(actions) and actions[end][0]=='fuse':
            end += 1
    bulk = end > 16
    rows = []
    for a in ((actions[0], *actions[end:]) if bulk else actions):
        if a[0] == 'fuse':
            hand = t.observation["hand"]
            objects = (hand[k] for k in a[1:])
        else:
            src, targets = tp.resolve_action(t, a, keep_empty=True)
            objects = (src, *targets)
        left, right = [tp._prefix_bytes(a)], []
        for obj in objects:
            extra, detail, _ = slot(obj)
            left.append(extra)
            right.append(detail)
        pad, tail = tp._PADDING[len(right)]
        rows.append(b"".join((*left, pad, *right, tail)))
    normal = np.frombuffer(bytearray().join(rows),dtype=np.float32).reshape(len(rows),-1)
    if not bulk:
        return torch.from_numpy(normal)
    return fusion_block(actions,end,normal,[slot({})]+[slot(c) for c in t.observation["hand"]])


def fusion_block(actions,end,normal,hand_slots):
    prefix, idx = _fusion_layout(actions[1:end])
    result = np.empty((len(actions),normal.shape[1]),dtype=np.float32)
    result[0], result[end:] = normal[0], normal[1:]
    block = result[1:end]
    block[:,:-120] = prefix
    for col,width,dest in ((0,8,block[:,-120:-40]),(1,4,block[:,-40:])):
        table = np.frombuffer(b"".join(v[col] for v in hand_slots),dtype=np.float32)
        dest[:] = table.reshape(-1,width).take(idx,axis=0).reshape(end-1,-1)
    return torch.from_numpy(result)


def parts(t):
    return context(t), moves(t)


@lru_cache(1024)
def _repeat_index(sizes):
    # Index only, independent of the model/weights. Bound memory for rare large runs.
    return torch.from_numpy(np.repeat(np.arange(len(sizes), dtype=np.int64), sizes))


def make_scorer(model):
    """Only used inside workers. Keep references to shared weights, never copies."""
    from torch.nn import functional as F
    layers = tuple(model.net)
    if not all(isinstance(m, torch.nn.Linear if i%2==0 else torch.nn.ReLU)
               for i,m in enumerate(layers)) or len(layers)%2!=1:
        return None
    weights = [(m.weight,m.bias) for m in layers[::2]]
    embedding = model.card_embedding.weight
    w,b = weights[0]
    tail = weights[1:]

    # The parent synchronizes these shared parameters in place between jobs.
    # Slice views and the NumPy embedding table track those same storage blocks.
    fast = (w.device.type == "cpu" and w.dtype == torch.float32
            and getattr(model,"input_width",None)==1288 and embedding.size(1)==8)
    if fast:
        common_weight, action_weight = w[:,:1140], w[:,1140:]
        table = embedding.detach().numpy()
        scratch = torch.empty((1024,218),dtype=torch.float32,device="cpu")
        target = scratch.numpy()

    def score(contexts, moves, sizes):
        n = contexts.shape[1]
        count = moves.size(0)
        if fast and n==1140 and count<=1024 and not torch.is_grad_enabled():
            # Worker-local scratch only; never store these buffers in replay.
            raw = moves.numpy()
            target[:count,:108] = raw[:,:108]
            slots = raw[:,108:].reshape(count,10,4)
            detail = target[:count,108:].reshape(count,10,11)
            detail[:,:,8:] = slots[:,:,1:]
            ids = slots[:,:,0].astype(np.intp)
            detail[:,:,:8] = table.take(ids, axis=0)
            common = F.linear(contexts,common_weight,b)
            individual = F.linear(scratch[:count],action_weight)
        else:
            slots = moves[:,-40:].reshape(-1,10,4)
            vectors = torch.embedding(embedding, slots[:,:,0].long(), 0)
            details = torch.cat((vectors,slots[:,:,1:]),dim=2).flatten(1)
            actions = torch.cat((moves[:,:-40],details),dim=1)
            common = F.linear(contexts,w[:,:n],b)
            individual = F.linear(actions,w[:,n:])
        if len(sizes)==1:
            x = common + individual
        elif fast and count <= 1024 and not torch.is_grad_enabled():
            index = _repeat_index(tuple(sizes))
            x = torch.index_select(common, 0, index).add_(individual)
        else:
            repeats = torch.as_tensor(sizes,dtype=torch.long)
            x = torch.repeat_interleave(common,repeats,dim=0,output_size=count) + individual
        for weight,bias in tail:
            x = F.linear(torch.relu_(x),weight,bias)
        return x.flatten()
    return score
