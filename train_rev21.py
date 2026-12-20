"""Train and export the small CPU number classifier used by rev21.js."""
import json
from pathlib import Path

import torch
from torch import nn
from torch.nn import functional as F

ROOT = Path(__file__).resolve().parent
FAMILIES = {'hand_cost', 'badge_atk', 'badge_hp', 'badge_count', 'n1hand_size', 'n1shadows'}
FAMILIES.update(f'n{i}{key}' for i in range(2) for key in ('hp', 'pp', 'maxpp'))
REJECT = 22


def samples():
    batches = []
    for line in (ROOT / 'phase3_samples.js').read_text(encoding='utf8').splitlines():
        if line.startswith(('WBPhase3.install(', 'WBPhase3.append(')):
            data, _ = json.JSONDecoder().raw_decode(line[line.index('{'):])
            batches.append([(k, n, x) for k, n, x in data['number'] if k in FAMILIES])
    return batches[0], sum(batches[1:], [])


def tensors(rows):
    x = torch.tensor([x for _, _, x in rows], dtype=torch.float32).view(-1, 1, 18, 16)
    y = torch.tensor([n for _, n, _ in rows])
    assert y.min() >= 0 and y.max() < REJECT
    return x, y


def normalize(x):
    centered = x - x.mean((2, 3), keepdim=True)
    return centered / centered.square().mean((2, 3), keepdim=True).sqrt().clamp_min(1)


def train(rows):
    torch.manual_seed(21)
    x, y = tensors(rows)
    model = nn.Sequential(nn.Conv2d(1, 8, 3, stride=2, padding=1), nn.ReLU(),
                          nn.Conv2d(8, 16, 3, stride=2, padding=1), nn.ReLU(),
                          nn.Flatten(), nn.Linear(16*5*4, REJECT+1))
    opt = torch.optim.AdamW(model.parameters(), lr=.005)
    weights = torch.bincount(y)[y].float().rsqrt()
    for step in range(900):
        idx = torch.multinomial(weights, 96, replacement=True)
        batch = x[idx]
        # Sub-cell jitter, slight zoom and rotation in the 16 x 18 input grid.
        theta = torch.eye(2, 3).repeat(len(idx), 1, 1)
        theta += torch.randn_like(theta) * torch.tensor([[.04, .025, .052], [.025, .04, .048]])
        grid = F.affine_grid(theta, batch.shape, align_corners=False)
        batch = F.grid_sample(batch, grid, padding_mode='border', align_corners=False)
        batch += torch.randn_like(batch) * .45
        # Blank, noisy and occluded crops should not be forced into a digit class.
        neg = torch.randn_like(batch[:16])
        neg[:4] = 0
        neg[4:12] = batch[:8, :, torch.randperm(18), :]
        inputs = normalize(torch.cat([batch, neg]))
        target = torch.cat([y[idx], y.new_full((len(neg),), REJECT)])
        opt.zero_grad()
        loss = F.cross_entropy(model(inputs), target)
        loss.backward()
        opt.step()
    return model.eval()


@torch.no_grad()
def evaluate(model, fit, test):
    x, y = tensors(test)
    prob, pred = model(normalize(x)).softmax(1).max(1)
    ok = pred == y
    accepted, baseline = [], []
    for i, (k, n, a) in enumerate(test):
        distances = {}
        for key, v, b in fit:
            if k == key:
                err = (sum((u-w)**2 for u, w in zip(a, b))/288)**.5
                distances[v] = min(distances.get(v, 100), err)
        ranked = sorted((d, v) for v, d in distances.items())
        if len(ranked) >= 2 and ranked[0][0] <= 1.65 and ranked[1][0]-ranked[0][0] >= .50:
            baseline.append(i)
        if (len(ranked) >= 2 and ranked[0][0] <= 2.15 and ranked[1][0]-ranked[0][0] >= .35
                and ranked[0][1] == pred[i] and prob[i] >= .985):
            accepted.append(i)
    print('Held-out rows:', len(test), 'top-1 correct:', int(ok.sum()),
          'gated:', len(accepted), 'gated correct:', int(ok[accepted].sum()),
          'template only:', len(baseline), 'additional:', len(set(accepted)-set(baseline)))


def main():
    torch.set_num_threads(2)
    fit, extra = samples()
    # Hold back the additional reference batch before training the shipped weights.
    known = {tuple(x) for _, _, x in fit}
    test = [r for r in extra if tuple(r[2]) not in known]
    evaluate(train(fit), fit, test)
    rows = fit + extra
    model = train(rows)
    data = dict(format='wb-cnn-21', samples=len(rows),
                weights=[[round(v, 7) for v in t.detach().flatten().tolist()] for t in model.parameters()])
    text = 'const WBWeights21=' + json.dumps(data, separators=(',', ':')) + ';\n'
    text += "if(typeof module!=='undefined')module.exports=WBWeights21;\n"
    (ROOT/'rev21_weights.js').write_text(text, encoding='utf8')
    print('Exported', len(rows), 'rows,', sum(map(len, data['weights'])), 'parameters')


if __name__ == '__main__':
    main()
