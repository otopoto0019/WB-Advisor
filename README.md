# WB Advisor Rev17 単独開発版

Rev14一式にRev15〜17を順に適用し、Advisorの動作に必要な部分を抽出しました。親プロジェクトやCUDAは不要です。WindowsのPython 3.9.13、PyTorch 2.8.0で推論を確認しました。

## 起動

展開後、advisor.py があるフォルダで実行します。既存の学習環境に必要なパッケージが揃っている場合は最後の行だけで起動できます。

```powershell
python -m pip install -r requirements.txt
python advisor.py
```

ブラウザで http://127.0.0.1:8765/ が開きます。動作確認用に I_G_3l_repo2 を1つ同梱しています。pt に自分の方策を追加すると起動時に列挙します。外部にあるモデルも指定できます。

```powershell
python advisor.py --model "D:\models\policy4000000_M_A.pt"
```

- --model は使用する重みを1つに限定します。
- --port はポート番号を変更します。--no-browser は自動表示を止めます。
- 画面共有はブラウザ側から開始します。ORB照合にはOpenCVが必要です。通常版のcv2がある場合、headless版の追加は不要です。
- ネイティブ取得は任意です。--native-backend mss には mss、dxgi には dxcam が必要です。ほかの既存設定は python advisor.py --help で確認できます。新しい起動引数はありません。

## 開発の入口

|変更したい箇所|ファイル|
|---|---|
|画面と操作|advisor.html、capture.css、capture.js|
|画面取得・認識|live_capture.js、capture_vision.js、vision*.js|
|盤面追跡・履歴|state_tracker.js、battle_log.js、phase4_history.js、rev16.py|
|API・推奨手|advisor.py の position、score、recommend|
|モデル定義・入力・重み|policy.py、action_context.py、rl_api.py|
|手順・リーサル|turn_planner.py、lethal.py|
|入力検証|input_audit.py、input_schema.py、cpu_features.py、worker_h2.py|

合法手と行動後の状態を再現するため、シミュレーター、カード効果、pool.zip、デッキ定義を残しています。画像認識の参照データとOCRも同梱しています。学習、比較実行、ベンチマーク、教師データ生成、過去の検証出力は含みません。旧版番号の付いたファイルも現行画面で使います。

元プロジェクトと自動同期しません。入力監査はソースのハッシュを含むため、policy.pyへの分離後は旧版とスキーマ識別値が異なります。旧レポートとの比較では入力値とスコアも確認してください。

## テスト

Node.js はブラウザ側のテストと test_rev17.py に必要です。通常起動には不要です。

```powershell
python -m unittest
node check_rev16.js
node check_rev17.js
```

単独版のテストはモデル推論、入力監査、ローカルHTTP配信、推奨手API、ORB索引の読み込みを含みます。実画面の認識精度は別途検証が必要です。
