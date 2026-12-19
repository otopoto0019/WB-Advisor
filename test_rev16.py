"""Advisor only. Use the installed simulator through its replay adapter, no weights."""
import copy
import io
import json
import unittest
from unittest.mock import patch
import advisor
import rev16 as r

EXP,SEPHY,GENIUS=10931110,10934110,10933110

def start(ids=(),seat=0):
    players=[dict(turn=7,hp=20,pp=7,maxpp=7,ep=2,sep=2,shadows=0,deck_size=22,
                  hand_size=4,board=[],crests=[],destroyed=[],extra=False) for _ in range(2)]
    d=dict(hand=[dict(id=i,cost=None,boosts=0,atk=0,hp=0,fusion=0) for i in ids],
           seat=seat,mulligan=False,history=[],players=players,draws=[])
    return r.replay(d,())[0]

def observe(d,*actions):
    state=r.replay(d,actions)[0]
    for p,old in zip(state['players'],d['players']):
        for key in r.PLAYER:
            if key in old:p[key]=old[key]
        for u in p['board']:
            u.update(spent=False,attacks=0,fresh=False)
    for h in state['hand']:
        h.update(fusion=0,boosts=0,materials=[])
        for k in ('fusion_turn','_raw_attrs','_raw_view'):h.pop(k,None)
    return state

def values(result):
    return {p['path']:p['value'] for p in result['patches']}

class TestRev16(unittest.TestCase):
    def test_endpoint(self):
        d=start([EXP])
        a=observe(d,('play',0))
        data=json.dumps(dict(operation='recover16',before=d,after=a)).encode()
        h=object.__new__(advisor.Handler)
        h.path='/phase4';h.headers={'Content-Type':'application/json','Content-Length':str(len(data))}
        h.rfile=io.BytesIO(data);h.reply=lambda result:setattr(h,'result',result)
        with patch.object(advisor,'url','http://localhost',create=True),patch.object(advisor,'model',side_effect=AssertionError):
            h.do_POST()
        self.assertEqual(h.result['status'],'unique',h.result)
        self.assertEqual(values(h.result)['players.0.experiments'],1)
        self.assertEqual(values(h.result)['players.0.board.0.fresh'],True)

    def test_two_and_legal(self):
        for seat in [0,1]:
            d=start([EXP],seat)
            a=observe(d,('play',0),('super',0))
            original=copy.deepcopy((d,a))
            result=r.recover(d,a)
            self.assertEqual((d,a),original)
            self.assertEqual(result['status'],'unique')
            self.assertEqual(len(result['lines'][0]),2)
            self.assertTrue(values(result)['players.0.evolved'])
            self.assertTrue(values(result)['players.0.board.0.fresh'])

    def test_spent(self):
        d=start()
        d['players'][0]['board']=[dict(id=SEPHY,hp=4,atk=4,spent=False,fresh=False,evo=0)]
        a=observe(d,('attack',0,-1))
        result=r.recover(d,a)
        self.assertEqual(result['status'],'unique',result)
        u=a['players'][0]['board'][0]
        for k in ('attacks','spent'):u[k]=values(result)['players.0.board.0.'+k]
        legal=advisor.environment(a)[1].actions
        self.assertNotIn(('attack',0,-1),legal)
        self.assertIn(('super',0),legal)

    def test_ambiguous_fusion(self):
        d=start([SEPHY,EXP]);a=observe(d,('fuse',0,1))
        result=r.recover(d,a)
        self.assertEqual(result['status'],'consensus')
        self.assertEqual(result['matches'],2)
        self.assertEqual(values(result)['players.0.experiments'],1)
        self.assertNotIn('hand.0.fusion',values(result))
        fusion=next(p for line,p in zip(result['lines'],result['choices']) if line[0][0]=='fuse')
        self.assertIn(dict(path='hand.0.materials',value=[EXP]),fusion)
        self.assertIn(dict(path='hand.0.fusion',value=2),fusion)

    def test_partial(self):
        d=start([GENIUS,EXP]);a=observe(d,('play',1))
        out=r.recover(d,a)
        self.assertEqual(out['status'],'partial')
        self.assertGreater(out['skipped'],0)
        self.assertEqual(r.recover(d,a,nodes=1)['patches'],[])
        self.assertEqual(r.recover(d,a,ms=0)['status'],'incomplete')

    def test_protect(self):
        d=start([EXP]);a=observe(d,('play',0))
        a['_sync']=dict(mode='observed',fields={'players.0.experiments':dict(status='confirmed')})
        self.assertNotIn('players.0.experiments',values(r.recover(d,a)))
        self.assertEqual(r.recover(d,d)['status'],'unchanged')
        a['players'][1]['hp']=17
        self.assertEqual(r.recover(d,a)['status'],'no_match')
        a['players'][0]['turn']+=1
        self.assertEqual(r.recover(d,a)['status'],'blocked')

if __name__=='__main__':unittest.main()
