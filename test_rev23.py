import base64
import io
import json
import tempfile
import unittest
from collections import Counter
from pathlib import Path
from unittest.mock import patch

from PIL import Image
import advisor
import train_rev23 as r


class Retraining(unittest.TestCase):
    def test_export(self):
        feature = [3, 20]*144
        label = dict(id='hand1_0_cost', truth=3, manual=True, feature23=feature, outcome='wrong')
        labels = [label, dict(label, manual=False), dict(label, truth=22), dict(label, outcome='correct')]
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder)/'training.json'
            path.write_text('{"format":"wb-state-sync-v1","state":{}}')
            with self.assertRaisesRegex(ValueError, 'wb-rev18'):
                r.read_export(path, Counter())
            path.write_text(json.dumps(dict(format='wb-recognition-v18',
                records=[dict(mode='battle', all=True, labels=labels)])))
            skips = Counter()
            self.assertEqual(r.read_export(path, skips), [('hand_cost',3,feature)])
            self.assertEqual(skips, {'not_manual':2,'range':1})
            card = [3, 22]*96
            path.write_text(json.dumps(dict(version=1, purpose='manual recognition correction candidates',
                records=[dict(source='manual', kind='card', family='board', value=7, feature=card)])))
            self.assertEqual(r.read_export(path, skips), [('board',7,card)])

    def test_png(self):
        buf = io.BytesIO()
        im = Image.new('RGB',(40,40),'black')
        im.paste('white',(0,0,20,40))
        im.save(buf,'PNG')
        url = 'data:image/png;base64,' + base64.b64encode(buf.getvalue()).decode()
        self.assertEqual(set(r.png_features(url, False)), {0,32})
        self.assertEqual(len(r.png_features(url, True)),192)
        with self.assertRaises(ValueError):
            r.png_features('data:image/png;base64,@@@',False)

    def test_partition(self):
        a,b,c,d=[('hand_cost',1,[v]*288) for v in range(4)]
        skip=Counter()
        self.assertEqual(r.split([a],[a,b,c],[b,('hand_cost',2,c[2]),d],skip),([b],[d]))
        self.assertEqual(skip,{'duplicate':2,'conflicting_labels':2})

    def test_shipped(self):
        data=r.load(r.ROOT/'rev23_model.json')
        fit,test=r.bundled()
        self.assertEqual(data['weights']['samples'],len(fit)+len(sum(r.samples(),[])))
        self.assertEqual(data['refs'],[list(x) for x in fit])
        actual=r.evaluate(None,data,test)
        expected=json.loads((r.ROOT/'rev23_report.json').read_text())
        self.assertEqual(actual,expected['scores'])
        self.assertTrue(r.improved(actual))
        self.assertFalse(r.improved(r.evaluate(data,data,test)))
        actual['numbers']['regressions']=1
        self.assertFalse(r.improved(actual))

    def test_card_templates(self):
        a=[2,20]*96
        b=[24,3]*96
        candidate=dict(format='wb-retrain-23',weights=None,refs=[['hand',7,a],['hand',8,b]])
        test=[['hand',7,[3,20]*96],['hand',8,[24,2]*96],['board',7,a]]
        result=r.evaluate(None,candidate,test)
        self.assertEqual(result['cards']['after'],dict(correct=2,wrong=0,missing=1))

    def test_local_precedence(self):
        with tempfile.TemporaryDirectory() as folder, patch.object(advisor,'ROOT',Path(folder)):
            data={'format':'wb-retrain-23'}
            r.write(Path(folder)/'rev23_model.json',data)
            local=Path(folder)/'rev23_local.json'
            local.write_text('broken')
            self.assertFalse(advisor.supplemental_model()['local'])
            r.write(local,data)
            self.assertTrue(advisor.supplemental_model()['local'])
