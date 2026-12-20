import json
import subprocess
import unittest

import torch
from torch.nn import functional as F

from train_rev21 import ROOT, normalize, samples, tensors


class BrowserCNN(unittest.TestCase):
    def test_pytorch_parity(self):
        text = (ROOT / 'rev21_weights.js').read_text(encoding='utf8')
        model = json.JSONDecoder().raw_decode(text.split('=', 1)[1])[0]
        fit, extra = samples()
        rows = fit + extra
        self.assertEqual(model['samples'], len(rows))
        x, _ = tensors(rows)
        a, b, c, d, e, f = map(torch.tensor, model['weights'])
        x = F.conv2d(normalize(x), a.reshape(8, 1, 3, 3), b, 2, 1).relu()
        x = F.conv2d(x, c.reshape(16, 8, 3, 3), d, 2, 1).relu()
        probs, ids = F.linear(x.flatten(1), e.reshape(23, -1), f).softmax(1).max(1)
        script = """
        const net=require('./rev21').create(require('./rev21_weights'));
        const xs=JSON.parse(require('fs').readFileSync(0,'utf8'));
        console.log(JSON.stringify(xs.map(x=>net.predict(x))));
        """
        out = subprocess.check_output(['node', '-e', script], cwd=ROOT, timeout=30,
                                      input=json.dumps([r[2] for r in rows]).encode())
        predictions = json.loads(out)
        self.assertEqual([r['value'] for r in predictions], ids.tolist())
        for r, p in zip(predictions, probs.tolist()):
            self.assertAlmostEqual(r['score'], p, delta=1e-5)
