"""Inventory observed unsupported IDs and opt in to replay-only card definitions."""
import csv,json
from collections import Counter
from pathlib import Path
import rl_api
from catalog import CARDS
ROOT=Path(__file__).resolve().parent
EXTRA={10102310:dict(id=10102310,cardSetNumber=1,type="スペル",name="熾天使の福音",cost=3,
                     stats=[0,0],abilities="自分のデッキから2枚を引く。",traits=[],relatedCardIds=[],
                     effectIds=[],**{"class":"ニュートラル"})}

EXTRA[10161210]=dict(id=10161210,cardSetNumber=1,type="アミュレット",name="穏やかなる教会",cost=1,
    stats=[0,0],abilities="【カウントダウン_3】 【ラストワード】2枚引く。1PPでアクトし残りカウントを1減らす。",
    traits=[],relatedCardIds=[],effectIds=[],**{"class":"ビショップ"})

for i,name,kind,cost,stats,desc in [
 (10163220,"邪教の器","アミュレット",6,[0,0],"【アクト】自身を破壊し、双方のフォロワーをすべて破壊。"),
 (10461120,"清く正しい修道女・ラムレッダ","フォロワー",2,[1,4],"進化したターンは攻撃不可。進化後は自ターン終了時、全フォロワーに2ダメージ。")]:
    EXTRA[i]=dict(id=i,cardSetNumber=int(str(i)[1:3]),type=kind,name=name,cost=cost,stats=stats,
        abilities=desc,traits=[],relatedCardIds=[],effectIds=[],**{"class":"ビショップ"})

def install():
    # Never rebuild the embedding vocabulary from the extended catalog.
    for i,c in EXTRA.items():
        if i in rl_api.VOCAB or i in CARDS and CARDS[i]!=c:
            raise ValueError("追加IDと既存定義が競合")
        import battle
        CARDS[i]=c.copy()
        battle.ENHANCES[i]=()
        if i==10163220:
            battle.amulets.RULES[i]=(0,0)
            battle.amulets.PERMANENT.add(i)
        if i==10161210:battle.amulets.RULES[i]=(3,1)

def replay_only(obj):
    if isinstance(obj,dict):return any(map(replay_only,obj.values()))
    if isinstance(obj,(tuple,list)):return any(map(replay_only,obj))
    return isinstance(obj,int) and abs(obj) in EXTRA

