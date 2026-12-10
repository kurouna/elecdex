# BATTERY ペイン 設計

ノート PC の電池を 1 枚で見る。いまの残量と状態、**ここ 2 週間の残量の推移**、電池の**劣化**（設計容量に
対する満充電容量、サイクル数）、**満充電で何時間もつか**とその推移、**電池で動いているときの平均電力**、
使い始めてからの**使用歴**、**直近の充電**。GitHub issue #45「BATTERY HISTORY」への答え。
**ネットワークは使わない**。読むのはこの PC の OS が持っている記録だけ。

見た目のたたき台はモック [battery-mock/index.html](battery-mock/index.html)（ブラウザで開くだけで動く。
データは作り物だが、形は実際のレポートに合わせてある。ほかのモックと同じく表示用のフォントだけ
Google Fonts から読む）。

## 0. 決定の記録

| 日付 | 決定 | 経緯 |
|------|------|------|
| 2026-12-09 | issue #45 を、SYSINFO にグラフを足すのではなく、独立した BATTERY ペインとして作る | 利用者の指示 |
| 2026-12-09 | Windows の履歴は elecdex が記録せず、`powercfg /batteryreport /xml` の記録を読む | 設計（§2）。30 秒ごとの読みを 60 秒窓のグラフに載せても点が 2 つ並ぶだけで、ペインを閉じれば消える |
| 2026-12-09 | Linux と macOS は「いま」と劣化だけを OS から読み、残量の推移はペインを開いてからの分だけ描く（案 A） | 利用者の決定。常時記録してファイルに残す案 B は「ペインが要る間だけ読む」原則に反する |
| 2026-12-09 | 日ごとの電池での使用時間（DAY）は作らない | 利用者の決定。History に今日の行が無く、期間が重なり、Suspend を数えない（レビュー） |
| 2026-12-09 | レポートから、稼働時間の見積もり、平均電力、使用歴、直近の充電を出す | 利用者の決定。どれも同じ XML から出せ、読みが増えない |
| 2026-12-09 | 残量の推移の範囲は 24H / 7D / 14D。レポートは 14 日分を 1 回読む | 利用者の決定。`/duration 14` も 7 と同じ費用（レビューの実測） |
| 2026-12-09 | RecentUsage は「区間」として読む。線を切るのではなく Suspend を点線でつなぎ、60 秒未満の AC の切り替わりはまとめる | Fable 5.2 と Opus 5.5 のレビュー（§3.1）。実データに記録の穴は無かった |
| 2026-12-09 | 開いてからの線と生の尾はページのモジュールに持つ（`PathHistory` と同じ形） | レビュー。ペインの移動・ポップアップで作り直されると「SINCE」が嘘になる |
| 2026-12-09 | 瞬間の消費電力（RATE）は出さず、History の平均電力を出す | レビュー（RATE にデータ源が無かった）と、利用者が選んだ平均電力 |
| 2026-12-09 | プリセットに入れる。cockpit の右下、ETHERNET と同じタブ（前は ETHERNET） | 利用者の決定（§13） |
| 2026-12-09 | CLUSTER: POWER の注記に残り時間、POWER の詳細カードに行を足す（レポートはカードを開いている間だけ読む）。仕様の行には足さない | 利用者の決定（§14） |
| 2026-12-09 | CLUSTER に劣化のカードは足さない。CLUSTER に入れたほうがよい情報は、レイアウトを調整して入れる | 利用者の決定。案は §14 |
| 2026-12-09 | ショートカットは割り当てない | 利用者の決定 |
| 2026-12-09 | **充電回数**を出す。サイクル数とは別に、14 日のうち AC につないで 5 ポイント以上増えた回数 | 利用者の要望（「何回充電したのか知りたい」）。Windows は使い始めからの充電回数を記録しない（§3.1） |
| 2026-12-09 | AC を外してからの減りは「外した時点の % − 今の %」、満充電が無ければ「最後の充電（何 % まで）」 | 利用者のレビュー（80% 充電上限の機械で LAST FULL が出ない） |
| 2026-12-09 | 線の下の帯は AC だけ（スタンバイは線の破線だけで示す）。14D の横軸は日付 | 利用者のレビュー（二重表現、2 文字の曜日が 2 週並ぶ） |
| 2026-12-09 | 読めなかったときも最後の良い記録の線を残し、右上に控えめに知らせる | 利用者のレビュー（モックが履歴を消していた） |

未決は §11。

## 1. 目的と非目的

**目的**

- 「昨日の会議で何 % まで減ったか」「夜のあいだのスタンバイでどれだけ減ったか」がひと目で分かる
- 電池がどれだけ劣化したか（満充電でいま設計の何 % 入るか、何サイクル回ったか）と、その推移
- この 2 週間に何回充電したか
- 満充電でいま何時間もつか、新品のときと比べてどうか
- 電池で動いているとき平均何 W 使っているか、スタンバイで 1 時間に何 % 減るか
- いつから使っていて、月に何サイクルのペースか
- 最後に満充電になったのはいつか、AC を外してから何時間で何 % 減ったか

**非目的**

- 電池の記録を elecdex が取り続けること（Windows は OS が取っている。Linux と macOS は案 A）
- 電源プランの変更や省電力の操作（AWAKE がある）
- アプリごとの消費電力（SRUM を読む必要があり、何を使ったかの記録そのもの）
- 日ごとの使用時間（§0）

## 2. なぜ既存のグラフにそのまま乗せないか

issue #45 は `power.battery` を `keepWhileHidden` に入れて既存のグラフで描く案だった。

- 既存のグラフ `StreamChart` は直近 `CHART_WINDOW_MS`（60 秒）が流れる表示で、値はペインの
  `TimeSeries` に溜まる。ペインが無くなれば消える。
- `power.battery` は 30 秒ごと（sources.ts）。60 秒窓では点が 2 つ。
- 残量の推移は時間か日の単位で見るもの。アプリを起動していなかった時間の記録が要る。

Windows は電池の記録を自分で取っていて、`powercfg /batteryreport` で取り出せる（§3）。だから elecdex は
記録せず、**見るときに OS の記録を読む**。

## 3. データ源

### 3.1 Windows: `powercfg /batteryreport /xml`

`powercfg.exe /batteryreport /xml /duration 14 /output <一時フォルダ>\report.xml`。管理者権限は要らない。
XML は言語に依らない。名前空間は `http://schemas.microsoft.com/battery/2012`。

**所要時間（2026-12-09、この PC）**: 壁時計 560〜670 ms、powercfg の CPU 31〜234 ms。`Start-Process`
経由では 1.3〜3.4 秒の測りもあった。`/duration 14` と 7 に差は無い。実装で collector からの `execFile`
を測り直し、decisions.md に書く（§10）。標準出力は OS の言語で書かれるので読まない。終了コードと
ファイルの有無だけで判断する。`windowsHide: true`。

**読む要素**（許可リスト。ここに無いものは読まない）

| 要素 | 読む属性 | 意味と使い道 |
|---|---|---|
| `Batteries/Battery` | `Manufacturer`、`Chemistry`、`DesignCapacity`、`FullChargeCapacity`、`CycleCount`、`RelativeCapacity` | HEALTH。容量は mWh。電池が 2 本なら 2 要素 |
| `RecentUsage/UsageEntry` | `Timestamp`、`Duration`、`Ac`、`EntryType`、`ChargeCapacity`、`FullChargeCapacity` | CHARGE の線と AC の帯、RECENT |
| `History/HistoryEntry` | `StartDate`、`EndDate`、`LocalStartDate`、`DesignCapacity`、`FullChargeCapacity`、`CycleCount`、`ActiveDcTime`、`ActiveDcEnergy`、`CsDcTime`、`CsDcEnergy`、`EstimatedFullChargeActiveTime`、`EstimatedFullChargeCsTime`、`BatteryChanged` | 劣化・稼働時間・平均電力の推移、使用歴 |
| `RuntimeEstimates` | `DesignCapacity` と `FullChargeCapacity` の `ActiveRuntime`、`ConnectedStandbyRuntime` | RUNTIME（新品のときと今） |
| `ReportInformation` | `ScanTime` | 読んだ時刻 |

**読まないもの**: `Battery/Id`、`SerialNumber`、`ManufactureDate`、`ReportGuid`、`SystemInformation`
全体（コンピューター名、製品名、BIOS、OS ビルド）、`EnergyDrains`（v1 では使わない。54 件中 41 件が
1 分未満で、線に足すものがほとんど無い）。単体テストは出力のキーが許可した集合と一致することを見る。

**RecentUsage の読み方**（実データで確かめた）

- 1 件は**区間**。`Timestamp`（UTC）から `Duration`（**100 ns 単位の整数**。357093507935 ≒ 9.9 時間）
  のあいだ、その状態だった。`ChargeCapacity` は区間の**始まり**の残量。
- 区間のあいだに穴は無い（14 日分 225 件で 0）。電源オフ・休止は `EntryType="Suspend"` の 1 件で、
  前後の残量が分かる（41 時間、67 時間の例）。→ 線は切らず、**Suspend の区間を細い点線**で結ぶ。
- **Suspend の `Ac` は落ちたときの値**で、電源オフの間の抜き差しは記録されない（実データ: `Ac="1"` のまま
  41 時間で 100→97）。→ Suspend の区間の AC は「5 ポイント以上増えていれば AC、5 ポイント以上減っていれば電池、
  落ちたときが電池ならそのまま電池、落ちたときが AC なら不明」（`acOf`）。不明の区間は AC の帯を描かず、AC の一続きを切りも伸ばしもしない。抜いた時刻はその先の
  最初の電池の区間。レポート直前 60 秒の抜き差しは前の区間にまとめられるので、`last.ac` と食い違えば
  `last.at` を答える（レビュー 2026-12-10）。
- `ConnectedStandby` はスタンバイ。→ 破線で暗く。`Active` は実線。
- `Ac` は 1〜3 秒おきに 0/1 を行き来することがある（225 件中 186 件が 10 秒未満、切り替わり 147 回）。
  → **60 秒未満の区間は前の区間にまとめる**（帯とホバーに使う前に、パーサーで正規化する）。
- 最後の `ReportGenerated` は `ScanTime` の時点の残量を持つ。`Duration` は意味の無い値（約 5 億時間）。
  → 線の**終点**としてだけ使う。
- % は**その区間の** `FullChargeCapacity` で割り、100 で頭打ちにする（7 日のあいだに 38573→36947
  と変わる）。OS の `power.battery` は整数 % なので、尾との継ぎ目に 1% 未満の段は出てよい。

**充電回数とサイクル数**（別のもの。両方出す）

- **サイクル数**（`CycleCount`）は電池が数えた「満充電 1 回分を放電した積算」。50% を 2 回使って
  充電すれば 1 サイクル。使い始めからの値で、劣化の目安。
- **充電回数**は、AC につないでいた一続きの区間（60 秒未満の切り替わりをまとめた後）のうち、残量が
  **5 ポイント以上増えた**もの。満充電のまま差しっぱなしの区間は数えない。Windows はこれを使い始め
  から数えていないので、**レポートの 14 日の範囲だけ**（`CHARGES · 14D`）。
- 実データ（2026-12-09、14 日）: AC の区間 6、うち 5 ポイント以上増えたもの 4（46→96、21→97、
  86→96、69→100）。サイクル数は 45（4 月から）。

**History の読み方**

- 古い期間は週単位、直近の約 10 日は日単位。今日の行は無い。週の最後と日の最初が重なることがある。
  → 細かい期間から順に置き、長いほうはまだ覆われていない部分だけを残す（電池での時間とエネルギーは
  長さで按分する。丸ごと捨てると 14 日の平均が約 10 日分になった。レビュー 2026-12-10）。推移のグラフは期間の終わり（`EndDate`）に点を打つ。
- 期間の書式は ISO 8601 で日を含む（`P1DT4H37M27S`、`P5DT0H9M58S`）。`XmlConvert` 相当で読む。
- 平均電力 = `ActiveDcEnergy`（mWh）÷ `ActiveDcTime`（h）。スタンバイ = `CsDcEnergy` ÷ `CsDcTime`。
  時間が 0 の期間は点を打たない。Suspend の時間はどちらにも入らない。
- `BatteryChanged="1"` の期間で推移の線を切り、使用歴はそこから数え直す。重なった前の期間はその期間の始まりで
  終わらせ（そこから先は新しい電池の期間だけ）、交換の印はそこから始まる部分に付ける（レビュー 2026-12-10）。
- 容量は上がることもある（38828→38885）。グラフの縦軸は値に合わせ、設計容量の線を必ず入れる。

**その他**

- `RelativeCapacity="1"` の電池は値が mWh ではなく相対値。比（%）だけを出し、mWh と W は出さない。
- 出力先は collector が `mkdtemp` で作るフォルダ。**`finally` で**フォルダごと消す（タイムアウトで
  kill したときも）。起動時に、前に落ちて残ったフォルダ（決まった接頭辞）を片付ける。
- エラーの文言に一時フォルダのパス（ユーザー名を含む）を出さない。決まったコード
  （`timeout`、`exit`、`no-file`、`parse`）に置き換える。

### 3.2 Linux: sysfs

`/sys/class/power_supply/*/` のうち `type` が `Battery` で `scope` が `Device` でないもの
（`BAT*` の名前では `CMB0` などを取りこぼし、マウスの電池を拾う）。`energy_full`、`energy_full_design`
（µWh → mWh）、無ければ `charge_full`、`charge_full_design`（µAh → mAh）、`cycle_count`、`technology`、
`manufacturer`。`serial_number`、`model_name` は読まない。ファイルを読むだけで、プロセスは起こさない。

### 3.3 macOS: `ioreg`

`ioreg -rn AppleSmartBattery`（テキスト。`-a` の plist は XML を読むことになるので、行頭の `"Key" = 数` を正規表現で拾う）。`DesignCapacity`、`AppleRawMaxCapacity`（mAh）、`CycleCount`。
Apple Silicon の `MaxCapacity` は 100 固定（%）なので使わない。一部の Intel Mac は `AppleRawMaxCapacity`
を持たないので、無ければ `MaxCapacity` が 100 を超えるときだけ mAh として使う。`Serial` などは読まない。

### 3.4 Linux・macOS で出せないもの

推移（CHARGE の過去）、RUNTIME、POWER、使用歴、RECENT は出さない（「WINDOWS ONLY」とは書かず、
その区画を出さない）。OS 自身の記録（UPower の `history-charge-*.dat`、`pmset -g log`）は案 B の
「elecdex が常時記録する」には当たらないので v2 の候補（§11）。

## 4. collector とページ

### 4.1 新しいソース `power.report`

src/services/metrics/battery-report/ に、プラットフォームごとに 1 ファイル（`windows.ts`、`linux.ts`、
`darwin.ts`）と、純粋なパーサー（`parse-windows.ts`）。型は src/shared/battery.ts。

```ts
export type BatteryReport =
  | { kind: 'none' }                       // 電池が無い。何も読んでいない
  | { kind: 'failed'; reason: 'timeout' | 'exit' | 'no-file' | 'parse' }
  | {
      kind: 'ok'
      platform: 'windows' | 'linux' | 'darwin'
      scannedAt: number
      /** 容量の単位。null は相対値（比だけ出す）。 */
      unit: 'mWh' | 'mAh' | null
      batteries: { design; full; cycles; chemistry; manufacturer }[]   // どれも null がありうる
      /** 正規化した区間、時刻順（Windows だけ。他は空）。percent は区間の始まりの残量。 */
      usage: { from; to; percent; ac: boolean; state: 'active' | 'standby' | 'suspend' }[]
      /** 終点（ReportGenerated）。 */
      last: { at; percent; ac } | null
      /** 期間ごと（Windows だけ）。重なりは短いほうを残し、長いほうは重ならない部分を按分して残す。 */
      periods: {
        start; end; design; full; cycles: number | null
        activeRuntime: number | null       // 秒、満充電で（OS の見積もり）
        standbyRuntime: number | null
        activeDc: { hours; energy }        // 電池で使っていた時間と mWh。W は表示の側で割る
        standbyDc: { hours; energy }
        changed: boolean                   // 電池の交換
      }[]
      /** 満充電で何秒もつかの OS の見積もり。新品のときと今。 */
      runtime: { design: { active; standby }; full: { active; standby } } | null
      /** 最初の期間の始まり（電池交換があればその後）。使用歴。 */
      since: number | null
    }
```

充電回数・最後の満充電・平均電力などは、レポートに持たせず src/shared/battery.ts の純粋な関数
（`chargeSessions`、`lastCharge`、`periodPower` ほか）が `usage` と `periods` から求める。
ページの CLUSTER と BATTERY が同じ関数を使う。

- **周期は 10 分**（`intervalMs: 600_000`）。ペインが見えている間だけ読む（`keepWhileHidden` に入れない）。
  読み終わるまで（最初の 1〜3 秒）ペインは LOADING。
- **タブの行き来で powercfg を起こし直さない**。スケジューラーがもともと、外れて周期のうちに戻った
  ソースはすぐには読まず、最後の読みから 1 周期後に読む（scheduler.ts の冒頭の注釈。単体テスト済み）。
  その間は broker が最後の記録を返す。BATTERY 用に足すものは無い。
- 手動の REFRESH・RETRY ボタンは v1 では作らない。ソースを今すぐ読ませる口が preload に無く、
  そのために IPC を足すほどの必要は無い（失敗しても 10 分後に読み直し、その間は最後の良い記録を出す）。
- **電池が無い PC では powercfg を起こさない**。`power.battery` の `hasBattery` を先に見る。
- **`PRIVATE_METRIC_SOURCE_IDS` に入れる**。いつ PC を使い、いつスタンバイだったかの記録で、Wi-Fi の
  イベントと同じくらい生活が見える。プラグインには渡さない（組み込みの CLUSTER は読んでよい。§14）。
- 失敗したら `failed` を返し、ペインは最後の良い記録を出し続ける（CLAUDE.md の「最後の良いデータ」）。
- XML は `fast-xml-parser`（既存の依存）。collector で `import()` する（lazy-imports.test.ts に足す）。

**派生する数字**（src/shared/battery.ts の純粋関数。生の尾でも更新できるようにページで計算する）

| 区画 | 数字 | 作り方 |
|---|---|---|
| HEALTH | 劣化 % | Σfull ÷ Σdesign（電池が 2 本なら合算。1 本ずつの値も持つ） |
| HEALTH | 充電回数（14 日） | `usage` の AC の一続きの区間のうち、残量が 5 ポイント以上増えたもの（§3.1） |
| 使用歴 | 使用期間、サイクルのペース | `since` から今まで。`periods` の最初と最後のサイクル差 ÷ 月数（1 か月未満なら出さない） |
| RUNTIME | 満充電で今 / 新品で | `runtime.full.active` / `runtime.design.active`（スタンバイも同じ） |
| POWER | 平均 W、スタンバイ mW と %/h | 直近 14 日の `periods` を時間で重みづけた平均。%/h = スタンバイの電力 ÷ 満充電容量（同じ単位どうしなので相対容量でも出せる） |
| RECENT | 最後の満充電（無ければ最後の充電） | `usage` と生の尾で percent ≥ 99 かつ AC の最後の時刻。14 日に無ければ、最後の充電（上の充電回数で数えた区間）の終わりの時刻と、何 % まで入ったか（`LAST CHARGE TODAY 13:00 · 80%`）。充電の上限を 80% にしている機械でも出る |
| RECENT | AC を外してからの時間と減った % | 最後の AC → 電池の切り替わり（瞬断をまとめた後）から今まで。減った % = 外した時点の % − 今の %。AC につながっていれば `ON AC SINCE` |
| RECENT | 最後のスタンバイ・休止 | 最後の Suspend の長さ（無ければ ConnectedStandby） |

### 4.2 `power.battery` に足すもの

`remainingSeconds: number | null`（あと何秒もつかの OS の見積もり）。Windows はサンプラーの `power` の
行に `PowerStatus.BatteryLifeRemaining` を足す（-1 は null）。Linux と macOS は systeminformation の
`timeRemaining`（分）。`power.battery` はプラグインに渡るソースなので docs/plugins.md も直す。

### 4.3 線の履歴をページに持つ

`batteryHistory`（src/renderer/widgets/battery/history.svelte.ts）。netpath の `PathHistory` と同じく
**ページのモジュール**に持ち、ペインの移動・ポップアップ・タブの移動で消えない。ディスクには書かない
（案 A の範囲）。netpath と同じく、ペインが無くなっても捨てない（24 時間で切るので大きくならない。開き直したときに線が残っている）。

- `power.battery` の 30 秒ごとの点を溜める（最大 14 日分の点は持たない。24 時間で切る）。
- 点のあいだが 90 秒を超えたら線を切る（スリープ、窓を隠したとき）。
- **Windows**: レポートの終点より後ろを、この点で描き足す（「生の尾」）。
- **Linux・macOS**: 推移の線はこの点だけ。横軸は「最初の点から今まで」（最低 1 時間）に合わせる。
  左上に `SINCE 12:58`。範囲の切り替えは出さない。
- 線の右端と NOW の数字は同じ読みから描く。

`power.battery` は `keepWhileHidden` に入れる（グラフに描くソース。builtins.ts の規則どおり）。

### 4.4 スタブ

`ELECDEX_BATTERY_STUB`（`STUB_ENV` の既定は `1`）。`power.battery` と `power.report` の両方を差し替え、
**powercfg・sysfs・ioreg を決して読まない**。`1` は作り物の 2 週間（`stubReport`。毎日同じ使い方、地方時の日で）を Windows の形で、`none` は電池なし、`failed` は読めない、
`linux` は Linux の形、`demo` は撮影用（見栄えのする 14 日）。

## 5. 画面

### 5.1 広いとき

```
┌ BATTERY ─────────────────────────────────── 72% · ON BATTERY · 3H 10M LEFT ┐
│ ▮▮▮▮▮▮░░ 72%    CHARGE  REPORT 15:30                    [24H] [7D] [14D]      │
│ DISCHARGING     100┤   ╱▔▔▔╲     ╱▔▔▔▔▔▔▔╲.........╱▔▔▔╲                    ●│
│ 3H 10M LEFT      50┤  ╱     ╲   ╱          suspend       ╲__                 │
│                   0┼──────────────────────────────────────────────────       │
│                    ▀▀▀▀  ▀▀▀▀▀▀▀▀          ▀▀▀▀      12/3  12/5  12/7  NOW    │
├──────────────────┬──────────────────────┬────────────────┬──────────────────┤
│ HEALTH           │ RUNTIME ON FULL       │ POWER ON BATT  │ RECENT           │
│ 86% OF DESIGN    │ 3H 47M  (NEW 4H 23M)  │ AVG 9.8 W      │ LAST FULL 13:00  │
│ 36,947/42,772 mWh│ STANDBY 4D 7H (5D 0H) │ STANDBY 356 mW │ UNPLUGGED 2H 40M │
│ CYCLES 45        │ 4.5H ╲__╱╲___         │  ≈ 1.0 %/H     │   −28%           │
│ CHARGES · 14D 4  │ 3.2H                  │ 14W ╱╲_╱╲      │ LAST SLEEP 41H   │
│ SINCE APR 2026 · │                       │  8W            │                  │
│ 5 CYCLES / MONTH │                       │                │                  │
│ HP · LI-ION      │                       │                │                  │
│ 100% ╲___  86%   │                       │                │                  │
└──────────────────┴──────────────────────┴────────────────┴──────────────────┘
```

- **見出し**（paneMeta の subtitle）: 放電中 `72% · ON BATTERY · 3H 10M LEFT`、充電中 `58% · CHARGING`、
  AC で満充電 `100% · ON AC`。満充電までの時間は出さない（OS が出さない）。
- **NOW**: 既存の `BatteryGauge` を大きく、残量、状態（DISCHARGING / CHARGING / ON AC / LOW）、残り時間。
- **CHARGE**: 残量 % の線と薄い塗り。
  - **線が動作の状態**: 使っていた区間は実線、スタンバイは破線で暗く、Suspend（電源オフ・休止）は
    細い点線。
  - **線の下の帯が電源**: AC につないでいた区間だけを塗る（スタンバイは帯に描かない。線と二重に
    言わない）。
  - 20% に危険色の細い点線。範囲は 24H / 7D / 14D（ペイン状態）。
  - **横軸**: 24H は時刻、7D は曜日、14D は日付（`12/3`。間引く）。2 文字の曜日が 2 週並ぶと
    先週か今週か分からない。
  - **右端**: 今の値の点を打つ。生の尾（最大 10 分）は 7D・14D では 1 画素に満たないので、凡例の
    `LIVE` は 24H と Linux・macOS のときだけ出す。
  - ホバーはカーソルの時刻の**補間値**を `~68%` と出し、その区間の状態を添える。生の線は、カーソルの
    下にある一続きの線の中だけで最も近い点を読む。線の切れ目（スリープなど）の上では何も出さない（レビュー 2026-12-10）。
  - 推移の線の左下は月。線が 1 年を超えたら年の下 2 桁を添える（`JUN 24`）。
- **HEALTH**: `86%` は NOW の残量より一段小さく、`OF DESIGN` を添える（残量と読み違えないため）。
  mWh、**サイクル数**、**充電回数（14 日）**、使用歴（`APR 2026 · 5 CYC/MO`。ラベルが IN USE なので SINCE は書かない）、製造元と化学、
  劣化の推移の線（棒は設計容量を超えても枠いっぱいで止める）。電池が 2 本なら `2 CELLS · 92% / 48%` の行を足す（片方だけ劣化していることがある）。
  - サイクル数と充電回数の違いはホバーの説明で出す（`CYCLES: full charges' worth used since new`、
    `CHARGES: times plugged in and charged 5 points or more, last 14 days`）。
- **RUNTIME**: 満充電でいま何時間もつか、新品のときの値、スタンバイも同じ。推移の線。
- **POWER**: 電池で動いていたときの平均 W、スタンバイの mW と %/h。期間ごとの平均 W の推移。
- **推移の小さな線**（HEALTH・RUNTIME・POWER）は縦軸が値に合わせて動くので、左端の上下に最大と
  最小を `--text-muted` で小さく書く（`4.5H` / `3.2H`、`14W` / `8W`）。揺れの大きさが読める。
- **RECENT**: 最後の満充電の時刻（14 日に無ければ `LAST CHARGE 13:00 · 80%`）、AC を外してからの時間と
  減った %（外した時点の % − 今の %。AC につながっていれば `ON AC SINCE 13:00`）、最後のスタンバイ・
  休止の長さ（§4.1）。

### 5.2 狭いとき・小さいとき

- NOW を 1 行に、CHARGE、その下に 4 つの区画を 2×2 で。
- 狭い区画では数字を短く書く: `36.9 / 42.8 Wh`、`APR 2026 · 5/MO`、`4D 7H / 5D 0H`。大事な数字を `…` で
  切らない。横 4 区画でも、ペインが 56rem 未満なら HEALTH は短く書く（44〜56rem で容量と IN USE が切れていた。
  レビュー 2026-12-10）。狭い区画では RECENT も短く書き（今日は時刻だけ、`3H 00M −28%`、`10H 00M TUE`）、
  POWER のスタンバイは `%/H` だけにする。20rem 未満は 2 区画でも短い数字が切れるので、ゲージ・残量・CHARGE だけにする。
  CHARGE の見出しは、狭いと `14:03 · timeout` と理由を残す。
- 推移の線の最大と最小のラベルは重ねない。最小を最大の下へずらし、入らなければ最小を出さない（レビュー 2026-12-10）。
  `DESIGN` は線の下に書き、下だと NOW に重なるとき（設計容量を超えた電池）は線の上に書く。
- 狭い区画の LAST CHARGE は、今日なら時刻だけ、別の日なら曜日か日付だけ（`MON · 80%`）。
  ON AC SINCE・LAST FULL も、今日なら時刻だけにする。
- Linux・macOS の見出し（`since 14:03 · while open`）にも、読み直せなかった理由を添える（`· timeout`）。
- 短い区画の CELL は化学だけ（製造元は OS の文字列で長さが決まらない。製造元はその行のカードに出す）。RUNTIME の
  スタンバイは `/` の前後の空白を詰める。20rem 未満（small）でも、保持したレポートを読み直せなかったときは
  見出しの注記（Windows は `14:03 · timeout`、Linux・macOS は `since 14:03 · timeout`）だけを、グラフの上端（目盛りの右）に背景付きで重ねて残す。ホバーの読み取りはその上に出す。最小の高さでも
  グラフの足がはみ出さないよう、small のグラフの最小高は 1.5rem にする（レビュー 2026-12-10）。
- 高さが足りなければ、推移の線を落とし、次に RUNTIME と POWER の 2 行目を落とす。
- `minSize`（200×120）ではゲージ、残量、状態、CHARGE だけ。

### 5.3 状態

- **電池が無い**: 中央に `NO BATTERY`、その下に `ON AC POWER`。`power.report` は起こさない。
- **LOADING**: 最初の読みが終わるまで、CHARGE の枠に `READING BATTERY REPORT`。NOW と生の尾は先に出る。
  下の区画は**枠の高さを保ったまま**中身を空けておく（読み終わったときにグラフの高さが跳ねない）。
- **読めない**（powercfg が失敗）:
  - 最後の良い記録があれば、CHARGE の線も下の区画もそのまま出し、生の尾を描き足す。右上の
    `REPORT 15:30` を `REPORT 15:30 · NOT UPDATED (TIMEOUT)` に変えて控えめに知らせる。
  - 良い記録が 1 つも無いとき（最初の読みで失敗）だけ、CHARGE の枠の中央に `HISTORY UNAVAILABLE`、
    理由のコード、次に読む時刻を出し、下の区画は HEALTH の `power.battery` で分かる行以外を出さない。
  - ボタンは置かない（§4.1）。
- **Linux・macOS**: NOW、CHARGE（開いてから）、HEALTH（使用歴と充電回数の行なし）だけ。
- **相対容量**（`RelativeCapacity="1"`）: mWh と W を出さない。POWER の区画は主の数字を
  `STANDBY 1.0 %/H` にし、W の行と推移の線を出さない（`--` と空のグラフは故障に見える）。

### 5.4 文字と色

- 文字の大きさはトークン（`--step-*`）から取る。キャンバスの文字も `StreamChart` の `labelSize` と
  同じく根の文字サイズに比例させ、文字サイズの設定に従う。
- 色は `StreamChart` と同じ（accent、accent-dim、`FILL_ALPHA`）。危険色は 20% の線と LOW だけ。
- AC の帯は 4〜5 px。

## 6. グラフ部品

`StreamChart` は 60 秒窓で、フレームループのたびに描き直す（線が流れるため）。14 日幅では 1 画素が
十数分にあたり、流れて見えない。だから**静止した 2D キャンバスの `HistoryChart`** を widgets/common/
に新しく作る。

- 描き直すのは、データが変わったとき、大きさが変わったとき、テーマが変わったとき、右端を進めるとき
  （`onBoundary` を範囲で変える: 24H は 60_000、7D・14D は 600_000）だけ。
- 区間の線（実線・破線・点線）、帯、塗り、縦軸（固定または値に合わせる）、時間軸（時刻または曜日）。
- 見えないキャンバス（大きさ 0）は描かない。
- 推移の小さな線（劣化、RUNTIME、POWER）も同じ部品で描く。

## 7. ウィジェット登録

```ts
registerBuiltin({
  id: 'battery',
  title: 'battery',
  description: 'Battery charge over the last two weeks, its wear, runtime and power on battery.',
  component: BatteryWidget,
  metrics: sources('power.battery', 'power.report'),
  // The live tail and, on Linux and macOS, the whole charge line are charted from power.battery.
  keepWhileHidden: sources('power.battery'),
  minSize: { w: 200, h: 120 },
  zoom: 'full',
  popup: true,
})
```

ペイン状態: `{ range: '24h' | '7d' | '14d' }`（zod、既定 `7d`）。Linux・macOS では読んでも表示だけ
倒す（状態は書き換えない）。

## 8. プライバシー

- 外に出るものは無い。ネットワークを使わない。
- `power.report` は private。プラグインには渡さない。組み込みの CLUSTER は読む（§14）。
- 読む要素は許可リスト（§3.1）。シリアル番号、ID、コンピューター名、製品名、BIOS は読まない。
- 一時ファイルは collector の一時フォルダに書き、`finally` で消す。エラーにパスを出さない。

## 9. テスト

- **単体**:
  - `parse-windows`: 実データから個人情報を抜いたフィクスチャ。入れるもの: AC の瞬断の連打、長い
    Suspend、ConnectedStandby、`ReportGenerated`、`P#DT` の期間、週と日の重なり、今日の行が無い
    History、`BatteryChanged`、容量が上がる期間、`RelativeCapacity`、電池 2 本、壊れた XML。
  - 出力のキーが許可した集合と一致すること（シリアル番号・コンピューター名が出ない）。
  - 派生する数字（§4.1 の表）。とくに:
    - 充電回数: 5 ポイント未満の区間、差しっぱなしの満充電、瞬断をまたぐ 1 回の充電を数えない／
      2 回にしないこと。
    - 80% 上限の記録で `LAST FULL` の代わりに `LAST CHARGE · 80%` になり、外してからの減りが
      「外した時点 − 今」になること。
  - Linux の sysfs（energy と charge、`type`/`scope` の選別、無いファイル）、macOS の plist
    （`AppleRawMaxCapacity` が無い Intel Mac、`MaxCapacity` が 100 の Apple Silicon）。
  - `power.report` が `PRIVATE_METRIC_SOURCE_IDS` にあること。
  - 電池が無いと powercfg を起こさないこと。一時フォルダがタイムアウトでも消えること。
  - CLUSTER の行（§14）: shared/cluster.ts の純粋関数として。
- **コンポーネント**: `HistoryChart` の線の種類・AC の帯・切れ目、範囲の切り替え、14D の日付の軸、
  補間のホバー、推移の線の最大・最小。`batteryHistory` が再マウントで消えず、90 秒のすき間で切れること。
- **e2e**:
  - `ELECDEX_BATTERY_STUB` を `STUB_ENV` に。
  - tests/e2e/panes/battery.spec.ts: 開く、24H / 7D / 14D、電池なし、読めない（最初から／途中から）、
    Linux の形、相対容量、ペインを移動しても線が残る。
  - lifecycle 契約の表（contracts/panes.ts）に行: 見えている間は `power.battery` と `power.report`、
    見えていない間は `power.battery` だけ（`kept`）。
  - プリセット（§13）: 既存のプリセットの spec に BATTERY のタブ。
  - CLUSTER（§14）: cluster.spec.ts に POWER のスロットとカードの行。
- **計測**: powercfg の所要時間（§10）。`@perf` の idle 予算に BATTERY を開いたままの状態を足すかは
  その結果で決める。

## 10. 実装前に測るもの（2026-12-09〜10 に測った）

- collector から `execFile` した powercfg: 壁時計 **460〜640 ms**、同期の spawn **5〜12 ms**、CPU **16〜47 ms**、
  14 日分の XML **約 130 kB**（i5-1335U）。10 分ごと、見えている間だけなら気にならない。
- `HistoryChart` を描く JavaScript の時間: 14D・7D・24H とも中央値 **0.1 ms**、最大 **0.6 ms**（作り物の 14 日、
  1920×1080 の 7 割の幅。ラスタライズは合成側に回る）。`@perf` の予算に BATTERY は足さない。

## 11. 未決

1. v2 の候補: Linux の UPower の履歴、macOS の `pmset -g log` を読む（どちらも OS 自身の記録）。

## 12. 書き足す文書（実装と同じコミット、3 言語）

- docs/guide/panes-system.md（.ja、.zh-CN）: BATTERY の H2、早見表、本文、`pane-battery.jpg`。
- README（3 言語）の panes 表に 1 行。
- docs/guide/presets.md（3 言語）: cockpit の節と表に BATTERY。cockpit のショットを撮り直す。
- docs/guide/panes-system.md の CLUSTER の節（3 言語）と docs/cluster.md: §14 で足すもの。
- docs/guide/data-sources.md: powercfg、sysfs、ioreg（ネットワークは使わない、何を読み何を読まないか）。
- architecture.md §5.29（要約）、decisions.md（データ源の選択と実測値）。
- docs/plugins.md: `power.battery` の `remainingSeconds`。
- *unreleased* の印。

## 13. プリセット（決定 2026-12-09）

**cockpit の右下、ETHERNET と同じタブに BATTERY を入れる。前は ETHERNET のまま**。

```
┌ CLUSTER ─────────────────────────────┐┌ WI-FI ──────────┐
│                                      ││                 │
│                                      │└─────────────────┘
│                                      │┌ ETHERNET│BATTERY┐
├ TERMINAL ────────────────────────────┤│                 │
└──────────────────────────────────────┘└─────────────────┘
```

- cockpit は「機械まるごと 1 枚」のプリセットで、電池はその一部。CLUSTER の POWER（§14）から
  詳しく見たいときにタブを替えるだけで済む。
- 前を ETHERNET のままにするのは、earth の ORBIT | SKY と同じ作法。机の PC で前に NO BATTERY が
  出ない。タブの奥にある間、BATTERY は `power.battery` だけを 30 秒ごとに読む（powercfg は起こさない）。
- 右下は幅 3 割・高さ半分（1920×1080 で約 576×500）。§5.2 の狭いときの並びになる。
- standard（既定のレイアウト）とシステム列には入れない。電池の無い机の PC で、何も出ないペインが
  場所を取るため。
- 退けた案: 前を BATTERY にする（机の PC で NO BATTERY が前に出る）、ほかのプリセットに入れる。

## 14. CLUSTER に入れる情報（決定 2026-12-09）

CLUSTER は計器盤なので、「いまどうか」に絞る（劣化のカードは作らない。§0）。どれも BATTERY と同じ
ソースを読むだけで、ほかのペインやモジュールは CLUSTER を知らないまま（cluster.md の決定）。

1. **POWER のスロットの注記に残り時間**: `DISCHARGING` → `DISCHARGING · 3H 10M`。`power.battery` の
   `remainingSeconds`（§4.2）だけで、読みは増えない。狭い CLUSTER では残り時間を落とす。
2. **POWER の詳細カードに行を足す**: いまは `STATE` の 1 行だけ。
   `STATE`、`LEFT`、`HEALTH 86% OF DESIGN`、`CYCLES 45`、`CHARGES · 14D 4`、`FULL CHARGE LASTS 3H 47M`、
   `AVG ON BATTERY 9.8 W`、`LAST FULL TODAY 13:00`（80% 上限の機械では `LAST CHARGE`）。
   - `power.report` は**カードを開いている間だけ**読む（開いたとき 1 回、周期のうちに開き直しても
     読み直さない。§4.1）。CLUSTER を開いているだけでは powercfg を起こさない。
   - 読み終わるまで（1〜3 秒）は `STATE` と `LEFT` だけ。読めたら行が増える。読めなかったら `REPORT not read (timeout)`
     と理由を出す（読み中と見分けがつかなかった。レビュー 2026-12-10）。Linux・macOS は
     HEALTH と CYCLES まで。
3. **仕様の行には足さない**。設計容量 1 行のために、CLUSTER が見えている間ずっと 10 分ごとに
   powercfg を起こすのは見合わない。
4. 警告灯 BATT は変えない（放電中に 20% で注意、10% で危険）。
