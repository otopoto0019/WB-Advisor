"""Rebuild the Rev23 supplemental classifier from explicitly reviewed data."""
import argparse
import base64
import io
import json
import re
import subprocess
from collections import Counter, defaultdict
from pathlib import Path

import cv2
import numpy as np
import torch
from PIL import Image

from train_rev21 import ROOT, FAMILIES, REJECT, samples, train


def family(field, mode):
    m = re.fullmatch(r'(hand|own|opp)[1-9]_[0-8](?:_(cost|atk|hp|count))?', field)
    if not m:
        return field if field in FAMILIES else None
    zone, key = m.groups()
    if not key:
        return ('opening' if mode == 'opening' else 'hand') if zone == 'hand' else 'board'
    return 'hand_cost' if zone == 'hand' else 'badge_' + key


def gray(pixels):
    small = cv2.resize(pixels.astype(np.float32), (16, 18), interpolation=cv2.INTER_AREA)
    return np.floor(small/8+.5).astype(int).flatten().tolist()


def bundled():
    # Split the independent template bank by its original match identifiers.
    raw = (ROOT/'vision4_number_refs.js').read_text(encoding='utf8')
    rows = json.loads(raw.split('=', 1)[1].strip().rstrip(';'))
    names = {'cost': 'hand_cost', 'board_hp': 'badge_hp', 'board_atk': 'badge_atk'}
    groups = defaultdict(list)
    for k, n, x, source in rows:
        groups[source.split('_')[0]].append((names[k], n, gray(np.array(x).reshape(24, 20))))
    return groups['match0'], groups['match1']


def png_features(url, card):
    prefix = 'data:image/png;base64,'
    if not isinstance(url, str) or not url.startswith(prefix) or len(url) > 1600000:
        raise ValueError('invalid crop')
    with Image.open(io.BytesIO(base64.b64decode(url[len(prefix):], validate=True)), formats=['PNG']) as im:
        if min(im.size) < 5 or max(im.size) > 512:
            raise ValueError('invalid crop size')
        rgb = np.asarray(im.convert('RGB'))
    if card:
        return (cv2.resize(rgb, (8, 8), interpolation=cv2.INTER_AREA) >> 3).flatten().tolist()
    return gray(rgb @ np.array([.3, .6, .1]))


def read_export(path, rejected):
    if path.stat().st_size > 32*1024*1024:
        raise ValueError('export exceeds 32 MiB')
    data = json.loads(path.read_text(encoding='utf-8-sig'))
    if not isinstance(data, dict) or data.get('format') == 'wb-state-sync-v1' or not isinstance(data.get('records'), list):
        raise ValueError('「画面から入力」→「Rev18」→「画像付きJSONを保存」で wb-rev18-*.json を書き出してください。局面保存には修正画像が含まれません。')
    legacy = data.get('version') == 1 and data.get('purpose', '').startswith('manual recognition correction')
    if not legacy and data.get('format') != 'wb-recognition-v18':
        raise ValueError('Rev18または手動修正データを指定してください')
    out = []
    for frame in data['records']:
        for label in ([frame] if legacy else frame['labels']):
            if legacy:
                if label.get('source') != 'manual' or label.get('kind') not in ('card','number'):
                    rejected['not_manual'] += 1
                    continue
                k, n, x = label['family'], label['value'], label['feature']
            else:
                if label.get('outcome') not in ('wrong', 'missing') or not label.get('manual', not frame['all']):
                    rejected['not_manual'] += 1
                    continue
                k = family(label['id'], frame['mode'])
                n, x = label['truth'], label.get('feature23')
                if x is None and label.get('cropRect') != label.get('rect'):
                    rejected['changed_crop'] += 1
                    continue
            card = k in ('hand','opening','board')
            if not card and k not in FAMILIES:
                rejected['unsupported'] += 1
                continue
            if type(n) is not int or not (0 < n < 2**31 if card else 0 <= n < REJECT):
                rejected['range'] += 1
                continue
            if x is None:
                try:
                    x = png_features(label.get('png'), card)
                except (ValueError, OSError, Image.DecompressionBombError):
                    rejected['bad_png'] += 1
                    continue
            if (not isinstance(x, list) or len(x) != (192 if card else 288)
                    or not all(type(v) is int and 0 <= v <= (31 if card else 32) for v in x)
                    or np.std(x) < 1):
                rejected['invalid_feature'] += 1
                continue
            out.append((k, n, x))
    return out


def split(base, fit, test, rejected):
    # Drop contradictory labels and prevent a crop recurring in either partition.
    known = {tuple(x) for _, _, x in base}
    labels = defaultdict(set)
    for k, n, x in base+fit+test:
        labels[k, tuple(x)].add(n)

    def clean(rows):
        out = []
        for k, n, x in rows:
            key = tuple(x)
            if len(labels[k,key]) > 1:
                rejected['conflicting_labels'] += 1
            elif key in known:
                rejected['duplicate'] += 1
            else:
                known.add(key)
                out.append((k,n,x))
        return out
    return clean(fit), clean(test)


def weights(rows):
    model = train(rows)
    return dict(format='wb-cnn-21', samples=len(rows),
                weights=[[round(v, 7) for v in t.detach().flatten().tolist()] for t in model.parameters()])


def load(path):
    if not path.exists():
        return None
    data = json.loads(path.read_text(encoding='utf8'))
    if data.get('format') != 'wb-retrain-23':
        raise ValueError('unexpected Rev23 format')
    return data


def write(path, data):
    tmp = path.with_suffix('.json.tmp')
    tmp.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':'))+'\n', encoding='utf8')
    tmp.replace(path)


def evaluate(current, candidate, tests):
    payload = dict(current=current, candidate=candidate, tests=tests)
    result = subprocess.check_output(['node', str(ROOT/'evaluate_rev23.js')],
                                     input=json.dumps(payload).encode(), timeout=90)
    return json.loads(result)


def improved(scores):
    return (bool(scores) and not any(m['regressions'] for m in scores.values())
            and any(m['after']['correct'] > m['before']['correct'] for m in scores.values()))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--bundled', action='store_true', help='use the bundled V4 match split')
    parser.add_argument('--train', nargs='+', type=Path, help='reviewed training exports')
    parser.add_argument('--test', nargs='+', type=Path, help='different matches for validation')
    parser.add_argument('--install', action='store_true', help='activate only after validation improves')
    args = parser.parse_args()
    rejected = Counter()
    if args.bundled:
        if args.train or args.test:
            parser.error('use either --bundled or --train and --test')
        current = None
        fit, test = bundled()
        dest = ROOT/'rev23_model.json'
    else:
        if not args.train or not args.test:
            parser.error('both --train and --test are required')
        if {p.resolve() for p in args.train} & {p.resolve() for p in args.test}:
            parser.error('training and test files must be separate')
        dest = ROOT/'rev23_local.json'
        current = load(dest) or load(ROOT/'rev23_model.json')
        try:
            fit = [r for p in args.train for r in read_export(p, rejected)]
            test = [r for p in args.test for r in read_export(p, rejected)]
        except (OSError, ValueError, KeyError, TypeError, AttributeError) as exc:
            parser.error(str(exc))
    torch.set_num_threads(2)
    base = sum(samples(), [])
    prior = (current or {}).get('refs', [])
    # Do not train on the shipped regression set even if it reappears in an export.
    regression = [] if args.bundled else bundled()[1]
    fit, test = split(base+prior+regression, fit, test, rejected)
    def group(row):
        return 'numbers' if row[0] in FAMILIES else 'cards'
    tested = {group(row) for row in test}
    rejected['untested_group'] += sum(group(row) not in tested for row in fit)
    fit = [r for r in fit if group(r) in tested]
    if not fit or not test:
        parser.error(f'no independent training or validation rows: {dict(rejected)}')
    if len(fit)+len(prior)>2000 or len(test)>4000:
        parser.error('too many samples')
    refs = prior+fit
    numeric = [r for r in refs if r[0] in FAMILIES]
    candidate = dict(format='wb-retrain-23', refs=refs,
                     weights=weights(base+numeric) if any(r[0] in FAMILIES for r in fit)
                     else (current or {}).get('weights'))
    scores = evaluate(current,candidate,test)
    protection = evaluate(current, candidate, regression) if regression else {}
    accepted = improved(scores) and not any(m['regressions'] for m in protection.values())
    report = dict(source='vision4_match0_match1' if args.bundled else 'manual',
                  train=len(fit), retained=len(prior), test=len(test), excluded=dict(rejected),
                  scores=scores, regression=protection, accepted=accepted, installed=accepted and args.install)
    if not args.bundled:
        write(ROOT/'rev23_candidate.json', candidate)
    if accepted and args.install:
        write(dest, candidate)
    write(ROOT/('rev23_report.json' if args.bundled else 'rev23_local_report.json'), report)
    print(json.dumps(report, indent=2))


if __name__ == '__main__':
    main()
