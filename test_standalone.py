import json
import threading
import unittest
from urllib.request import Request, urlopen
from unittest.mock import patch
import advisor
import input_audit
from test_rev16 import start, EXP, SEPHY


class Standalone(unittest.TestCase):
    def test_deck_candidates(self):
        data = advisor.metadata([])
        self.assertEqual(set(data["decks"]), {"w_zikkentai.json", "p1.json", "p2.json"})
        self.assertEqual(data["quick"], data["decks"]["w_zikkentai.json"])
        for name, ids in data["decks"].items():
            source = json.loads((advisor.ROOT / name).read_text(encoding="utf-8-sig"))
            self.assertEqual(ids, list(dict.fromkeys(source["cards"])))

    def test_index(self):
        from vision3_card_search import Search
        self.assertTrue(Search.restore(advisor.ROOT / "vision3_orb_index.npz").refs)

    def test_inference(self):
        path = next((advisor.ROOT / "pt").glob("*.pt"))
        state = start([EXP, SEPHY])
        game, t = advisor.position(state)
        net = advisor.model(path)
        expected = advisor.score(game, t, net)
        self.assertEqual(len(expected), len(t.actions))
        self.assertAlmostEqual(sum(x[1] for x in expected), 1, places=5)
        input_audit.audit(t, net)
        with advisor.HTTPServer(("127.0.0.1", 0), advisor.Handler) as server:
            url = f"http://127.0.0.1:{server.server_port}"
            with patch.multiple(advisor, paths=[path], url=url, create=True):
                thread = threading.Thread(target=server.serve_forever, daemon=True)
                thread.start()
                try:
                    for route in ["/", "/meta", "/battle_log.js", "/rev18.js", "/rev19.js", "/rev20.js", "/rev23.js", "/rev22.js", "/rev21.js", "/rev21_weights.js", "/ocr/jpn.traineddata.gz"]:
                        with urlopen(url + route, timeout=10) as r:
                            self.assertTrue(r.read())
                    req = Request(url + "/rank", json.dumps(dict(state, model=0)).encode(),
                                  {"Content-Type": "application/json"})
                    with urlopen(req, timeout=20) as r:
                        result = json.load(r)
                    self.assertNotIn("error", result)
                    self.assertEqual(result["rows"], expected)
                finally:
                    server.shutdown()
                    thread.join()
