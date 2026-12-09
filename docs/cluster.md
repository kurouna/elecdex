# CLUSTER ペイン 設計

1 枚で済むダッシュボード。車の計器盤のように、システム・ネットワーク・デスクの状態を 1 つのペインに
まとめ、利用者が並べ方に悩まなくて済むようにする。大きさに合わせて組み替わり、値は壁時計の秒にそろって
動く。ペインと cockpit プリセットは実装済み（2026-10-10）。要約は architecture.md §5.20。

見た目の合意はモック（Artifact「elecdex CLUSTER」第 6 版）で取った。モックの数値は作り物で、
描き方（SVG と CSS トランジション）は実装と違う（§5）。

## 0. 決定の記録

| 日付 | 決定 | 経緯 |
|------|------|------|
| 2026-10-10 | 1 枚のペインで計器盤のように見せる。名前は CLUSTER | 利用者の案 |
| 2026-10-10 | main がすでに出している情報だけで描く。main・preload・ほかのペインには手を入れない | 利用者の指定（疎結合） |
| 2026-10-10 | アナログのダイヤル案（REV 1・2）と BRACKET・TAPE 案をやめ、LANES 案にする | 利用者の選択 |
| 2026-10-10 | 数字の見せ方は 1 種類（ラベル・数字と単位・2 px のメーター・注記）。枠で囲った数字は使わない | 利用者の指摘（UPTIME だけ枠付きだった） |
| 2026-10-10 | 値は 1 秒に 1 回。その間は動きでつなぐが、続く動きは 10 fps ループに乗せ、例外にしない | 利用者の指定 |
| 2026-10-10 | 最上段に警告灯を 1 行、その下に時計と曜日入りの日付。時計の桁は固定幅で、時刻が変わっても警告灯は動かない。日付はレーンの数字と同じ大きさ | 利用者の指定 |
| 2026-10-10 | レーンの順は CPU・MEMORY・DISK I/O・NETWORK RX・NETWORK TX・PING | 利用者の指定 |
| 2026-10-10 | 余裕があるときは CPU の下にコアごとの「今」の負荷を出す（履歴なし） | 利用者の指定 |
| 2026-10-10 | 値は届いたその場で描く（遅れは次のフレームまで）。秒の境目に合わせて待たず、StreamChart の 2 秒遅れにも合わせない。レーンは流し続けず、値が届くたびに 1 本ぶん詰める | 利用者の指定（2 秒の遅れは長い） |
| 2026-10-10 | 当てはまらない警告灯は出さない。地震の通知がオフなら QUAKE を、電池の無い機械では BATT を、行から外す | 利用者の指定 |
| 2026-10-10 | 設定項目は持たない | 利用者の指定 |
| 2026-10-10 | プリセットは実装の最後に足す。CLUSTER の右と下（または右か下）にターミナル | 利用者の案 |
| 2026-10-10 | 名前はペインが `cluster`（見出し CLUSTER、ピッカーは cluster dashboard）、プリセットが `cockpit` | 利用者の選択 |
| 2026-10-10 | cockpit プリセットだけはシステム列を持たない例外にする。CLUSTER が左上、その右と下にターミナル | 利用者の選択（中身がシステム列と重なるため） |
| 2026-10-18 | cockpit の右列を、上下 2 段のシェルから world view（上）と Wi-Fi（下）に変える。CLUSTER の下のシェルは残す | 利用者の指定 |
| 2026-10-18 | cockpit の右列を、world view と Wi-Fi から Wi-Fi（上）と ETHERNET（下）に変える | 利用者の指定 |
| 2026-10-10 | レーンとコアの棒はアニメーションしない。値が届いたら棒を 1 本足して描き直すだけ。右端へ滑り込む先頭の点の動きもやめる（最新の値の点そのものは描く。§5、2026-10-14 に利用者が確認） | 利用者の指定（2 コマで詰める動きが変に見えた） |
| 2026-10-10 | レーンは棒でなく塗りのある折れ線（CPU ペインと同じ描き方）。CPU・メモリ・ディスク I/O は 0〜100%、ネットワーク（RX と TX で共通）と PING は直近 1 分の最大に合わせた切りのよい目盛りで、上端をレーンに書く。対数目盛りはやめる | 利用者の指摘（PING とネットワークの棒が低すぎて見えない） |
| 2026-10-10 | 時計・スロットとレーンのあいだに「仕様の行」を置く。standard のシステム列と network status と同じ TYPE・OS・MANUFACTURER・MODEL・CHASSIS・CPU（コアとスレッド）・INTERFACE・IPV4。ホスト名は出さない。wide は 1 行、medium は 4 列×2 行、narrow は最後に 2 列。高さが余るときだけ出し、段を下げない | 利用者の提案（cockpit ではシステム列が無く、機械が何かが見えない） |
| 2026-10-10 | IP アドレスはスロットへ（ADDRESS、注記にインターフェース）、AWAKE は仕様の行へ。スロットは機械が自分で変わる値、仕様の行は機械が何かと利用者の設定 | 利用者の提案 |
| 2026-10-10 | 超えたときのグラフは CPU ペインと同じにする。折れ線は色を変えず（点も打たない）、コアの棒は 85% 以上で黄から赤のグラデーション。超えたことは数字・警告灯・メッセージが言う。帯で示す案、点に色を付ける案、色をアクセントに寄せる案は退けた | 利用者の指摘（点の黄・赤が野暮ったい） |
| 2026-10-10 | 仕様の行から TYPE を外す（OS が同じことを言う） | 利用者の決定 |
| 2026-10-10 | 既定のレイアウトには入れない。ピッカー（cluster dashboard）か cockpit プリセットから出す | 利用者の決定 |
| 2026-10-10 | CPU 温度、CPU クロック、外気温、Docker・git の警告灯は入れない | 温度は Windows で常に null、クロックは Windows で実クロックで動かない見込み（未確認）、天気は地点の設定が要り、Docker と git は他ペインの領分 |
| 2026-10-17 | GPU のレーンを MEMORY の下に入れる（7 本）。GPU が読めない機械ではレーンを出さない | 利用者の決定（issue 22） |
| 2026-10-17 | スロットに MEMORY と VRAM を足して 10 個にし、wide では 5 列 × 2 行に並べる（MEMORY・VRAM・SWAP・DISK・CONNECTIONS / TOP PROCESS・POWER・UPTIME・LINK・ADDRESS）。VRAM は GPU が読める機械だけ | 利用者の決定 |
| 2026-10-17 | 警告灯に VRAM を足す（MEM の次、90% で注意・97% で危険、10 秒続いたら）。GPU の負荷には灯を付けない | 利用者の決定（GPU 100% はゲームや LLM では正常。VRAM があふれると共有メモリに落ちて遅くなる） |

## 1. 目的と非目的

**目的**

- これ 1 枚で「今この機械はどうか」が分かる。いちばん重い異常は言葉で出る
- 置き場所を選ばない。全画面から細い柱まで、どの大きさでも崩れずに読める
- 値は届いたその場で変わり、計器らしい短い動きで「生きている」と分かる

**非目的**

- 既存のシステム系ペイン（cpu・memory・throughput など）を置き換えない。並べたい人は並べられる
- 詳しい調査（プロセス一覧、接続先の一覧、ディスクごとの内訳）はしない。それは詳細カードと各ペインの役目
- 設定項目を増やさない。最初は並び・閾値・表示するレーンを固定にする（§9）

## 2. 画面構成

上から順に:

1. **警告灯の行**: `LINK PING CPU MEM VRAM DISK BATT AWAKE QUAKE` の 9 語と、その右のメッセージ行。VRAM は GPU が読める機械だけ。
   - 点いた灯のうちいちばん重いものをメッセージ行が言葉で言い、ほかにもあれば `+N MORE` と添える
   - メッセージ行の詳細カードは点いている全部を並べる
2. **時計と日付**: 時計（`--step-4`）と、曜日入りの日付（`--step-2`、レーンの数字と同じ）。注記は ISO 週番号と UTC オフセット。
3. **レーン**: CPU、（コアの行）、MEMORY、GPU（読める機械だけ）、DISK I/O、NETWORK ▼ RX、NETWORK ▲ TX、PING。各レーンは次の 3 つでできている。
   - 左: ラベルと数字。数字は右寄せで、いちばん広い値の幅を取るので単位が動かない
   - 中: 60 秒の棒の履歴
   - 右: 60 秒のピークと平均
4. **コアの行**（余裕があるときだけ）: 論理コアごとの今の負荷を 1 本ずつ。4 本おきにコア番号。右に「いちばん忙しいコア」と「85% 以上のコアの数」。
5. **時間軸**（wide だけ）: `−60 s · −45 · −30 · −15 · NOW`。
6. **スロット**: MEMORY（使用量 / 総量）、VRAM（GPU 自身のメモリ、読める機械だけ）、SWAP、DISK（いちばん埋まっている固定ボリューム）、CONNECTIONS（PEERS）、TOP PROCESS、POWER、UPTIME、LINK ▼ TOTAL、ADDRESS（IPv4、注記にインターフェース）。
7. **仕様の行**（時計・スロットの段とレーンのあいだ。narrow では最後）: OS・MANUFACTURER・MODEL・CHASSIS・CPU・GPU（読める機械だけ）・AWAKE（利用者の設定）。値は動かないので一段控えめに描く。切れた値はカードで全部見せる。読むのは `os.info`・`hardware.system`・`cpu.info`（起動中に 1 回だけ集めるソース）と `net.interface`。ホスト名は出さない

### 2.1 段（tier）

ペイン自身の大きさ（`ResizeObserver` の entry）から、レイアウトが必要とする高さで選ぶ。
判断は純粋関数 `clusterTier(w, h)`（§4）。

| 段 | 条件（目安） | 並べ方 |
|----|------|--------|
| wide | 幅 1040 以上、高さ 470 以上（GPU のレーンがあればレーン 1 本ぶん高く） | 時計の上に日付を積み、右にスロット 5×2。レーンは 1 列、高さ 40–72 px、時間軸あり |
| medium | 幅 560 以上で、全部が入る高さ | 時計と日付を横に、スロットは下に。ピークと平均はカードへ |
| short | 幅 560 以上、高さ 200 以上 | 時計を一段小さく。レーンは 2 列 3 行（GPU があれば 4 行）、スロットなし |
| compact | 幅 460 以上、高さ 350 以上 | レーンは 1 列で 34 px から。スロットなし |
| narrow | それ以外 | 縦に積んでスクロール。警告灯は折り返す |

- **コアの行**: wide では高さ 600 以上（GPU のレーンがあれば 646 以上）、medium ではレーンとコアの行（レーン 2 行の高さ）が入るときだけ出す
- **レーンとスロットの数**: 段の判定はペインの形、レーンとスロットの数を受け取る（`clusterTier(w, h, prev, { lanes, slots })`、GPU がなければ `CLUSTER_BASE` の 6 本と 9 個）。GPU のレーンが加わると、どの段も 1 本ぶんの高さを多く求める
- **スロットの行数**: medium はスロットを幅 592 以上で 1 行に 4 つ、それより狭いと 3 つ並べる。4 つなら 10 個でも 3 行になる。8 個のときより medium に要る高さが 1 行ぶん増えた（2026-10-17）。GPU がなければ 9 個で数える（レビューで見つかった：いつも 10 個で数えていたので、1 行に 3 つの幅では GPU のない機械にも 4 行目を求め、short に落としていた）。9:16 の紹介デモ（720×1280 を 0.75 倍）の CLUSTER は、GPU があると medium から short になる
- **大きさはデザインのピクセルで測る**: 文字は rem で、ルートの文字の大きさは窓の高さに比例する（reset.css の 1.48vh）。段の数字は 1080 の高さ（ルート 16 px）での CSS ピクセルで、ペインの大きさは `designSize` で 16 / ルートの文字の大きさ倍してから比べる。CSS ピクセルのまま比べていたときは、9:16 の紹介デモ（720×1280）で文字が 1.2 倍になり、medium のスロットがレーンに重なった（2026-10-10、e2e で確認）
- **境目のちらつき防止**: 段は数 px のヒステリシスで選ぶ。ドラッグ中に行き来しないため
- **確認したサイズ**: 1180×620、600×660、600×300、1180×260、360×700、700×420、480×500、1600×900

## 3. データ

すべて既存の仕組みから読む。新しい IPC、metrics のソース、main のサービスは作らない（GPU の `gpu.usage` は GPU ペインと共通のソースで、CLUSTER のために作ったものではない）。

| 表示 | ソース | 周期 | 後ろのタブで |
|------|--------|------|--------------|
| CPU レーン、コアの行 | `cpu.load`（`total`、`cores`） | 1 s | 取り続ける |
| MEMORY（レーンとスロット） | `mem.usage` | 1 s | 取り続ける |
| GPU レーン、VRAM のスロットと灯、仕様の行の GPU | `gpu.usage`（`load`、`vramUsed`、`vramTotal`、`name`。`name` が null なら GPU を出さない） | 1 s | 取り続ける |
| NETWORK RX / TX、LINK TOTAL | `net.throughput`（`rxSec`、`txSec`、`rxTotal`、`txTotal`、`iface`） | 1 s | 取り続ける |
| DISK I/O | `disk.io`（`busy`、`readSec`、`writeSec`） | 2 s | 離す |
| PING | `net.ping`（`ms`、`host`） | 5 s | 離す |
| LINK 灯 | `net.interface`（`state`、`iface`） | Windows 5 s、ほか 30 s | 離す |
| SWAP | `mem.swap` | 10 s | 離す |
| DISK | `disk.volumes` | 30 s | 離す |
| CONNECTIONS | `net.connections`（`total` は通信先の公開アドレスの数、`countries`） | 5 s | 離す |
| TOP PROCESS | `proc.list`（`all`、`top`） | Windows 5 s、ほか 3 s | 離す |
| POWER、BATT 灯 | `power.battery`（注記に `remainingSeconds` の残り時間。狭いときは落とす） | 30 s | 離す |
| POWER のカードの健康・サイクル・充電回数など | `power.report`（BATTERY ペインと同じ。**カードを開いている間だけ** retain する。docs/battery.md §14） | 10 min | — |
| UPTIME | `os.uptime` を最後の値から毎秒進める | 5 s | 離す |
| 仕様の行 | `os.info`、`hardware.system`、`cpu.info`（起動中に 1 回だけ集める）、`net.interface` | 1 回 | 取り続ける（1 回だけのものは持っていても無料） |
| QUAKE 灯を出すか | 設定（`settings.quakes.notify`） | 変化時 | — |
| AWAKE、AWAKE 灯 | `awake` ストア（stores/awake.svelte.ts、App が `init` 済み） | 変化時 | — |
| QUAKE 灯 | `window.elecdex.quakes.observe`（地球儀ペインと同じ。何も始めない） | 変化時 | — |

- **購読の仕組み**: `metrics` に宣言し、PaneHost に retain してもらう。参照カウントなので、同じソースを読むほかのペインがあっても poll は 1 回で済む
- **`keepWhileHidden`**: 履歴を描く 1 秒のソース 4 つ（`cpu.load`、`mem.usage`、`gpu.usage`、`net.throughput`）と、1 回だけ集める 3 つ（仕様の行）
- **見えていない間の空白**: DISK I/O と PING の見えていなかった時間は、空白として描く
- **ペイン状態**: 持たない。選べることが無いため（§9 で足すなら `widgetState.patch` だけで）
- **`net.sockets`・`net.wifi`・`net.ethernet` は読まない**: 私的なソースなので。LINK の灯と総量は OS のインターフェースの合計で、Wi-Fi か有線かを分けない
- **プラグイン API との関係**: 変わらない

### 3.1 値が無いとき

- **電池が無い機械**（`hasBattery` が false）: POWER は `AC · NO BATTERY`。BATT 灯は行に出さない
- **QUAKE 灯**: 地震の通知（`settings.quakes.notify`）がオンのときだけ行に出す。ページは設定を読めるので、main には何も足さない。オンのときは `quakes.observe` の告知（`announced`）で点ける。消灯で「異常なし」と読ませないよう、オフの人には灯そのものを見せない
- **`disk.io` の `busy` が null**（macOS など）: DISK I/O レーンは読めないことを表示し、灯を判定しない
- **応答の無い PING**: `ms` が null なら危険。棒はレーンいっぱいの赤。応答の無い秒（5 秒周期の間）は棒を立てない

## 4. 判定（`src/shared/cluster.ts`、純粋）

ページにも DOM にも依らず、単体テストで押さえる。

- **`level(source, value)`**: なし・注意・危険を返す。数字・棒・コア・警告灯・メッセージがすべてこれに従う
  - CPU と MEMORY: 85% で注意、95% で危険
  - VRAM: 90% で注意、97% で危険。GPU の負荷は判定しない（2026-10-17）
  - DISK（ボリューム）: 90% で注意、95% で危険
  - DISK I/O: 90% で注意
  - PING: 150 ms で注意、応答なしで危険
  - 電池: 放電中に 20% で注意、10% で危険
- **`lamps(readings, history)`**: 警告灯ごとに、なし・情報・注意・危険・空き枠のどれかを返す
  - 灯が点くのは、同じ段階が 10 秒続いたときだけ。PING は応答 2 回ぶんで、数えるのは直近 15 秒の応答だけ（隠れていた間の古い失敗で戻った直後に点かないように。利用者の決定 2026-10-14）。下回ればすぐ消える（境目を行き来する CPU で点滅するのは仕様、同日）
  - LINK は `state` が down なら即座に点ける
- **`message(lamps)`**: いちばん重い灯の文と、ほかの灯の数。重さが同じなら警告灯の並び順で決める
- **`clusterTier(w, h, prev, { lanes, slots })`**: §2.1 の段。ヒステリシスつき。`clusterLanes(gpu)` と `clusterSlots(gpu)` が GPU の有無で出すレーンとスロットを決める
- **`coresRow(tier, w, h)`**: コアの行を出すかどうか
- **`laneScale(history, lane)`、`scaleLabel`、`niceCeiling`**: レーンの目盛りの上端とその書き方
- **`formatRate`**: 1000 Mbps を超えたら Gbps に切り替える
- **`groupCores(cores, max = 32)`**: 32 本を超えるコアは隣どうしをまとめ、束の最大を描く
- **カードの行**（`widgets/cluster/cluster-cards.ts`、純粋）: 行に無いことだけを返す（§7）。テストは cluster-view.test.ts

## 5. 描画と動き

- **値は届いたその場で**: metrics ストアは届いた値を次のフレーム（最大 0.1 秒）で反映する。CLUSTER はそれをそのまま描き、秒の境目まで待たない。時計だけは `onBoundary(1000)` で秒の境目に変わる
- **レーンは 2D canvas の折れ線**: 塗りは lib/area-fill.ts（CPU ペインと同じ）。値が届いたときだけ描く
  - **目盛り**: `laneScale`。ネットワークは RX と TX の大きいほうのピーク（下限 0.1 Mbps）、PING は自分のピーク（下限 20 ms）を、1・2・5 の切りのよい値に切り上げる
  - **線のつなぎ方**: 6 秒までの欠け（PING は 5 秒ごと、ディスク I/O は 2 秒ごと）はつなぎ、それより長い欠け（見えていなかった間）では切る
  - **印**: 最新の値にだけ点。超えた値でも線の色は変えない（CPU ペインと同じ）。応答の無い PING は高さいっぱいの赤い縦線
  - **コアの行**: DOM の棒で、これも動かさない
  - 時間の刻みは `cpu.load` の届いた時刻。1 秒のソース（`cpu.load`・`mem.usage`・`gpu.usage`・`net.throughput`）は collector が同じタイマーで集めるので、同時に届く
  - DISK I/O と PING は、届いた秒の棒に入れる。届かない秒は空ける
  - 値が届くたびに、新しい棒を右端に足して描き直す。アニメーションはしない（2026-10-10、利用者の指定。2 コマで詰める動きは変に見えた）。次の値までは描かない
  - 見えていない間（`seen` でない）は描かない
  - テーマの色は `appearance.revision` で読み直す
  - GPU のコンテキストは取らない（2D）
- **一回きりの動きは CSS**:
  - 数字の転がり: 既存の `Digits.svelte` と `fx-digit`
  - 細いメーターの伸び縮み（`transform: scaleX`）
  - 警告灯の点灯と消灯: 2 層を透明度でクロスフェード
  - メッセージの入れ替え
  - どれも `--motion-scale` に従う
- **続く動きは `lib/pulse` に合わせる**: 危険の灯の明滅と 1 s の点。`--ambient-play-state` で止まる
- **動きを減らす設定**: 時間の動きは止まり、1 秒ごとの書き換えだけになる
- **StreamChart との違い**: StreamChart は流し続けるために `chartTick`（5 Hz）と `CHART_DELAY_MS`（2 秒遅れ）を使う。CLUSTER は流し続けないので、どちらも要らない
- **AMBER テーマ**: 注意の黄が地色に近いので、色だけに頼らない
  - 数字のラベルに ▲（注意）と ◆（危険）を付ける
  - canvas の注意・危険の棒には頭に印を付ける
- **負荷**（測定、2026-10-10、Windows 11、1920×1080、各 20 秒）:
  - CLUSTER を全画面に 1 枚: 1 コアの 10〜15%（棒で 15.0%、折れ線で 10.3%。塗りを lib/area-fill.ts の帯ごとのグラデーションにすると 35%）
  - 時計だけ: 5.7%
  - CPU・メモリ・通信量・ディスクの 4 ペインと時計: 24.1%
  - cluster.spec.ts のアイドル予算テストが、全画面 1 枚の上限を押さえる

## 6. モジュール構成と既存コードへの変更

**新しく作るもの**

- `src/shared/cluster.ts`: §4 の純粋関数と閾値
- `src/renderer/widgets/cluster/ClusterWidget.svelte`: 購読した値の読み取り、秒の境目での確定、段の選択、各部品の配置
- `src/renderer/widgets/cluster/LaneChart.svelte`: レーン 1 本の canvas。大きさと色は観測のたび、描くのはサンプルのたびに 1 回（同じ秒と同じ面なら描かない）
- `src/renderer/widgets/cluster/CoreBars.svelte`: コアの棒
- `src/renderer/widgets/cluster/Figure.svelte`: 数字の見せ方の 1 種類。中で `Digits` を使う
- `src/renderer/widgets/cluster/Spec.svelte`: 機械の仕様の行
- `src/renderer/widgets/cluster/cluster-view.ts`: 数字・スロット・時計の見せ方（純粋）
- `src/renderer/widgets/cluster/Lamps.svelte`: 警告灯とメッセージ行。赤い灯は見えている間だけパルスを持つ
- `src/renderer/widgets/cluster/cluster-cards.ts`: カードの行（純粋）
- `tests/unit/cluster.test.ts`、`tests/unit/cluster-view.test.ts`、`tests/component/cluster-lamps.test.ts`、`tests/e2e/cluster.spec.ts`

**既存に足すもの**（どれも一覧に 1 行ずつ）

- `src/renderer/widgets/builtins.ts`: `registerBuiltin` を 1 つ（`id: 'cluster'`、`title: 'cluster'`、`pickerTitle: 'cluster dashboard'`）
  - `metrics` には §3 のソースを宣言する
  - `keepWhileHidden` は §3 の 7 つ（1 秒のソース 4 つと、1 回だけ集める 3 つ）
  - `zoom: 'full'`、`popup: true`
  - `minSize` は narrow の最小、たとえば `{ w: 260, h: 200 }`
- `tests/e2e/contracts/panes.ts` の表に `cluster` の行（見えている間に読むソースと、裏でも保つソース）。e2e-contracts.test.ts が registry と突き合わせる
- `tests/unit/detail-cards.test.ts`（またはカード一覧のテスト）にカードを足す
- `docs/architecture.md` §5.20、README 3 か国語のペイン一覧（実装時）

**触らないもの**

- main、preload、`api.ts`、collector、`shared/metrics.ts`、レイアウトのストアとプリセット、ほかのウィジェット

**疎結合にする方法**

- ウィジェットが読むのは既存のストア 2 つ（`metrics`、`awake`）と、公開 API 1 つ（`quakes.observe`）だけ
- 判定は `shared/cluster.ts` に閉じ、ページの部品は描くことだけをする
- 既存のチャート部品（StreamChart）は時間の扱いが違うので使わず、共有するのは `onBoundary`、`Digits`、`HoverCard` だけ

### 6.1 cockpit プリセット

- **並び**: CLUSTER を左上（幅 7 割、高さ 7.5 割。仕様の行が入って 7 割から広げた）に置き、その下にシェル、右に高さいっぱいの上下 2 段で Wi-Fi と ETHERNET（2026-10-18、利用者の指定。それまではシェル 2 つ、その後 world view と Wi-Fi）
  - README のスクリーンショット（1600×900）でも CLUSTER が wide の段でコアの行まで出る大きさにする（単体テストが `clusterTier` で確かめる）
  - 各ペインの `minSize` は守る
- **システム列の例外**: このプリセットだけシステム列を持たない（2026-10-10、利用者の選択）
  - layout-presets.ts の決まりの文と単体テストに、例外を 1 つだけ明記する
  - ほかのプリセットの決まりは変えない
- **.claude/rules/panes-layout.md（プリセットの決まり）の手順どおりに足すもの**:
  - `LAYOUT_PRESET_IDS` の ai の後、retro の前（8 番目。プリセットのキーは Ctrl+Shift+F8、初回起動の番号のキーは Ctrl+Shift+8。retro は最後で F9 と 9。2026-10-10、利用者の指定）
  - keybindings.ts と Workspace.svelte
  - LAYOUTS ダイアログの幅
  - layout-presets.spec.ts の `PRESETS`
  - README 3 か国語のスクリーンショットと数
- **既存の利用者**: 新しいプリセットは初回起動だけに与えるので、既存の保存レイアウトの一覧には足されない（2026-09-24 の決定）。LAYOUTS ダイアログから選べる

## 7. 詳細カード

HoverCard（`cardPlacement`、`anchorOf`、`HoverRest`）で開く。

- **出すもの**: 行に無いことだけ。テキストとしてだけ描く（プロセス名は他人の文字列なので）
- **キーボード**: 数字はフォーカスでき、フォーカスでカードが開く
- **ピークと平均**: medium・short・compact・narrow では行に無いので、レーンのカードに入れる

| 対象 | カードに出すもの |
|------|------------------|
| CPU | 忙しいコア上位、上位 3 プロセス |
| コアの行 | 忙しいコア上位 4、静かなコア 2 |
| MEMORY（レーン） | 使用・空き、スワップの容量 |
| GPU | アダプタの名前、エンジンの種類ごとの負荷、灯がない理由 |
| DISK I/O | 読み・書きの速さ |
| NETWORK | インターフェース名（`iface` をそのまま）、目盛りの決め方 |
| PING | 先のホスト（`host`）と、5 秒に 1 回であること |
| MEMORY（スロット） | 空き、60 秒のピーク |
| VRAM | アダプタの名前、共有メモリの使用量 |
| DISK | 全ボリューム |
| CONNECTIONS | 国別の上位 |
| TOP PROCESS | 上位 3 |
| UPTIME | 起動した日時 |
| LINK | インターフェース名と状態 |
| メッセージ行 | 点いている灯の全文 |

## 8. テスト

- **単体**（`cluster.test.ts`）:
  - 閾値の境目
  - 10 秒続いたときだけ灯が点くこと
  - 空き枠の条件（電池なし、地震を追っていない、busy が null）
  - メッセージの優先順位と `+N`
  - 段とヒステリシス、コアの行の条件
  - 目盛りの上端（切りのよい値、RX と TX で共通）、Gbps への切り替え、コアの束ね
- **カード**: 行の値を繰り返さないこと（detail-cards の流儀）
- **コンポーネント**: 段ごとに描く部品、警告灯の状態、数字の固定幅
- **e2e**（`cluster.spec.ts`）:
  - 置ける、ズームできる、ポップアップできる
  - 各段で重なりやはみ出しが無い
  - スタブの metrics で警告灯とメッセージが変わる
  - 後ろのタブでは `keepWhileHidden` の 7 ソースだけが残る
- **既存の spec**:
  - contracts/panes.ts（表に行を足す。lifecycle 契約が回す）
  - motion.spec.ts（動きを減らす設定）
  - metrics.spec.ts（アイドル予算）

## 9. 未決事項

なし。
