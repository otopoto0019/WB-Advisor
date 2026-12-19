import card_modes
from catalog import ALTERNATE, CARDS
from rl_api import VOCAB


# 整数の対象番号がどの領域を指すかは、カードの能力によって異なる。
# たとえば同じ「0」でも、手札の先頭と敵フォロワーの先頭がある。
HAND = {
    10531310, 10521110, 10644110, 10642110, 10521310, 10711310,
    10942310, 10703110, 10021310, 10711120, 10811130, 10621120, 10641110,
}
ALLY = {
    10052310, 10632310, 90074320, 10953310, 11061310, 90021340,
    90021330, 90034350, 10902110, 10751310,
}
MODES = {10653310, 90021350, 10051310, 10732310}


def resolve_action(t, action, keep_empty=False):
    """合法手1つについて、使用元と選択順の対象を観測のスロットから引く。"""
    op, *args = action
    obs = t.observation
    own, enemy = obs["self"], obs["opponent"]
    hand = obs["hand"]

    # APIが対象を ("敵軍", 0) のように明示する能力で使う。
    zones = {
        "手札": hand,
        "自軍": own["board"],
        "敵軍": enemy["board"],
        "自陣アミュレット": own["amulets"],
        "敵陣アミュレット": enemy["amulets"],
        "敵リーダー": [enemy],
    }

    src = {}
    targets = []

    if op == "replace":
        # 初手交換では、選んだカードすべてが対象。
        targets = [hand[k] for k in args]

    elif args:
        j, *choices = args

        if op in ("play", "alternative", "fuse"):
            src = hand[j]
        elif op == "act":
            src = own["amulets"][j]
        else:
            # 攻撃・進化・超進化の使用元は自分のフォロワー。
            src = own["board"][j]

        i = src["id"]

        for n, k in enumerate(choices):
            if isinstance(k, tuple):
                zone, slot = k
                targets.append(zones[zone][slot])
                continue

            # モード番号は元の行動入力に既に含まれている。
            if op == "play" and (i in MODES or i in card_modes.IDS):
                continue
            if op in ("evo", "super") and i in card_modes.EVO:
                continue

            group = enemy["board"]

            if op == "fuse":
                group = hand

            elif op == "act":
                if i in (10602210, 10761210, 10703210):
                    group = hand
                elif i == 10002210:
                    group = own["board"]

            elif op in ("evo", "super") and i in (10871120, 10933110, 10874120):
                group = own["board"]

            elif op == "play":
                # 「赤色流し」は第1対象が自分の手札、第2対象が敵軍。
                if i in HAND or (i == 10642310 and n == 0):
                    group = hand
                elif i in ALLY:
                    group = own["board"]
                elif i == 10012310:
                    group = own["board"] + own["amulets"]
                elif i == 10701310:
                    group = enemy["board"] + enemy["amulets"]

            if k >= 0:
                targets.append(group[k])
            elif op == "attack" or i == 90021310:
                # この2種類の行動では -1 が敵リーダーを表す。
                targets.append(enemy)
            elif keep_empty:
                # 例 赤色流しで第1対象がないときも、第2対象の位置を保つ。
                targets.append({})

        if op == "alternative":
            # アクセラレート・結晶は、実際に使う形態のIDとコストを渡す。
            form = ALTERNATE[i]
            src = {**src, "id": form, "cost": CARDS[form]["cost"]}

    return src, targets


# 末尾40列は従来のEmbedding処理が使うので、追加情報はその直前に置く。
NATIVE_DRAIN = frozenset(i for i, card in CARDS.items()
                         if i > 0 and "【ドレイン】" in card["abilities"].splitlines())
EXTRA_WIDTH = {"off": 0, "h1": 3, "h2": 10 * 8}


def attacking_units(t):
    """今選択可能な攻撃がある自軍個体。相手側・手札は含めない。"""
    board = t.observation["self"]["board"]
    return {id(board[a[1]]) for a in t.actions if a[0] == "attack"}


def card_state(obj, turn):
    return [obj.get("boosts", 0),
            int(bool(obj.get("materials") or obj.get("fused"))),
            int(obj.get("fusion_turn") == turn or obj.get("fused_this_turn", False))]


def action_context(t, action, mode="off", attackers=None):
    """追加特徴と、使用元1枠＋選択対象9枠の既存情報を同じ個体から作る。"""
    src, targets = resolve_action(t, action, keep_empty=mode == "h2")
    turn = t.observation["self"]["turn"]
    extra = card_state(src, turn) if mode == "h1" else []
    if mode == "h2" and attackers is None:
        attackers = attacking_units(t)

    details = []
    for obj in (src, *targets):
        fields, detail = slot_features(obj, turn, attackers, mode == "h2")
        extra.extend(fields)
        details.extend(detail)

    extra.extend([0] * (EXTRA_WIDTH[mode] - len(extra)))
    return extra + details + [0] * (40 - len(details))


def slot_features(obj, turn, attackers, h2):
    """単一の枠の生データ。通常入力と高速入力でカードの定義を共有する。"""
    cid = obj.get("id", 0)
    detail = (VOCAB.get(abs(cid), 0), obj.get("cost", 0),
              obj.get("atk", 0), obj.get("hp", 0))
    if not h2:
        return (), detail
    hand_atk = hand_hp = 0
    if "cost" in obj:
        base_atk, base_hp = CARDS[cid]["stats"]
        hand_atk = base_atk + obj.get("attack_bonus", 0)
        hand_hp = base_hp + obj.get("health_bonus", 0)
    drain = obj.get("drain", False) or cid in NATIVE_DRAIN
    fields = card_state(obj, turn)
    fields.extend((int(bool(obj)), int(id(obj) in attackers), int(bool(drain)),
                   hand_atk, hand_hp))
    return fields, detail
