import copy
import io
import json
import unittest
from unittest.mock import patch

import advisor
from rev22 import verify
from state_sync import Z
from test_rev16 import start, EXP, SEPHY, GENIUS


def counts(*ns):
    return dict(zip(Z, ns))


def row(path, *values, ask=False):
    return dict(path=path, values=list(values), ask=ask)


class CheckReplay(unittest.TestCase):
    def test_attack(self):
        for seat in (0, 1):
            d = start(seat=seat)
            for p, atk, hp in zip(d['players'], [3, 2], [5, 3]):
                p['board'] = [dict(id=SEPHY, hp=hp, atk=atk, spent=False, fresh=False, evo=0)]
            original = copy.deepcopy(d)
            r = verify(d, [7, 7], counts(0, 1, 0), [
                row('players.0.board.0.id', SEPHY), row('players.0.board.0.hp', 3, 8, ask=True)], 1)
            self.assertEqual(r['status'], 'unique')
            self.assertEqual(r['suggestions'], [dict(path='players.0.board.0.hp', value=3)])
            self.assertEqual(d, original)

    def test_endpoint(self):
        d = start([EXP])
        payload = dict(operation='verify22', before=d, counts=counts(0, 1, 0), turns=[7, 7], steps=2,
                       rows=[row('players.0.pp', 5), row('players.0.sep', 1),
                             row('players.0.board.0.id', EXP, SEPHY, ask=True)])
        data = json.dumps(payload).encode()
        h = object.__new__(advisor.Handler)
        h.path = '/phase4'
        h.headers = {'Content-Type': 'application/json', 'Content-Length': str(len(data))}
        h.rfile = io.BytesIO(data)
        h.reply = lambda result: setattr(h, 'result', result)
        with patch.object(advisor, 'url', 'http://localhost', create=True), patch.object(advisor, 'model', side_effect=AssertionError):
            h.do_POST()
        self.assertEqual(h.result['status'], 'unique', h.result)
        self.assertEqual(h.result['suggestions'][0]['value'], EXP)

    def test_no_guess(self):
        args = ([7, 7], counts(1, 1, 0), [row('players.0.pp', 5), row('players.0.board.0.id', ask=True)])
        for opts in ({'nodes': 1}, {'ms': 0}, {}):
            r = verify(start([GENIUS, EXP]), *args, **opts)
            self.assertEqual(r['status'], 'incomplete', r)
            self.assertFalse(r['suggestions'])
        r = verify(start([EXP]), [7, 7], counts(0, 1, 0), [row('players.0.pp', 3)], 1)
        self.assertEqual(r['status'], 'no_match')
        self.assertIn('players.0.pp', r['nearest'])

    def test_consensus(self):
        r = verify(start([EXP]), [7, 7], counts(0, 1, 0), [
            row('players.0.pp', 5), row('players.0.board.0.id', EXP, SEPHY, ask=True),
            row('players.0.ep', ask=True)])
        self.assertEqual(r['status'], 'consensus')
        self.assertEqual(r['suggestions'], [dict(path='players.0.board.0.id', value=EXP)])
        self.assertEqual(r['alternatives'][1]['values'], [1, 2])

    def test_guards(self):
        d = start([EXP])
        rows = [row('players.0.pp', 7)]
        self.assertEqual(verify(d, [6, 7], counts(1, 0, 0), rows)['status'], 'blocked')
        self.assertEqual(verify(d, [7, 7], counts(1, 0, 0), [row('hand.0.id', ask=True)])['status'], 'insufficient')
        for bad in [rows*2, [row('hand.1.id', EXP)], [row('players.0.pp', 999)], [row('_deck', EXP)]]:
            with self.assertRaises(ValueError):
                verify(d, [7, 7], counts(1, 0, 0), bad)
        d['mulligan'] = True
        self.assertEqual(verify(d, [7, 7], counts(1, 0, 0), rows)['status'], 'blocked')
