"""Advisor CPU inference and checkpoint loading."""
from functools import lru_cache

from action_context import action_context, EXTRA_WIDTH, attacking_units, resolve_action, slot_features
import numpy as np
from struct import Struct
import math
import time
from pathlib import Path

import torch
from torch import nn

from rl_api import OPS, ROOT, VOCAB, ShadowverseEnv, encode_action, encode_model_input


# 履歴は全件をカード別に数え、さらに直近4件の順番と詳細も残す。
# カード番号はカテゴリなので履歴では各ビットに分け、数の大小を強さに見立てない。
RECENT = 4
MODE_BY_OFFSET = {size: name for name, size in EXTRA_WIDTH.items()}
CARD_BITS = max(VOCAB.values()).bit_length()


def bits(number):
    """例: 下位ビットから見ると 5 は [1, 0, 1, ...]。"""
    return [(number >> shift) & 1 for shift in range(CARD_BITS)]


@lru_cache(maxsize=4096)
def compress(value):
    """体力、PP、墓場などスケールの違う整数を小さくし、符号と0を保つ。"""
    return math.copysign(math.log1p(abs(value)), value)


def history_features(history):
    """# 使用形態のIDで集計。別の形態で使えば別の欄が増える。0番は空き用。
    counts = [0] * (len(VOCAB) + 1)
    for original, played, form, pp in history:
        counts[played] += 1
    result = [compress(n) for n in counts]"""

    # 未使用カードの値は compress(0) = 0.0 なので、最初から0で埋める。
    result = [0.0] * (len(VOCAB) + 1)

    # 直前の相手ターンに実際に登場したカードだけ数える。
    counts = {}
    for _, played, _, _ in history:
        counts[played] = counts.get(played, 0) + 1

    # 同じカードを複数回使った場合も、以前と同じ値になる。
    for played, count in counts.items():
        result[played] = compress(count)

    # 最新を常に先頭に置く。空き枠にはゼロを入れて入力幅をそろえる。
    for original, played, form, pp in reversed(history[-RECENT:]):
        result.extend(bits(original) + bits(played))
        result.extend(int(form == code) for code in range(1, 5))
        result.append(compress(pp))
    row_width = 2 * CARD_BITS + 4 + 1
    result.extend([0] * ((RECENT - min(len(history), RECENT)) * row_width))
    return result


@lru_cache(maxsize=4096)
def _action_prefix(action):
    # 盤面に依存しない部分だけを保存。返値は変更しない。
    code, *args = encode_action(action)
    kind = [0.0] * len(OPS)
    kind[code - 1] = 1.0
    return kind + list(map(compress, args))


@lru_cache(maxsize=512)
def _history_array(key):
    # 前の相手ターンの情報は同一ターン中に変化しない。キャッシュ本体は公開しない。
    return np.asarray(history_features(key), dtype=np.float32)


_SLOT_EXTRA = Struct("=8f")
_SLOT_DETAIL = Struct("=4f")
_PREFIX = Struct(f"={len(OPS)+18}f")
_PADDING = [(bytes(32*(10-n)), bytes(16*(10-n))) for n in range(11)]


@lru_cache(maxsize=4096)
def _prefix_bytes(action):
    return _PREFIX.pack(*_action_prefix(action))


def _h2_moves(t, raw_ids):
    # 同じカードIDでも、融合・攻撃可否・手札補正は個体ごとに異なる。
    # この局面だけ辞書を共有し、一時的な形態の辞書も参照を保持してid再利用を防ぐ。
    attackers = attacking_units(t)
    turn = t.observation["self"]["turn"]
    cache = {}
    rows = []
    for action in t.actions:
        source, targets = resolve_action(t, action, keep_empty=True)
        left = [_prefix_bytes(tuple(action))]
        right = []
        for obj in (source, *targets):
            key = id(obj) if obj else None
            pair = cache.get(key)
            if pair is None:
                extra, detail = slot_features(obj, turn, attackers, True)
                cid, cost, atk, hp = detail
                pair = (obj, _SLOT_EXTRA.pack(*map(compress, extra)),
                        _SLOT_DETAIL.pack(cid if raw_ids else compress(cid),
                                          compress(cost), compress(atk), compress(hp)))
                cache[key] = pair
            left.append(pair[1])
            right.append(pair[2])
        pad_extra, pad_detail = _PADDING[len(right)]
        # 枠の順序は、追加情報10枠、次に既存カード情報10枠。
        rows.append(b"".join((*left, pad_extra, *right, pad_detail)))
    buf = bytearray().join(rows)
    return torch.from_numpy(np.frombuffer(buf, dtype=np.float32).reshape(len(rows), -1))


def input_parts(t, width=None, raw_ids=False):
    state, history = encode_model_input(t, legacy=width in (1148, 1188))
    past = _history_array(tuple(map(tuple, history)))
    values = np.empty(len(state) + len(past), dtype=np.float32)
    values[:len(state)] = list(map(compress, state))
    values[len(state):] = past
    context = torch.from_numpy(values)
    if width == len(values) + _PREFIX.size // 4 + EXTRA_WIDTH["h2"] + 40:
        return context, _h2_moves(t, raw_ids)
    candidates = [_action_prefix(tuple(action)) for action in t.actions]
    move_width = len(candidates[0])
    if width == context.numel() + move_width:
        return context, torch.from_numpy(np.asarray(candidates, dtype=np.float32))

    # API入力幅から判定。ワーカーや比較時にも学習時と同じ配置を使う。
    base_width = context.numel() + move_width + 40
    offset = 0 if width is None else width - base_width
    mode = MODE_BY_OFFSET.get(offset)
    if mode is None:
        raise ValueError(f"未対応のAPI入力幅 {width} (基本幅 {base_width})")
    attackers = attacking_units(t) if mode == "h2" else None
    rows = []
    for prefix, action in zip(candidates, t.actions):
        slots = action_context(t, action, mode, attackers)
        details = list(map(compress, slots))
        if raw_ids:
            details[offset::4] = slots[offset::4]
        rows.append(prefix + details)
    moves = torch.from_numpy(np.asarray(rows, dtype=np.float32))
    return context, moves


def inputs(t, width=None, raw_ids=False):
    """通常学習・評価・比較では、従来と同じ入力行列を返す。"""
    context, moves = input_parts(t, width, raw_ids)
    return torch.cat((context.expand(len(moves), -1), moves), dim=1)


class Policy(nn.Module):
    def __init__(self, width, hidden=64, depth=2):
        super().__init__()

        self.depth = depth

        layers = [
            nn.Linear(width, hidden),
            nn.ReLU(),
        ]

        for _ in range(depth - 1):
            layers.extend([
                nn.Linear(hidden, hidden),
                nn.ReLU(),
            ])

        layers.append(nn.Linear(hidden, 1))

        self.net = nn.Sequential(*layers)

    def forward(self, rows):
        return self.net(rows).squeeze(-1)


class EmbeddingPolicy(Policy):
    """使用元と対象が同じカード埋め込み表を使う方策。"""

    def __init__(self, width, hidden=64, dim=8, depth=2):
        # 元の入力では、10枠のカードIDは各1要素。
        # それぞれを8要素にすると、最初のLinearの幅は70増える。
        super().__init__(width + 10 * (dim - 1), hidden, depth=depth)

        # inputs() が返す幅と、Linearが受け取る幅は区別する。
        self.input_width = width
        self.card_embedding = nn.Embedding(
            num_embeddings=max(VOCAB.values()) + 1,
            embedding_dim=dim,
            padding_idx=0,
        )

    def forward(self, rows):
        # 最後の40要素を [候補数, 10枠, 4項目] に戻す。
        slots = rows[:, -40:].reshape(-1, 10, 4)

        # 各枠の先頭が語彙番号。Embeddingの添字には整数型を使う。
        ids = slots[:, :, 0].long()
        vectors = self.card_embedding(ids)

        # 各枠を [埋め込み8要素, コスト, 攻撃力, 体力] にする。
        details = torch.cat((vectors, slots[:, :, 1:]), dim=2).flatten(1)

        # 元の40要素を新しい110要素で置換し、既存の採点処理に渡す。
        return super().forward(torch.cat((rows[:, :-40], details), dim=1))


def policy_inputs(t, model):
    """使用する方策に合わせて、従来形式または埋め込み形式を選ぶ。"""
    use_embedding = hasattr(model, "card_embedding")
    width = model.input_width if use_embedding else model.net[0].in_features
    return inputs(t, width=width, raw_ids=use_embedding)



import hashlib, io
def load_model(path):
    raw = Path(path).read_bytes()
    data = torch.load(
        io.BytesIO(raw),
        map_location="cpu",
        weights_only=True,
    )

    state = data["state_dict"]

    hidden, linear_width = state["net.0.weight"].shape
    dim = data.get("embedding_dim", 0)

    # Linear層の数から出力層1層を引く
    depth = sum(
        key.startswith("net.") and key.endswith(".weight")
        for key in state
    ) - 1

    if dim:
        model = EmbeddingPolicy(
            data["width"],
            hidden=hidden,
            dim=dim,
            depth=depth,
        )
    else:
        model = Policy(
            linear_width,
            hidden=hidden,
            depth=depth,
        )

    model.load_state_dict(state, strict=True)

    print(
        f"{path}: Linear入力={linear_width}, "
        f"隠れ層={hidden}×{depth}, "
        f"埋め込み次元={dim}"
    )

    model.audit_file = Path(path).name
    model.audit_file_sha256 = hashlib.sha256(raw).hexdigest()
    model.audit_schema_sha256 = data.get("input_schema_sha256")
    return model.eval()


