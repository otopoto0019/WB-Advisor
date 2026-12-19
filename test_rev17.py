"""Read the browser log export through the normal Advisor policy observation adapter."""
import json
from pathlib import Path
import subprocess
import unittest
from unittest.mock import patch
import advisor
from phase4_sync import history

class LogInput17(unittest.TestCase):
    def test_policy_observation(self):
        d=json.loads(subprocess.check_output(['node','check_rev17.js','--json'],cwd=Path(__file__).parent))
        self.assertNotIn('_phase4',d)
        self.assertEqual(d['history'],history(d['history']))
        self.assertEqual(d['_sync']['fields']['history']['status'],'confirmed')
        for p in d['players']:
            p.update(hp=20,pp=6,maxpp=6,ep=2,sep=2,hand_size=4,shadows=0,deck_size=25)
        with patch.object(advisor,'model',side_effect=AssertionError):
            for seat in [0,1]:
                d['seat']=seat
                obs=advisor.environment(d)[1].observation
                self.assertEqual(obs['opponent_last_turn_plays'],[
                    dict(card_id=10931110,played_id=10931110,form='normal',paid_pp=pp)
                    for pp in [2,0]])
                self.assertEqual(obs['self']['experiments'],5)
                self.assertEqual(obs['self']['rally'],8)

if __name__=='__main__':
    unittest.main()
