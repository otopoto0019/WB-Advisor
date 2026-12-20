"""Check a captured position against bounded, deterministic own-turn replays."""
from collections import deque
from time import monotonic

import state_sync as ss
from phase4_sync import Unobservable
from vision8_search import MISSING, SLOT, observation, replay, valid_path, valid_value


def verify(before, turns, counts, rows, steps=None, *, nodes=192, ms=500):
    if (before.get('stop') or before.get('mulligan') or not ss.inspect(before)['ready']
            or len(before['players']) != 2 or len(before['hand']) > 9
            or any(len(p['board']) > 5 for p in before['players'])
            or turns != [p['turn'] for p in before['players']]):
        return dict(status='blocked', suggestions=[])
    if steps is not None and (type(steps) is not int or steps not in (0, 1, 2)):
        raise ValueError('行動数は0〜2手です')
    if not isinstance(counts, dict) or set(counts) != set(ss.Z) or any(
            type(n) is not int or not 0 <= n <= (9 if z == 'hand' else 5)
            for z, n in counts.items()):
        raise ValueError('手札と両者の場の枚数を確認してください')
    if not isinstance(rows, list) or not 1 <= len(rows) <= 80:
        raise ValueError('観測項目が必要です')
    domains, targets = {}, []
    for row in rows:
        path, values, ask = row['path'], row['values'], row['ask']
        if (not valid_path(path) or path in ss.Z or path in domains or type(ask) is not bool
                or not isinstance(values, list) or len(values) > 8 or (not ask and len(values) != 1)
                or any(not valid_value(path, v) for v in values)):
            raise ValueError('観測項目・候補の指定が不正です')
        slot = SLOT.fullmatch(path)
        if slot and int(slot[2]) >= counts[slot[1]]:
            raise ValueError('カード位置が枚数の範囲外です')
        domains[path] = values
        if ask:
            targets.append(path)
    if not any(not r['ask'] and not r['path'].endswith('.turn') for r in rows):
        return dict(status='insufficient', suggestions=[])

    base = {k: v for k, v in before.items() if not k.startswith('_') and k != 'draws'}
    start = monotonic()
    queue = deque([()])
    tested = skipped = errors = 0
    limited = False
    nearest, matches = [], []
    depth = 2 if steps is None else steps
    while queue:
        if tested >= nodes or (monotonic()-start)*1000 >= ms:
            limited = True
            break
        line = queue.popleft()
        tested += 1
        try:
            state, legal, _ = replay(base, line)
        except Unobservable:
            skipped += 1
            continue
        except (KeyError, ValueError, IndexError, TypeError, AttributeError, AssertionError, RuntimeError):
            errors += 1
            continue
        if not line:
            # The adapter groups followers and amulets. Do not reuse shifted indices.
            if any(ss.value(state, z) != ss.value(base, z) for z in ss.Z):
                return dict(status='baseline_mismatch', suggestions=[])
        if steps is None or len(line) == steps:
            diff = [z for z in ss.Z if len(ss.value(state, z)) != counts[z]]
            diff.extend(p for p, vs in domains.items() if vs and observation(state, p) not in vs)
            if not diff:
                matches.append((line, state))
            elif not nearest or len(diff) < len(nearest):
                nearest = diff
        if len(line) < depth:
            for action in legal:
                if action[0] in ('end', 'replace'):
                    continue
                if tested + len(queue) >= nodes:
                    limited = True
                    break
                queue.append(line + (action,))

    incomplete = limited or bool(errors or skipped)
    status = ('incomplete' if incomplete else 'no_match' if not matches else
              'unique' if len(matches) == 1 else 'consensus')
    result = dict(status=status, tested=tested, skipped=skipped, errors=errors, limited=limited,
                  matches=len(matches), lines=[line for line, _ in matches[:3]],
                  nearest=[] if matches or incomplete else nearest, suggestions=[], alternatives=[])
    for path in targets:
        values = [observation(state, path) for _, state in matches]
        distinct = sorted({v for v in values if v is not MISSING and valid_value(path, v)})
        if distinct:
            result['alternatives'].append(dict(path=path, values=distinct))
        if incomplete or len(distinct) != 1 or any(v is MISSING for v in values):
            continue
        slot = SLOT.fullmatch(path)
        if slot and slot[3] != 'id':
            # Do not assign stats across ambiguous orderings or duplicate identities.
            zone = slot[1]
            order = ss.value(matches[0][1], zone)
            if (len(set(order)) != len(order) or any(ss.value(s, zone) != order for _, s in matches)
                    or any(card not in domains.get(f'{zone}.{i}.id', []) for i, card in enumerate(order))):
                continue
        result['suggestions'].append(dict(path=path, value=distinct[0]))
    return result
