"""Advisor only. Reconstruct a short observed own-turn transition without a policy."""
from collections import deque
from time import monotonic
from phase4_sync import Unobservable
from vision8_search import replay

PLAYER = ('experiments','rally','combo','evolved','acted','experiment_storm','shadows',
          'destroyed','played_costs','dead_amulets','evidence_acted','faith','extra')
UNIT = ('fresh','spent','attacks','attack_limit','attack_locked','storm','rush','drain',
        'fused','barrier','bane','granted_ward','hidden','aura','used','stage')
HAND = ('boosts','fusion','materials','fusion_turn','fused','fused_this_turn','temporary',
        'rush','storm','drain','bane','granted_ward')
MISSING = object()


def observed(d, path):
    info = d.get('_sync', {}).get('fields', {}).get(path, {})
    return info.get('source') == 'capture' or info.get('status') == 'confirmed'


def projection(d, stage_paths):
    # No matching against the editor's guesses for fields not seen on screen.
    view = [tuple((c['id'], c['cost']) for c in d['hand'])]
    for i, p in enumerate(d['players']):
        view.append(tuple(p[k] for k in ('turn','hp','pp','maxpp','ep','sep')))
        row = []
        for j, c in enumerate(p['board']):
            if 'count' in c:
                row.append((c['id'], c['count']))
            else:
                row.append((c['id'], c['atk'], c['hp'],
                            c.get('evo', 0) if (i,j) in stage_paths else None))
        view.append(tuple(row))
    return view


def hidden(d):
    result = {}
    def add(obj, prefix, keys):
        for k in keys:
            if k in obj:
                result[prefix + k] = obj[k]
    for i, p in enumerate(d['players']):
        prefix = f'players.{i}.'
        add(p, prefix, PLAYER)
        for j, u in enumerate(p['board']):
            add(u, prefix + f'board.{j}.', UNIT)
    for j, h in enumerate(d['hand']):
        add(h, f'hand.{j}.', HAND)
    return result


def consensus(predictions, after, baseline):
    actual, original = hidden(after), hidden(baseline)
    shared = hidden(predictions[0])
    for state in predictions[1:]:
        values = hidden(state)
        shared = {p:v for p,v in shared.items() if values.get(p,MISSING) == v}
    patches = []
    for path, val in shared.items():
        if val is None or observed(after,path) or actual.get(path,MISSING)==val:
            continue
        if original.get(path,MISSING)==val:
            # Slot indexes may shift when a card leaves. A matching old value
            # at that index is relevant only if the row itself stayed put.
            if path.startswith('hand.'):
                old, new = baseline['hand'], after['hand']
            elif '.board.' in path:
                side = int(path.split('.')[1])
                old, new = baseline['players'][side]['board'], after['players'][side]['board']
            else:
                continue
            if path not in actual or [u['id'] for u in old]==[u['id'] for u in new]:
                continue
        if path.startswith('hand.'):
            # Never import the editor's placeholder fusion material.
            h = predictions[0]['hand'][int(path.split('.')[1])]
            if 1 in h.get('materials',[]):
                continue
            if path.endswith(('.fusion','.materials','.fusion_turn')):
                prefix = path.rsplit('.',1)[0]+'.'
                if not all(prefix+k in shared for k in ('fusion','materials','fusion_turn')):
                    continue
        if path.endswith(('.spent','.attacks')):
            prefix = path.rsplit('.',1)[0]+'.'
            if any(observed(after,prefix+k) and actual.get(prefix+k)!=shared.get(prefix+k)
                   for k in ('spent','attacks')):
                continue
        patches.append(dict(path=path,value=val))
    return patches


def recover(before, after, *, nodes=120, ms=240):
    for d in (before,after):
        if (d.get('mulligan') or d.get('stop') or d.get('_sync',{}).get('mode','observed')!='observed'
            or len(d['players'])!=2 or len(d['hand'])>9 or any(len(p['board'])>5 for p in d['players'])):
            return dict(status='blocked',patches=[])
    if before['seat']!=after['seat'] or any(a['turn']!=b['turn'] for a,b in zip(before['players'],after['players'])):
        return dict(status='blocked',patches=[])
    stages = {(i,j) for i,p in enumerate(after['players']) for j,c in enumerate(p['board'])
              if 'evo' in c and ('_sync' not in after or observed(after,f'players.{i}.board.{j}.evo'))}
    target = projection(after, stages)
    if projection(before, stages)==target:
        return dict(status='unchanged',patches=[])
    start = monotonic()
    base = {k:v for k,v in before.items() if not k.startswith('_') and k!='draws'}
    initial, legal, _ = replay(base, ())
    if projection(initial, stages)!=projection(before, stages):
        return dict(status='baseline_mismatch',patches=[])
    queue = deque()
    limited = False
    tested = skipped = errors = 0
    matches, lines = [], []
    def extend(prefix, actions):
        nonlocal limited
        for a in actions:
            if a[0] in ('end','replace'):
                continue
            if len(queue)+tested>=nodes:
                limited = True
                return
            queue.append(prefix+(a,))
    extend((),legal)
    while queue:
        if (monotonic()-start)*1000>=ms:
            limited=True
            break
        line=queue.popleft()
        tested+=1
        try:
            pred, actions, _ = replay(base,line)
            if projection(pred,stages)==target:
                matches.append(pred)
                lines.append(line)
            if len(line)<2:
                extend(line,actions)
        except Unobservable:
            skipped+=1
        except (KeyError,ValueError,IndexError,TypeError,AttributeError,AssertionError,RuntimeError):
            errors+=1
    status = ('incomplete' if limited or errors else 'unobservable' if skipped and not matches
              else 'no_match' if not matches else 'partial' if skipped
              else 'unique' if len(matches)==1 else 'consensus')
    patches = consensus(matches,after,initial) if status in ('unique','consensus','partial') else []
    # A single manual choice can disambiguate visually identical lines.
    choices = []
    if status in ('consensus','partial') and 1 < len(matches) <= 3:
        for pred in matches:
            choices.append([p for p in consensus([pred],after,initial) if p not in patches])
    return dict(status=status, choices=choices, tested=tested, skipped=skipped, errors=errors,
                matches=len(matches), lines=lines[:3], patches=patches,
                elapsed_ms=round((monotonic()-start)*1000,1))
