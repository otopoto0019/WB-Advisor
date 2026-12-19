"""Local two-seat reinforcement learning environment for the bundled engine."""
from dataclasses import asdict, dataclass, fields
from itertools import combinations
from operator import attrgetter, index

from amulets import Amulet
from battle import Game, Unit
from catalog import CARDS, EFFECTS, ROOT, deck
from mechanics import cost


@dataclass(frozen=True)
class Transition:
    player: int                 # Seat whose perspective is returned (0 or 1).
    observation: dict
    actions: tuple              # Choose an index in this tuple.
    rewards: tuple              # Always in seat order.
    done: bool
    winner: int or None


class ShadowverseEnv:
    def __init__(self, p1=ROOT / "p1.json", p2=ROOT / "p2.json", *, _decks=None):
        self._decks = _decks if _decks is not None else (deck(p1, False), deck(p2, False))
        self._game = None

    def reset(self, seed=None):
        self._game = Game(seed, *self._decks)
        self._current_plays = []
        self._previous_plays = [(), ()]
        self._mulligan = 0
        return self._transition()

    def step(self, action_index):
        if self._game is None or self._game.winner is not None:
            raise RuntimeError("Call reset() before stepping a new episode.")
        if isinstance(action_index, bool):
            raise TypeError("Expected an integer action index.")
        k = index(action_index)
        if not 0 <= k < len(self._actions):
            raise ValueError("Action index outside current legal actions.")
        action = self._actions[k]
        if self._mulligan is None:
            actor = self._game.active
            if getattr(self, "_worker_owns_state", False):
                self._game._apply_legal(action)
            else:
                self._game.step(action)
            if action[0] in ("play", "alternative"):
                self._current_plays.append(self._game.last_public_play)
            if action[0] == "end":
                self._previous_plays[actor] = tuple(self._current_plays)
                self._current_plays.clear()
        else:
            self._game.replace(self._game.players[self._mulligan], action[1:])
            if self._mulligan == 1:
                self._mulligan = None
                self._game.start()
            else:
                self._mulligan = 1
        return self._transition()

    def _transition(self):
        game = self._game
        seat = game.active if self._mulligan is None else self._mulligan
        own, other = game.players[seat], game.players[1-seat]
        if self._mulligan is None:
            self._actions = tuple(game.moves())
        else:
            self._actions = tuple(("replace", *slots) for n in range(len(own.hand)+1)
                                  for slots in combinations(range(len(own.hand)), n))
        observation = self._observe(seat,own,other)
        winner = game.winner
        rewards = (0, 0) if winner is None else ((1, -1) if winner == 0 else (-1, 1))
        return Transition(seat, observation, self._actions, rewards, winner is not None, winner)

    def _observe(self,seat,own,other):
        return {
            "mulligan": self._mulligan is not None,
            "opponent_last_turn_plays": [
                {"card_id": card, "played_id": played, "form": form, "paid_pp": paid}
                for card, played, form, paid in self._previous_plays[1-seat]
            ],
            "self": _public(own), "opponent": _public(other),
            "hand": [{"id": int(c), "cost": cost(c), **getattr(c, "__dict__", {})}
                     for c in own.hand],
        }

LEGACY_RESOURCES = (
    "hp", "max_hp", "pp", "maxpp",
    "ep", "sep", "turn", "extra", "evolved",
    "combo", "faith", "rally", "experiments",
    "drakes", "acted", "evidence_acted"
)
RESOURCES = (*LEGACY_RESOURCES, "experiment_storm")
UNIT_FIELDS = tuple(f.name for f in fields(Unit) if f.name != "id")


# フィールドの名前と取得方法は、起動時に1回だけ準備する。
BOARD_KEYS = ("id", *UNIT_FIELDS)
AMULET_KEYS = tuple(f.name for f in fields(Amulet))

board_values = attrgetter(*BOARD_KEYS)
amulet_values = attrgetter(*AMULET_KEYS)


def _public(p):
    return {
        **{key: getattr(p, key) for key in RESOURCES},
        "deck_size": len(p.deck),
        "hand_size": len(p.hand),
        "shadows": len(p.grave) + p.bonus_shadows - p.spent_shadows,

        # 通常の整数IDなら、公開フィールドだけを新しい辞書にコピーする。
        # 特殊な属性を持つ整数サブクラスの場合は従来のコピー処理を使う。
        "board": [
            dict(zip(BOARD_KEYS, board_values(v)))
            if type(v.id) is int else asdict(v)
            for v in p.board
        ],
        "amulets": [
            dict(zip(AMULET_KEYS, amulet_values(a)))
            if type(a.id) is int else asdict(a)
            for a in p.amulets
        ],

        "crests": [(i, p.counts.get(i, -1)) for i in p.crests],
    }


# Fixed vocabulary for embedding IDs. Zero is padding. Silenced units retain
# their base identity via abs(id) and have a separate silence flag.
VOCAB = {i: n for n, i in enumerate(sorted({abs(i) for i in CARDS} | set(EFFECTS)), 1)}
OPS = ("replace", "end", "extra", "play", "alternative", "fuse", "act", "attack", "evo", "super")
ZONES = ("手札", "自軍", "敵軍", "敵リーダー", "自陣アミュレット", "敵陣アミュレット")


def _pad_rows(rows, slots, width):
    if len(rows) > slots:
        raise ValueError("Engine zone exceeds the supported encoding size.")
    return [v for row in rows for v in row] + [0] * ((slots-len(rows))*width)


def encode_state(t, legacy=False):
    obs = t.observation
    out = [t.player, int(obs["mulligan"])]

    resources = LEGACY_RESOURCES if legacy else RESOURCES

    for key in ("self", "opponent"):
        p = obs[key]

        out += [
            int(p[k])
            for k in (
                *resources,
                "deck_size",
                "hand_size",
                "shadows"
            )
        ]

        out += _pad_rows([
            [
                VOCAB[abs(u["id"])],
                int(u["id"] < 0),
                *(int(u[k]) for k in UNIT_FIELDS)
            ]
            for u in p["board"]
        ], 5, 2 + len(UNIT_FIELDS))

        out += _pad_rows([
            [
                VOCAB[a["id"]],
                a["count"],
                int(a["used"]),
                a["stage"]
            ]
            for a in p["amulets"]
        ], 5, 4)

        out += _pad_rows([
            [VOCAB[i], count]
            for i, count in p["crests"]
        ], 5, 2)

    hand_rows = []

    for c in obs["hand"]:
        row = [
            VOCAB[abs(c["id"])],
            c["cost"],
            c.get("boosts", 0),
            c.get("attack_bonus", 0),
            c.get("health_bonus", 0)
        ]

        # 新モデルにだけ融合情報を追加
        if not legacy:
            row += [
                int(bool(c.get("materials", ()))),
                int(c.get("fusion_turn") == obs["self"]["turn"])
            ]

        hand_rows.append(row)

    out += _pad_rows(
        hand_rows,
        9,
        5 if legacy else 7
    )

    return out


def encode_action(action):
    """Fixed-width row for one legal move, including every selected slot."""
    args = [(2 + ZONES.index(v[0]), v[1]) if isinstance(v, tuple) else (1, v)
            for v in action[1:]]
    return [OPS.index(action[0])+1, *_pad_rows(args, 9, 2)]


PLAY_FORMS = ("normal", "accelerate", "crystallize", "enhance")


def encode_model_input(t, legacy=False):
    history = [
        [
            VOCAB[abs(play["card_id"])],
            VOCAB[abs(play["played_id"])],
            PLAY_FORMS.index(play["form"]) + 1,
            play["paid_pp"]
        ]
        for play in t.observation["opponent_last_turn_plays"]
    ]

    return encode_state(t, legacy=legacy), history