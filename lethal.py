"""Bounded, deterministic own-turn search for the WB simulator."""
from copy import deepcopy
from dataclasses import dataclass
from io import BytesIO
from pickle import Pickler
from time import perf_counter
from types import FunctionType


class Unknown(Exception):
    """The step needs information unavailable to the player."""


def reject(*args, **kwargs):
    raise Unknown


@dataclass(frozen=True)
class Hidden:
    size: int

    def __len__(self):
        return self.size

    __getitem__ = __setitem__ = __delitem__ = __iter__ = __contains__ = reject
    pop = append = insert = extend = remove = clear = sort = index = copy = reject

    def __deepcopy__(self, memo):
        return self


class NoRandom:
    choice = choices = sample = randrange = randint = shuffle = random = getrandbits = reject


def fork(game):
    # Exclude private containers and Random state even from the copy operation.
    other = game.players[1-game.active]
    memo = {id(game.rng): NoRandom(), id(other.hand): Hidden(len(other.hand))}
    for player in game.players:
        memo[id(player.deck)] = Hidden(len(player.deck))
    clone = deepcopy(game, memo)
    clone.seed = None
    clone.__dict__.pop('draw_at', None)
    # deepcopy preserves Python closures, so bind them to the new game.
    for player in clone.players:
        for unit in player.board:
            clone.bind_unit(player, unit)
    return clone


class _Key(Pickler):
    def persistent_id(self, obj):
        if isinstance(obj, FunctionType):
            return obj.__qualname__


def state_key(game):
    # Includes modified HandCard attributes, flags, references and board order.
    stream = BytesIO()
    _Key(stream, protocol=5).dump(game)
    return stream.getvalue()


@dataclass(frozen=True)
class Result:
    line: tuple
    status: str
    nodes: int
    skipped: int
    ms: float


class Limit(Exception):
    pass


def ordered(game, moves):
    board = game.players[game.active].board
    face = {a[1] for a in moves if a[0]=='attack' and a[2]==-1}
    hp = game.players[1-game.active].hp
    damage = sum(board[i].atk for i in face)

    def priority(a):
        op = a[0]
        if op == 'attack' and a[2] == -1:
            return (0 if damage >= hp else 2, -board[a[1]].atk)
        if op in ('evo', 'super') and a[1] in face:
            return (1 if damage + (2 if op=='evo' else 3) >= hp else 3, -board[a[1]].atk)
        if op == 'attack':
            return (4 if not face else 8, board[a[1]].atk)
        return ({'super':5, 'evo':5, 'fuse':9}.get(op,6), 0)
    return sorted((a for a in moves if a[0]!='end'), key=priority)


def search(game, *, nodes=128, depth=10, ms=40):
    """Call after mulligan. Only a nonempty line authorizes an override."""
    if nodes < 1 or not 1 <= depth <= 64 or ms < 0:
        raise ValueError('Invalid search limits')
    start = perf_counter()
    seat = game.active
    seen = {}
    count = skipped = 0
    truncated = False

    def check_time():
        if ms and (perf_counter()-start)*1000 >= ms:
            raise Limit('time')

    def visit(g, left):
        nonlocal count, skipped, truncated
        check_time()
        if g.winner is not None or g.active != seat:
            return ()
        if not left:
            truncated = True
            return ()
        key = state_key(g)
        if seen.get(key, 0) >= left:
            return ()
        seen[key] = left
        for action in ordered(g, g.moves()):
            check_time()
            if count >= nodes:
                raise Limit('nodes')
            count += 1
            child = fork(g)
            try:
                child.step(action)
                check_time()
                if child.winner == seat:
                    return (action,)
                tail = visit(child, left-1)
                if tail:
                    return (action,) + tail
            except Unknown:
                skipped += 1
        return ()

    line = ()
    try:
        line = visit(fork(game), depth)
        status = 'found' if line else ('depth' if truncated else 'not_found')
    except Limit as exc:
        status = str(exc)
    except Unknown:
        skipped += 1
        status = 'not_found'
    return Result(line, status, count, skipped, (perf_counter()-start)*1000)
