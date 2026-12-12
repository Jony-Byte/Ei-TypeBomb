# ETB-88 Vercel Active CPU 調査

2026-12-12。コード調査の基点は `d942131d`。本番観測の対象は Vercel の
`blue8343102-8150/ei-typebomb` と `https://ei-typebomb.com`。

匿名トップは本番でキャッシュ HIT を返した。別の匿名 Chromium セッション
（08:35 UTC 頃、初回表示、クリック・スクロールなし）では、セット詳細
8 URL に対して RSC GET が計12回、`GET /api/room-list-viewer` と
`POST /api/room-mastery` が各1回発生した。観測した応答はすべて HTTP 200。
この1セッションで確認できたのはリクエスト数で、Vercel Function の実行回数や
1回あたりの CPU は応答から計測できない。

## 本番メトリクスの読み方

| 指標 | ETB-88 の記録 | 測定条件 |
| --- | --- | --- |
| Fluid Active CPU | ETB 2時間17分、全プロジェクト約3時間2分 | 過去30日。ETB は約75% |
| Functions | `/[username]/[link]` 306回・16秒、`/` 13回・6秒 | 集計期間と「秒」の内訳が未確認。割り算による1回あたりの CPU 推定は保留 |
| Functions の分布 | Active CPU P75 328 ms、CPU Throttle P75 9.5%、Cold Start 7.6% | 集計期間と対象ルート未確認 |
| Production Middleware | 約1,200回（next 約1,100、rewrite 96） | 12時間。Request Path は有料、Duration の Demo Data は集計対象外 |

Vercel Observability API は集計クエリに 400 を返した。同じプロジェクトの
Production を対象に CLI で固定12時間と直近25分を問い合わせたが、回数は
`invalid_request`、Active CPU は `payment_required` だった。期間別の推移と
ルート別の寄与率、Middleware の CPU 寄与は未確定。
Active CPU はコードが CPU を消費した時間で、Supabase や Redis の応答待ちを
含まない。DB 取得回数、wall time、CPU は別々に記録する。
[Vercel Fluid compute pricing](https://vercel.com/docs/functions/usage-and-pricing)

## 実行頻度と1回あたりの処理

| 経路 | 発火条件と頻度 | 処理・キャッシュ境界 |
| --- | --- | --- |
| [Proxy](../../frontend/proxy.ts) | ドキュメント・RSC Prefetch・API・Server Action を含む。 `/_next/static`、`/_next/image`、`/ingest`、列挙した静的ファイルを除外 | Cookie がなければ即 `next()`。Cookie がある場合は `getClaims()` で検証・必要時更新し、`/` と `/latest` のみ内部ルートに rewrite。rewrite 数は認証更新の回数を表さない |
| [トップ・一覧](../../frontend/app/(browse)/room-list-data.ts) | 匿名 HTML/RSC は ISR（1時間、更新時に無効化）。初期表示の viewer API を本番で確認 | ISR ミス時に公開フィードを Redis→Supabase で取得。認証済みフィードは `getUserDetails` と所有・保存 ID、プロフィールを取得して動的描画。エンドポイント間の認証は別リクエスト |
| [セット詳細](../../frontend/components/rooms/detail/RoomPage.tsx) | 直接訪問・遷移・公開カードの先読み。先頭2カードは Link Prefetch、他はビューポート付近または操作意図で先読み。キューは間隔を調整する | Cookie・権限で動的。metadata と page は同一引数の取得を React `cache` で共有。Redis ヒットでも現行ルートの可視性・別名を検証する。表示可能なら全単語の描画・回答形式算出と、関連セットの生成が走る |
| [関連セット](../../frontend/lib/room/related-rooms.ts) | 認可された詳細のレンダリング内で実行。Suspense で別ストリーム表示 | 毎回タグ・重みを確認。ランキングキャッシュミス時に公開候補を500行ずつ走査・採点する。順位 ID の TTL は300秒、表示の取得時にも公開条件を適用 |
| [プロフィール](../../frontend/app/(browse)/[username]/page.tsx) と [共通 Layout](../../frontend/app/layout.tsx) | プロフィール表示時。共通 Layout 自体にサーバー認証・DB呼び出しはない | プロフィール取得は React `cache` を使用。閲覧者認証後、所有者なら全可視性、他の閲覧者なら公開セットのみを100行ずつ取得。ネストした画面は必要時にクライアントの viewer provider を利用 |
| [習熟度 API](../../frontend/app/(api)/api/room-mastery/route.ts) | 一覧・詳細・関連一覧の hook が表示範囲を取得。最大24セットずつ、hook 単位の重複排除、定期ポーリングなし | 匿名は公開 item ID の取得、ブラウザで集計。認証済みは最大24,000行を500行ずつ読み、現在の items JSON と突合して集計。両方とも `private, no-store` |
| [ヘルスチェック](../../frontend/app/server-health/Client.tsx) | `/server-health` の表示時と60秒ごと、手動更新時 | ブラウザから構成済みゲームサーバーに HTTP `/health` とトランスポートの probe。トップの初期表示で動く Vercel API ではない |

## 優先順位

| 順位 | 変更 | 期待効果 | 実装コストとリスク |
| --- | --- | --- | --- |
| 1 | [ETB-89 セット一覧の先読み](https://linear.app/aoi-ihara/issue/ETB-89/セット一覧の先読み件数を絞りmorph-遷移を維持する) | 操作前の動的 RSC の件数削減。本番で無操作の発火を再現 | 小〜中。Morph と初回遷移の遅延を比較 |
| 2 | [ETB-90 習熟度 API](https://linear.app/aoi-ihara/issue/ETB-90/セット習熟度-api-の重複リクエストと取得データ量を減らす) | 同一表示中の取得重複と読み込み・シリアライズ量を削減。効果の大きさは利用者とデータ量に依存 | 中。認証分離、鮮度、匿名学習履歴を守る |
| 3 | [ETB-91 セット詳細](https://linear.app/aoi-ihara/issue/ETB-91/セット詳細の全単語描画と関連セット検索の-cpu-負荷を削減する) | 大きいセットのレンダリングとランキングミス時の CPU 削減 | 中〜大。可視性、パスワード、旧 URL、Morph の回帰確認が必要 |

公開フィードの ISR は稼働を確認できた。公開プロフィールの一覧要約やセット
詳細の公開部分はデータ単位の共有キャッシュ候補。画面全体の ISR は、公開から
非公開への切替・旧 URL・リクエストごとの権限を保てる設計と測定が揃ってから評価
する。認証済み一覧を匿名 ISR に合流させる前には、SSR の確定した viewer 状態を
クライアント取得に置き換えた場合の追加リクエストと初期表示を比較する。
Proxy の matcher 変更は経路別の発火数とセッション更新の依存を確認してから、
不要と確認できた経路に絞る。

## 改善前後の測定手順

1. 同じセット・タグ・学習データのスナップショットを使い、変更前後のコミットと
   Vercel 環境・リージョン・時刻（UTC）を記録する。匿名、認証済みの第三者、所有者を
   別々に測る。公開・限定公開・非公開とパスワード付き、旧 URL も回帰確認する。
2. Chromium の同一 viewport、ネットワーク条件でトップ、詳細、プロフィールを
   開く。新規ブラウザと同じセッションでの再訪を分ける。無操作10秒、1カードへの
   遷移、戻るを同順で各10回以上行う。キャッシュ状態と `Next-Router-Prefetch`
   などのヘッダーを記録し、詳細の RSC 件数、API 件数・バイト数、クリックから
   Morph と詳細表示までの時間を比較する。
3. 取得できる本番の Usage / Observability で、同じ曜日・時刻帯・長さの
   Production 区間を比較する。Function と Middleware の実行数、Active CPU 合計・
   P75、取得可能ならルート別集計を控える。区間のトラフィック量と構成を添え、
   `Active CPU 合計 ÷ 同一スコープの実行回数` も見る。欠損する指標は未取得と明記する。
4. ルート別 CPU が得られない場合は同じ固定データで Next production build を
   `node --cpu-prof node_modules/next/dist/bin/next start` で起動し、同じ経路を
   直列実行して終了時のプロファイルを比較する。起動直後とウォーム時、Redis／
   関連結果のキャッシュ HIT と MISS は別々に測る。ローカル CPU は関数内の比較に
   使い、Vercel 請求量の推計には使わない。

親イシュー [ETB-88](https://linear.app/aoi-ihara/issue/ETB-88)。

## 確認結果

- `npm run test:room-list --prefix frontend` と `npm run test:room-cache --prefix frontend` は計102件成功。
- `npm run test:profile-routing --prefix frontend` は17件成功。
  初回はローカル Next.js の Watchpack が `EMFILE` を報告したため、
  ファイル監視が動作する実行環境でスイート全体を再実行した。
