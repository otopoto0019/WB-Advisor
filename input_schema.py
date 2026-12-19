"""Input schema fingerprint, independent of model and audit code."""
import hashlib,json
from functools import lru_cache
from rl_api import ROOT,VOCAB,RESOURCES,LEGACY_RESOURCES,UNIT_FIELDS,OPS,ZONES,PLAY_FORMS

def native(x):return json.loads(json.dumps(x,ensure_ascii=False,allow_nan=False))
def digest(x):return hashlib.sha256(json.dumps(x,sort_keys=True,ensure_ascii=False,separators=(',',':'),allow_nan=False).encode()).hexdigest()
@lru_cache(maxsize=1)
def schema():
    sources={n:hashlib.sha256((ROOT/n).read_text(encoding='utf-8-sig').encode()).hexdigest() for n in ('rl_api.py','policy.py','action_context.py','cpu_features.py','worker_h2.py')}
    m=native(dict(card_data_sha256=hashlib.sha256((ROOT/'pool.zip').read_bytes()).hexdigest(),vocab=sorted(VOCAB.items(),key=lambda x:x[1]),resources=RESOURCES,legacy_resources=LEGACY_RESOURCES,unit_fields=UNIT_FIELDS,ops=OPS,zones=ZONES,forms=PLAY_FORMS,sources=sources))
    return dict(manifest=m,sha256=digest(m))
