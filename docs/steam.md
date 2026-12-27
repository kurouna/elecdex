# STEAM ペイン 設計

> 設計 第 11 版（2026-12-19）。実装済み（v0.1.14 でリリース。テスト版 v0.1.14-beta.1 を依頼者に確かめてもらった）。実装後の見直しは §6.1 と decisions.md。利用者の設計メモを取り込み、Fable 5.2 と Opus 5.5 の
> レビューを反映した（§18）。利用者の決定は §0 と §14。未決は無い。
> 見た目のたたき台はモック [steam-mock/index.html](steam-mock/index.html)（ブラウザで開くだけで動く。
> ゲームはすべて架空で、画像もモックの中で描いている。ほかのモックと同じく表示用のフォントだけ Google Fonts から読む）。

インストール済みの Steam ゲームを一覧にし、クリックで起動するペイン。GitHub issue #50「Feature Request:
Steam Library」（zelon88）への答え。依頼者は Lubuntu 24（5 画面）で elecdex を使う元 eDEX-UI の利用者で、
合意した範囲は「インストール済みのゲームを並べて、クリックで起動」。依頼者が Lubuntu でテスト版を試す。

**ネットワークは使わない。Steam のアカウントに触れない。Steam のファイルに書き込まない。**
読むのは、Steam が自分のフォルダーに置いたテキストと画像だけ。

見た目と動きはランチャーにそろえる: タイルの格子、テーマの色で描いたアイコン、絞り込み、クリックで点滅して
起動、呼び出しショートカットでポップアップ。違うのは一覧の出どころと起動のしかた。

## 0. 決定の記録

| 日付 | 決定 | 経緯 |
|------|------|------|
| 2026-12-17 | 範囲は「インストール済みのゲームの一覧と起動」 | issue #50 で利用者が提案し、依頼者が同意 |
| 2026-12-19 | アイコンはランチャーと同じくテーマの色で描く。描き方は共通の部品に切り出し、ランチャーと両方で使う（§7） | 利用者の指示 |
| 2026-12-19 | 呼び出しショートカットを割り当てる（§9）。キーは利用者が選ぶ | 利用者の指示 |
| 2026-12-19 | OS ごとの違い（場所、場所の調べ方、起動）は `platform/` の OS ごとのファイルに閉じ込める。`process.platform` を見るのは `platform/index.ts` だけ（§3） | 利用者の指示 |
| 2026-12-19 | ほかのペインとランチャーの内部に依存しない。外すときは追加したファイルと登録の数行を消すだけ（§3.4） | 利用者の指示 |
| 2026-12-19 | 診断の表示を持ち、テキストでコピーできる（§8）。依頼者が離れた場所から調べられるように | 利用者の指示 |
| 2026-12-19 | テスト版は既存の release.yml でプレリリース `v0.1.14-beta.1` として出し、正式版に昇格させない（§13） | 利用者の指示 |
| 2026-12-19 | 実在のゲームの名前・画像、Valve のロゴはリポジトリに入れない（モック、テスト、スクリーンショット、デモ） | 利用者の指示 |
| 2026-12-19 | ペインの名前は `steam`、ショートカットは Ctrl+Shift+J、プリセットには入れない | 利用者の決定（§14） |
| 2026-12-19 | 画像の描き方 A・B・C を設定 `steam.look` で選べる。既定は A（アイコン） | 利用者の提案（§4.4、§7.3） |
| 2026-12-19 | 同じゲームが 2 つの Steam にあればタイルを 1 つにまとめ、最近遊んだほうで起動する | 利用者の決定（§4.3） |
| 2026-12-19 | macOS の外付けドライブのライブラリはそのまま読み、OS の許可を断られたら診断で案内する | 利用者の決定（§14 の 8） |
| 2026-12-19 | ガイドに新しいページ `panes-games.md` を作る | 利用者の提案（§16） |
| 2026-12-19 | インストール先を設定ダイアログで選べ、`steam.root` に入る。空なら既定の場所、指定があればまずそこから。パスは main が開く OS のフォルダー選択でだけ決まる | 利用者の提案、選び方は設計（§4.4） |

## 1. 目的と非目的

**目的**

- インストール済みの Steam ゲームが、ランチャーと同じ見た目のタイルで並ぶ（名前、画像、サイズ、最後に遊んだ日）
- 名前で絞り込み、Enter かクリックで起動する（Steam 経由。Steam が起動していなければ Steam が立ち上がる）
- 最近遊んだ順と名前順で並べ替えられる
- Windows・Linux（配布パッケージ・Flatpak・snap）・macOS で動く
- 見つからないとき、なぜ見つからないかが分かり、そのまま issue に貼れる

**非目的（初版）**

- Steam Web API・API キー・ログインが要るもの: 未インストールの所有ゲーム、プレイ時間、実績
- Steam に手で足した「Steam 以外のゲーム」（`userdata/*/config/shortcuts.vdf`、バイナリ形式）
- インストール・アンインストール・更新の操作、ストア、フレンド、起動中のゲームの表示や終了
- Steam 以外のストア（Epic、GOG、Heroic、Lutris）
- ネットワーク通信。一切しない

## 2. Steam のローカルデータ

この PC には Steam が入っていない（2026-12-19 に確認: `HKCU\Software\Valve\Steam`、
`HKLM\SOFTWARE\WOW6432Node\Valve\Steam`、`C:\Program Files (x86)\Steam` のどれも無い）。以下は公開されている
形と既知の仕様に基づく。**実機で確かめる点は §12 に並べる**（Windows は利用者の別の PC、Linux は依頼者）。

| ファイル | 形式 | 使い方 |
|---|---|---|
| `<根>/steamapps/libraryfolders.vdf`（新しいクライアントは `<根>/config/libraryfolders.vdf` にも） | KeyValues テキスト | ライブラリの場所。根自身もライブラリ |
| `<ライブラリ>/steamapps/appmanifest_<appid>.acf` | KeyValues テキスト | 1 ゲーム 1 ファイル。`appid`、`name`、`installdir`、`StateFlags`、`SizeOnDisk`、`LastPlayed` |
| `<根>/appcache/librarycache/` | JPEG・PNG | タイルの画像（§6）。**非公開の仕様で、版によって配置が違う** |

`libraryfolders.vdf` の新旧 2 形式:

```
"libraryfolders" { "0" { "path" "C:\\Program Files (x86)\\Steam" "apps" { "<appid>" "<size>" } } "1" { "path" "D:\\SteamLibrary" … } }
"LibraryFolders" { "TimeNextStatsReport" "…" "ContentStatsID" "…" "1" "D:\\SteamLibrary" }
```

新しい形式は番号の下が入れ子（`path` を読む）、古い形式は番号の値がそのままパス。番号でないキーは無視する。
キーの大文字小文字は区別しない（`LibraryFolders` と `libraryfolders`）。

## 3. 構成

### 3.1 ファイル

```
src/main/steam/
  platform/
    types.ts     SteamPlatform インターフェース、Variant、Candidate、LaunchPlan、PlatformDeps
    windows.ts   候補（設定 → レジストリ 2 か所 → 既定のフォルダー）、起動の組み立て
    linux.ts     候補（設定 → ~/.steam/steam → ~/.local/share/Steam → Flatpak → snap）、版の判定、起動の組み立て
    darwin.ts    候補（設定 → ~/Library/Application Support/Steam）、起動の組み立て
    index.ts     process.platform で 3 つから 1 つを選ぶ。ここだけが platform を見る
  vdf.ts         KeyValues テキストのパーサー（純粋）
  library.ts     根 → ライブラリ → acf → 統合・除外 → SteamCatalog（fs を引数で受ける）
  art.ts         librarycache の画像の探索（fs を引数で受ける）と、選ぶ順番（純粋）
  locate.ts      候補を当たって Install（根と版）の一覧と診断を作る（fs を引数で受ける）
  service.ts     上を組み合わせる。カタログ、画像のメモリキャッシュ、監視（既存の DirWatches）、ボードの配信
  watch.ts       DirWatches に渡す watch: fs.watch を persistent: false で開き、error で閉じて onError、通知を
                 isListFile(name)（純粋。acf と libraryfolders.vdf、どの OS でも大文字小文字を区別しない）で絞る
  launch.ts      LaunchPlan の実行（PATH → 固定のパス、spawn の成否の判定、steam:// を受けるアプリの確認）。
                 spawn・openExternal・getApplicationNameForProtocol は引数で受ける
  scan-queue.ts  走査の直列化（同時に 1 つ、走査中の要求は終わってから 1 回、世代の番号で古い結果を捨てる。純粋。
                 service.ts が使う）
  programs.ts    resolveProgram(name, fallbacks, { env, stat }): PATH → 固定の絶対パスの順で実体を探す（純粋。
                 launch.ts と診断の runs の行が同じものを使う）
  redact.ts      診断のパスのホームを ~、ユーザー名を <user> に置き換える（純粋。main が SteamDiagnostics を作るときに使う）
  stub.ts        テスト: ELECDEX_STEAM_STUB の偽の根で動く PlatformDeps と、起動を記録するだけの実行
src/main/ipc/steam.ts       registerTable の表と PageSubscribers。Electron（shell.openExternal、child_process）を渡すのはここ
src/shared/steam/
  types.ts       ページとの型（SteamGame、SteamList、SteamDiagnostics）
  schemas.ts     zod: IPC の入力、settings の steam 節
  sort.ts        並べ替えと絞り込み（純粋）
  diagnostics.ts 診断をテキストにする（純粋。整形だけ。ページの COPY が使う）
src/renderer/widgets/steam/
  SteamWidget.svelte  ペイン
  art.ts              lazyArt にゲームの画像の取り方を渡す。forgetMissing(rev)（1 つのボードに 1 回だけ「画像なし」を忘れる）
  GameCard.svelte     詳細カード（HoverCard を使う。hover-card.test.ts の一覧に載せる）
  DiagnosticsView.svelte  診断の表示（Escape で閉じる。data-owns-escape を持つ）。ペインの中で格子と入れ替わる
                          ただの表示で、ダイアログではない（`transition:crtPower` を使わない。dialogs の契約は該当なし）
  SteamSettings.svelte    設定ダイアログの STEAM の節（インストール先の CHOOSE…・CLEAR、画像の種類。§4.4）
src/renderer/widgets/common/
  AppIcon.svelte      ランチャーから切り出すアイコンの描き方（§7）
  AppTile.svelte      ランチャーから切り出すタイル（ボタン、点滅、AppIcon、名前、札とカードのスニペット）
src/renderer/lib/
  lazy-art.svelte.ts  ランチャーの icons.svelte.ts と IntersectionObserver の効果を、取り方を引数に取る工場にしたもの
  tile-blink.svelte.ts ランチャーの 600 ms の起動の点滅（`$state` を持つので runes のファイル）を工場にしたもの
```

監視は file ペインの `DirWatches`（src/main/fs/dir-watches.ts）を**その場所のまま** import して使う。
Electron にも fs にも依存せず、file ペインの内部でもないので、移さない（§5.4）。

### 3.2 OS ごとの切り出し

```ts
// native: Linux の配布パッケージの Steam（Valve の .deb、Arch・Fedora などのパッケージ）。どれも ~/.local/share/Steam を使う
type Variant = 'windows' | 'mac' | 'native' | 'flatpak' | 'snap' | 'manual'

interface Candidate {
  root: string          // その OS の表記のままのパス
  variant: Variant
  from: string          // 診断用: 'settings' | 'registry HKCU' | 'default' | 'flatpak' …
}

type LaunchPlan =
  | { kind: 'external'; url: string }          // shell.openExternal に渡す
  | { kind: 'spawn'; argv: [string, ...string[]]; fallbacks: readonly string[] } // シェルを挟まず起動。argv[0] が PATH に無ければ fallbacks の絶対パス

interface PlatformDeps {
  home: string
  env: Readonly<Record<string, string | undefined>>
  registry?: (key: string, value: string) => Promise<string | null>   // Windows だけ
  manualRoot: string | null                                             // settings.json の steam.root（空なら null）
}

interface SteamPlatform {
  /** 探す順の候補。存在の確認は locate.ts（共通）がする */
  candidates(deps: PlatformDeps): Promise<Candidate[]>
  /** 実体のパスから版を決める（Linux: Flatpak・snap の下か）。ほかの OS は固定。
   *  'manual' は候補の出どころにだけ現れ、ここで必ず windows・mac・native・flatpak・snap のどれかになる
   *  （SteamGame.variant に 'manual' は出ない） */
  variantOf(realRoot: string, from: Variant): Exclude<Variant, 'manual'>
  /** librarycache のほかに画像を探してよい場所（Linux の hicolor。§6.1）。windows・mac は [] */
  artDirs(realRoot: string, variant: Exclude<Variant, 'manual'>, deps: PlatformDeps): string[]
  /** パスの大文字小文字を区別しないか（windows・mac は true、linux は false）。redact.ts と根の比較が使う */
  readonly pathsIgnoreCase: boolean
  /** appid（検証済みの数）と版から起動のしかたを決める。純粋（fs も根も見ない） */
  launch(appid: number, variant: Exclude<Variant, 'manual'>): LaunchPlan
}
```

- **`process.platform` を見るのは `platform/index.ts` の 1 か所だけ。** 共通のコードに OS の分岐を書かない。
  これを守るユニットテスト（`src/main/steam/**` のソースに `process.platform` が `platform/index.ts` 以外に
  無いことを読む）を足す。既存の `lazy-imports.test.ts` などと同じ、ソースを検査する型のテスト。
- OS ごとのファイルは、環境変数・ホーム・レジストリを `PlatformDeps` で受ける。パスは `path.win32`・
  `path.posix` を明示して組み立て、実行中の OS の `path` に頼らない。**3 つとも、どの OS の上でもユニット
  テストできる。**
- ファイルシステムは `locate.ts`・`library.ts`・`art.ts` が `SteamFs`（`readFile`・`stat`・`realpath`・
  `readdir` の 4 つ）として受ける。テストはメモリ上の偽の fs を渡す。
- 実行は `launch.ts` が `spawn` と `openExternal` を引数で受けて行い、`ipc/steam.ts` が本物を渡す。
  `LaunchPlan` を作るところも、実行の成否の判定も、Electron なしでテストできる。

### 3.3 Windows のレジストリの読み方

| 方式 | 長所 | 短所 |
|---|---|---|
| **A. `reg.exe query` を走査で 1 回（案）** | 依存なし。コマンドラインは固定の短い文字列 | プロセス 1 つ（同期の `spawn`） |
| B. PowerShell の `Get-ItemProperty` | 1 回で 2 か所読める | PowerShell の起動は重い（decisions.md で 0.6 s 級）。スクリプトは環境変数で渡す決まり |
| C. ネイティブのアドオン | プロセスなし | 依存が増え、ビルドが OS ごとに要る |
| D. レジストリを読まない | 最も単純 | `D:\Steam` などに入れた人が設定を書くまで見つからない |
| E. `reg.exe export` で一時ファイルへ | 出力が UTF-16LE に決まるので、コードページ（`OEMCP`）も `TextDecoder` の未確認点も無くなる | 一時ファイルを書いて消す処理が増える（失敗したときの後始末も）。キーの下をまるごと書き出す |

案は A（E との違いは文字コードの扱いだけ。`test:packaged` で `TextDecoder` が `shift_jis` を持たないと分かったら E に替える）。`%SystemRoot%\System32\reg.exe` を絶対パスで、`query "HKCU\Software\Valve\Steam" /v SteamPath` と
`query "HKLM\SOFTWARE\WOW6432Node\Valve\Steam" /v InstallPath` の 2 回（並行）。

- **いつ読むか**: 結果（「無い」も含む）は elecdex の起動中覚える。読み直すのは、候補がすべて外れた走査の
  ときだけで、それも**ペインが見えるようになるたびに最大 1 回**（購読が 0 から 1 になったとき）。Steam の無い
  PC でも、見えている間に何度も起動しない
- **main で同期の `spawn`**: 前例の `reg query`（src/services/metrics/sources.ts）は utilityProcess の中で、
  ここは main。CLAUDE.md の決まりに従い、実装時に `spawn` の所要時間を測って decisions.md に書く
  （PowerShell と違い、検査されるスクリプトは無い）
- **文字コード**: `reg.exe` の出力はコンソールのコードページ（日本語の Windows では cp932）で、UTF-8 ではない。
  `D:\ゲーム\Steam` を UTF-8 として読むと化けて「無い」になる。出力は Buffer で受け、**ASCII だけならそのまま**。
  ASCII でないバイトがあるときだけ、同じ `reg.exe` で `HKLM\SYSTEM\CurrentControlSet\Control\Nls\CodePage` の
  `OEMCP` を読み、その符号で読む（`chcp` のためにもう 1 つプロセスを起こさない）。Electron の main の
  `TextDecoder` が `shift_jis` などを持つか（Chromium の ICU のデータ）は**未確認**。Node の vitest では
  通ってしまうので、パッケージした版の確認（`test:packaged`）で見る。読んだパスが存在しなければ採らず、
  診断に `registry: undecodable` と出す。非 ASCII のパスのテストを置く
- 出力は `REG_SZ` の行だけを正規表現で取り、それ以外は null

### 3.4 既存のコードに加える変更（これだけ）

**登録**

| ファイル | 変更 |
|---|---|
| `src/renderer/widgets/builtins.ts` | `registerBuiltin({ id: 'steam', … })` 1 つ（§10.4） |
| `src/main/index.ts` | `registerSteamIpc` の登録と dispose |
| `src/shared/channels.ts` | `CH.steam` の 9 つ（§11.3） |
| `src/renderer/SettingsDialog.svelte` | general の節、ランチャーの `<h3>launcher</h3>` の下に `<SteamSettings />` を 1 行（中身は `widgets/steam/SteamSettings.svelte`。1,500 行を超えるダイアログに STEAM の作りを書き込まない） |
| `src/shared/api.ts`、`src/preload/index.ts` | `window.elecdex.steam` の型と実装。購読は既存の `keyedSubscriptions` で数える（§5.4） |
| `src/main/ipc/settings.ts` | `SettingsHandle` に main 専用の書き込み `write(change)` を足す。今は `current`・`onChange`・`file` だけで、書けるのはページの `settings.patch` の経路（`store.writeHeld` → `settings.changed` を配る → `notify`）だけ。型は `write(next: (current: Settings) => Settings)` で、返った値を `SettingsSchema` で検証してから、その経路をそのまま使い、`applySettingsPatch` を通さない（`steam.root` を書けるのは main だけにするため）。`notify()` は STEAM 自身の `onChange` も呼ぶが、それは意図どおりで、§5.4 の `steam.root` の比較が作り直しを決める。`steam.pickRoot`・`steam.clearRoot` が使う |
| `src/shared/settings.ts` | `steam` 節（`root`・`look`）。`applySettingsPatch` には `look` だけを足し、`root` は足さない（§4.4） |
| `src/shared/keybindings.ts`、`src/renderer/layout/summon.ts` | `steam.focus` 1 行ずつ |
| `src/main/fs/dir-watches.ts` | まとめる時間（今は定数 200 ms）をコンストラクターの選択肢にする。既定は 200 ms のままで、file ペインは変わらない |

**共通化（ランチャーの見た目と振る舞いを変えないリファクタリング。最初の独立したコミット）**

| ファイル | 変更 |
|---|---|
| `src/renderer/widgets/launcher/LauncherWidget.svelte` | タイル・アイコン・点滅・遅延取得を `AppTile`・`AppIcon`・`lazyArt`・`tileBlink` に置き換える。`title` のツールチップは今のまま渡す |
| `src/renderer/widgets/launcher/icons.svelte.ts` | `lazyArt` の 1 つの実例になる（中身は工場へ）。`forgetLauncherIcons` は残す（tests/component/launcher-widget.test.ts が使う） |
| `tests/unit/press.test.ts` | `data-press="off"` の数と `OWN_PRESS` の行を、LauncherWidget.svelte から common/AppTile.svelte へ移す |

**テストと道具**

| ファイル | 変更 |
|---|---|
| `tests/e2e/support/launch.ts` | `STUB_ENV` に `ELECDEX_STEAM_STUB`（既定は「Steam なし・reg.exe を呼ばない・ホームを見ない」） |
| `tests/e2e/support/main.ts` | `WATCHING_MODULES` に `steam` |
| `tests/e2e/contracts/panes.ts` | `Footprint` の型と、ライフサイクル契約の行 |
| `tests/e2e/contracts/world.ts` | `idle()` に `steam` |
| `tests/e2e/contracts/ipc-table.ts` | 各メソッドと、断る例（カタログに無い id、形の違う id） |
| `tests/e2e/contracts/keys.ts`、`keybindings.spec.ts` | `steam.focus` |
| `tests/unit/hover-card.test.ts` | 詳細カードの一覧に `widgets/steam/GameCard.svelte` |
| `tests/unit/escape-owner.test.ts` | `NO_MARK` にランチャーと同じ例外の行（SteamWidget.svelte。§10.3） |
| `tests/unit/updates.test.ts` | `0.1.14` と `0.1.14-beta.1` |
| `scripts/gen-screenshots.mjs` | `shootPane` に STEAM（架空のスタンドイン） |

**文書**: CLAUDE.md の表と「Layout of the code」に `steam/`、`.claude/rules/tests.md` の `STUB_ENV` の一覧に
`ELECDEX_STEAM_STUB`（既定は Steam なし）、`.claude/rules/publishing.md` にベータの例外（§13.4）。§16 のほかの文書と同じコミット。

ランチャーのカタログ・IPC・使用回数は使わない。Steam のゲームはランチャーの一覧に混ぜず、ランチャーも
Steam を知らない（Steam が作る `.desktop` やスタートメニューのショートカットは、今までどおりランチャーにも出る）。

## 4. Steam の場所を見つける（locate.ts と platform/）

### 4.1 候補

| OS | 候補（この順） |
|---|---|
| Windows | 設定の `steam.root`（空でなければ） → レジストリ `HKCU\Software\Valve\Steam` の `SteamPath` → `HKLM\SOFTWARE\WOW6432Node\Valve\Steam` の `InstallPath` → `%ProgramFiles(x86)%\Steam`（無ければ `C:\Program Files (x86)\Steam`） |
| Linux | 設定の `steam.root`（空でなければ） → `~/.steam/steam` → `~/.steam/root` → `~/.steam/debian-installation`（Debian の steam-installer の根。`~/.steam/steam` のリンクが壊れていても見つける）→ `$XDG_DATA_HOME/Steam` → `~/.local/share/Steam`（`XDG_DATA_HOME` が違うときだけ。Steam を入れた後で設定が変わっても見つける。どちらも native）→ `~/.var/app/com.valvesoftware.Steam/.local/share/Steam`（Flatpak）→ `~/.var/app/com.valvesoftware.Steam/data/Steam`（古い Flatpak。未確認）→ `~/snap/steam/common/.local/share/Steam`（snap） |
| macOS | 設定の `steam.root`（空でなければ） → `~/Library/Application Support/Steam` |

### 4.2 採用と統合

- **最初の 1 つで止めない。** 全候補を当たり、`steamapps/libraryfolders.vdf` か `config/libraryfolders.vdf`
  がある根をすべて採る（アンインストールの残骸、配布パッケージと Flatpak の併存がありうる）。
- **実体で重複を除く。** `realpath` した根が同じものは 1 つにする。`~/.steam/steam` は普通 native の根への
  シンボリックリンクなので、版は**実体のパス**で決める（`variantOf`: `~/.var/app/com.valvesoftware.Steam/` の
  下なら flatpak、`~/snap/steam/` の下なら snap、ほかは native）。Windows は大文字小文字を区別せずに比べる。
- **表記ゆれを吸収する。**
  - レジストリの `SteamPath` は `c:/program files (x86)/steam` のようにスラッシュと小文字で入っていることがある
    → `path.win32.normalize` してから `fs.realpath.native`（実際の大文字小文字に戻る。割り当てたネットワーク
    ドライブは UNC になりうるので、比べるのは realpath どうし）
  - vdf の中の Windows のパスは `\\` でエスケープされている → パーサーが戻す
  - 古い Linux の環境では `SteamApps` と大文字で書かれていることがある → `steamapps` が無ければ `SteamApps` を見る
- **`libraryfolders.vdf` が `steamapps/` と `config/` の両方にあるときは両方を読み、ライブラリの和集合を取る**
  （古いほうが残っていても、片方だけに載ったライブラリを落とさない。実体で重複を除く）。存在しない
  ライブラリは §5 で `missing` になるだけ
- **vdf に書かれたパスは Steam から見たパス。** Flatpak と snap ではサンドボックスの外から見た場所と違う
  ことがありうる。存在を確かめ、無ければ診断に「無い」と出す（§8）。依頼者に確かめてもらう点（§12）。

### 4.3 同じゲームが 2 つの Steam にあるとき

同じ appid が 2 つの根（たとえば native と Flatpak）にあれば、**タイルは 1 つ**にし、起動はその 1 つで行う。
選ぶのは `LastPlayed` が新しいほう、同じなら候補の順で先のほう。もう一方は診断に「重複」として出す。
どちらを選んでもタイルの id は appid のままなので変わらない（§11.1）。Windows と macOS では起動を OS に
任せる（§11.2）ので、どの Steam が起動するかは OS に登録された Steam で決まる（2 つの Steam を入れた
Windows はまれで、診断が重複を示す）。
1 つのライブラリが 2 つの根の `libraryfolders.vdf` に載っているときも、版は候補の順で先の根のものに決める
（結果が実行のたびに変わらないように）。
（両方を並べ、タイルに版の札（`FLATPAK`）を付ける案は採らない。利用者の決定 2026-12-19。§14）

### 4.4 設定

```jsonc
"steam": {
  // Steam のインストール先。空なら既定の場所を探す。指定すれば、まずここを探し、続けて既定の場所も探す
  "root": "",
  // タイルの画像: "icon"（A、既定）/ "cover"（B）/ "logo"（C）。§7.3
  "look": "icon"
}
```

**インストール先（`root`）**（利用者の決定 2026-12-19）

- 空なら §4.1 の既定の候補だけを探す。指定されていれば、**まず指定のパスを探し**、続けて既定の候補も探す
  （§4.2 のとおり全部を当たって統合する。指定が外れていても、既定の場所の Steam は見つかる。指定のパスの
  結果は診断の先頭に出る）
- **設定ダイアログの STEAM の節で変えられる**。ただし**ページからパスを受け取らない**:
  - 節には今のパス（ホームは `~`）と **CHOOSE…** と **CLEAR**（空に戻す）を置く
  - CHOOSE… は `steam.pickRoot` を呼び、**main が OS のフォルダー選択ダイアログを開く**（ダイアログの持ち主は
    elecdex のウィンドウ）。**ダイアログを開くところだけ** DISK MAP の `pickFolder`（src/main/ipc/diskmap.ts）と
    同じ形。DISK MAP は選んだフォルダーを自分のカタログのファイルに入れるが、STEAM は `settings.json` に書く
    （`SettingsHandle.write`。§3.4）
  - main は選ばれたフォルダーを確かめる: `realpath` して、`steamapps/libraryfolders.vdf` か
    `config/libraryfolders.vdf` がある（`SteamApps` も）。無ければ書かずに `{ problem: 'no Steam library here' }`
    を返し、節に出す。あれば main が `SettingsHandle.write` で `settings.json` の `steam.root` に書き、ページは設定の変化（`settings.changed`）として受け取る
  - CLEAR は `steam.clearRoot`（引数なし）で、main が空にする
  - なぜ: ランチャーの `items` と同じ理由（architecture.md のランチャーの項: ページが変えられるパスは、ページが
    読ませられるフォルダーになる）。パスを決めるのは、ページが偽れない OS のダイアログでの利用者の操作だけにする
- `applySettingsPatch` には `root` を足さない（足していない値は `...current` のまま残ることを確認済み）。
  ユニットテストで固定する。`settings.json` を手で書き換えてもよい（読むときに zod で検証: 文字列、4,096 文字まで）
- テストでは OS のダイアログを開かない。`steam.pickRoot` にスタブの分岐は**置かない**: e2e は DISK MAP と同じく、
  テストの側から `dialog.showOpenDialog` を差し替える（tests/e2e/support/os.ts の `pickerAnswers(app, 偽の根)`。
  ipc.spec.ts は既定ですべての選択を取り消しにしている）。こうすると本物の確かめと書き込みの経路を通る

**画像の種類（`look`）**（利用者の決定 2026-12-19: 設定で変えられ、既定は A）

- 設定ダイアログの STEAM の節に `ICON / COVER / LOGO` の切り替え。これはパスではないので、ページからの patch で
  変えてよい（`applySettingsPatch` に `steam.look` だけを足す）。値は 3 つの列挙で、それ以外は既定に戻す
- アプリ全体で 1 つ（ペインごとではない）。ペインごとにしたくなったら、ペイン状態で上書きする形を後から足せる

`steam.root` か `steam.look` が変わったらペインは描き直す（`root` は候補から作り直す。ランチャーが
`appearance.settings.launcher` を見ているのと同じ）。並び順などペインの選択は設定でなくペイン状態
（`widgetState.patch`）に持つ。

## 5. 一覧（library.ts）

### 5.1 読み方

1. 各根の `libraryfolders.vdf` からライブラリのパスを得る（新旧 2 形式。根自身を含める）。同じ実体のライブラリは 1 つに
2. 各ライブラリの `steamapps` を `readdir` し、`^appmanifest_(\d+)\.acf$` に合うものだけを読む
   （`.acf.tmp.save` などの一時ファイルは名前で外れる）
3. acf から `appid`、`name`、`installdir`、`StateFlags`、`SizeOnDisk`、`LastPlayed`、`InstalledDepots`（あるかと空か）を取る。ファイル名の appid と
   中の `appid` が違えば壊れたものとして外す
4. 除外（§5.2）、統合（§4.3）

**大きさの上限**: vdf・acf は 1 ファイル 1 MB まで（普通は数 KB）。超えたものは読まずに診断へ。
ライブラリは 64、acf は 1 ライブラリ 5,000 まで。

### 5.2 除外の規則（一覧に出さないもの）

| 規則 | 理由 |
|---|---|
| 初回のインストールが終わっていない: `StateFlags` に 4（完全にインストール済み）のビットが無く、**かつ** `InstalledDepots` が無いか空 | 初回のダウンロード中。起動できない。インストール済みのゲームは更新中に 4 のビットが消えることがある（たとえば 1026 = 更新が要る + 更新を開始。未確認）ので、ビットだけでは決めない。一度でもインストールが終わったゲームは `InstalledDepots` を持つはず（未確認）。「`common/<installdir>` が無い」は使わない: Steam はダウンロードの初めにそのフォルダーを作って容量を取るはずで（未確認）、初回のダウンロード中でもほとんど成り立たない。§12 の 7 で、ダウンロード中の acf を 1 つ取っておいてもらい確かめる（`BytesDownloaded` < `BytesToDownload` も見比べる） |
| ゲームでない道具: `common/<installdir>/toolmanifest.vdf` があるもの（Proton・Steam Linux Runtime などの互換ツールが持つはず。未確認）、appid の表（Steamworks Common Redistributables の 228980 など、`toolmanifest.vdf` を持たないもの）、名前の型（`^Proton( |$)`、`^Steam Linux Runtime`、`^Steamworks Common Redistributables$`） | Linux では Proton が何本も入る。`toolmanifest.vdf` で分かれば、新しい版が出るたびに表を直さなくて済む。表は実装時に公開情報で確かめ、`library.ts` の 1 か所に置く。`stat` が 1 ゲームに 2 回（`toolmanifest.vdf` と `music/<installdir>`。`music/` があるときはさらに `common/<installdir>` の 1 回）増えるので、acf の mtime と大きさが変わったときだけ見る |
| サウンドトラック: `music/<installdir>` がフォルダーで、`common/<installdir>` が無いもの（ゲームとサウンドトラックが同じ installdir でも、ゲームを隠さない。Steam はサウンドトラックを `common/` でなく `music/` に入れ、アプリとして acf を書く。依頼者の実機で 2 本がタイルになっていた、2026-12-19） | 起動するものが無い。SteamVR のように道具の扱いだが `toolmanifest.vdf` を持たないものは出す（利用者の決定 2026-12-19: 出しておくと便利なため仕様とする） |
| 名前の無いもの、appid が数でないもの | 壊れたファイル |

除外した件数は理由ごとに数えて診断に出す。インストール済みで更新待ち・更新中・一時停止のビット（2、4 の欠け
など）が立つものは**出す**（タイルに `UPDATE` の札。起動すると Steam が更新してから始める）。
`LastPlayed` は秒（Unix 時刻）。

### 5.3 並び順と絞り込み（shared/steam/sort.ts）

- **RECENT**（既定）: `LastPlayed` の新しい順。遊んだことが無い（0）ものは後ろに名前順。Steam 自身で
  遊んだものも反映される（elecdex の起動回数は数えない）
- **A–Z**: 名前順（`localeCompare`、大文字小文字を区別しない。先頭の `The ` は無視しない: Steam と同じ）
- 選んだ並びはペイン状態に持つ
- 絞り込み: 名前の部分一致（大文字小文字・全角半角を区別しない）。Enter は先頭を起動

### 5.4 いつ読むか: DOCKER と同じ「見えている間だけの購読」

**購読の形は DOCKER ペインと同じ**（src/main/ipc/docker.ts、DockerWidget.svelte）。一覧を問い合わせる
`list` と、変わったことだけを知らせる `changed` の 2 往復はやめ、main が**ボード**（`SteamBoard` =
`{ rev, state: 'scanning' | 'ok' | 'missing', games }`。`rev` は送るたびに 1 つ進む通し番号。§6.3）を配る。
**DOCKER と違う点**: DOCKER は購読の要求に手元のボードを**そのまま**送る（src/main/ipc/docker.ts の
`subscribe`: `watcher.board()`）が、STEAM は手元のボードを送るときも `{ ...board, rev: ++rev }` と**番号を進める**。
同じ `rev` で送ると、裏のタブの間に Steam が取ってきた画像が、表に戻しても出ない（ページの `forgetMissing` が
何もせず、走査し直しても一覧の値が同じなら新しいボードも送られないため）。同じページの 2 枚目のペインは、
preload の `keyedSubscriptions` が持つ同じボードを受けるので、これでも忘れるのは 1 回

- **ページ**: `const visible = $derived(seen(inTab))` と
  `$effect(() => (visible ? window.elecdex.steam.subscribe(receive) : undefined))`。**見えていないペインは
  購読しない**ので、裏のタブにマウントしたペインが Steam のファイルを読ませることはない
- **preload**: 既存の `keyedSubscriptions`（src/preload/index.ts）で、ページの中の購読を数え、最初の 1 つで
  `steam.subscribe` を送り、最後の 1 つが去ったら `steam.unsubscribe` を送る。1 ページに 2 枚（ディスク上の
  レイアウトのペイン 2 枚）でも、1 枚閉じて監視が外れることはない（ペインがあるとショートカットもピッカーも
  そのペインへ行くので、ペインとポップアップは同時に出ない。実装時に分かった）
- **main**: `PageSubscribers` でページを持ち、`whenPageGoes` で外す。`subscribe` が来たら手元のボードを
  すぐそのページへ送り（初めてなら `scanning` を送って走査を始める）、購読が 0 から 1 になったら走査し直して
  監視を始め、0 になったら監視をやめる

| 契機 | すること |
|---|---|
| 購読が 0 から 1 になったとき（どれかのペインが見えるようになった） | 走査し直し、違えば `steam.update` |
| 見えている間の変化 | 見つかったライブラリの `steamapps` だけを見る（下の「監視するもの」）。acf か `libraryfolders.vdf` が変わったら、そのライブラリを 2 秒に 1 回まで**増分で**読み直し、違えば `steam.update` |
| `settings.json` の `steam.root` が変わったとき（購読中） | 候補から作り直す |
| 購読が 0 のとき | 読まない、見ない |

**走査は同時に 1 つだけ**（`service.ts` が `scan-queue.ts` の純粋な直列化を使う。`ipc/steam.ts` は表と
`PageSubscribers` だけ）。走査を始める契機（購読が 0 から 1、監視の通知、`steam.root` の変化、カタログに無い id での
走査し直し）は重なりうる:

- 走査中に来た要求は印を 1 つ立てるだけで、終わってから**1 回だけ**走査し直す（何度来ても 1 回）
- 走査には世代の番号を付け、始めた後に `steam.root` が変わった走査の結果は捨てる（古い根の一覧で
  新しい一覧を上書きしない）
- カタログに無い id の `launch` は、走査中ならその走査の終わりを待ち、そうでなければ 1 回走査してから引く
- 購読が 0 になったら、走っている走査は最後まで走らせ、結果はボードに入れるだけで配らない
- `onChange` は設定の**どの変更でも**呼ばれる（テーマを変えても）。`steam.root` の値を前回と比べ、
  変わったときだけ候補から作り直す。`steam.look` はページだけの話で、main は何もしない

**監視は最適化で、保証は「見えるようになったときの読み直し」**。ネットワークや FUSE のマウントでは変化が
届かないことがある。

- 監視は file ペインの `DirWatches`（src/main/fs/dir-watches.ts）を**その場所のまま**使う。フォルダーごとに
  1 つの監視、まとめての通知、開いていた監視の失敗（ドライブを外した、Windows の EPERM）で閉じて 2 秒後に
  開き直す、を既に持つ。**ただし `fs.watch` の `error` を拾うのは `DirWatches` ではなく、渡す側の `watch` の
  実装**（file ペインは src/main/ipc/fs.ts の `watch`: `persistent: false` で開き、`watcher.on('error')` で閉じて
  `onError()` を呼ぶ）。STEAM はファイル名で絞るために自分の `watch` を渡すので、同じ 2 つを自分で持つ
  （`src/main/steam/watch.ts`。下の「ファイル名で絞る」）。拾い損ねると、ドライブを外したときなどに未処理の
  `error` イベントで main が落ちる。まとめる時間は今は
  定数（200 ms）なので、コンストラクターの選択肢にして STEAM は 2 秒を渡す（file ペインは既定の 200 ms のまま）。
  `DirWatches` のまとめ方は**最初の通知から数える**（`changed`: タイマーが無いときだけ張る）ので、Steam が
  ダウンロード中に acf を書き続けても、通知は 2 秒に 1 回で、止まらずに届く

#### 監視するもの（重複と無駄を省く）

- **見るのは、見つかったライブラリの `steamapps` フォルダーだけ**。実体（`realpath`）で重複を除いた集合。
  根の `steamapps` は根自身のライブラリでもあるので、1 つに数える。`steamapps/libraryfolders.vdf` もこの
  フォルダーにあるので、ライブラリの増減もここで分かる
- **`config/` は見ない**: `config/` には `config.vdf` など、Steam が遊んでいる間も頻繁に書き直すファイルが
  同居し、通知の大半が無駄になる。`config/libraryfolders.vdf` は、見えるようになったときの読み直しと、根の
  `steamapps` の通知のときに mtime と大きさを比べて読む。Steam がライブラリを足したとき `steamapps/` の側も
  書き直すかは未確認（§12 の 14）。書き直さなければ、新しいライブラリはペインが次に見えたときに出る
- **ファイル名で絞る**（`src/main/steam/watch.ts`）: 判定は純粋な関数 `isListFile(name)` にしてユニット
  テストし、`fs.watch` を包む部分は ipc/fs.ts の `watch` と同じ形にする（`persistent: false`、`error` で
  `close()` して `onError()`）。STEAM が `DirWatches` に渡す `watch`（`DirWatchDeps.watch` は差し込みなので
  `DirWatches` は変えない）が `fs.watch` の通知のファイル名を見て、`appmanifest_<数字>.acf` と
  `libraryfolders.vdf` のときだけ `onChange` を呼ぶ。`steamapps/` の下の `downloading/`・`temp/`・
  `shadercache/`・`workshop/`・`compatdata/` などの出入り（ダウンロード中やゲーム中に多い）は捨てる。ファイル名の
  来ない通知（`filename` が null の OS・ファイルシステム）は、念のため変化として扱う。Steam が一時ファイルに
  書いてから名前を変える場合、通知は一時ファイルの名前と最終の名前の 2 つで来るが、最終の名前が合えば通る。
  **どの OS でも大文字小文字を区別せずに比べる**（`AppManifest_…` も通す）。`watch.ts` は `platform/` の外なので
  OS を見ない（§3.2）。Steam の acf の名前はもともと小文字なので、Linux で区別しなくても困らない
- **再帰しない**: `common/` の下（ゲーム本体）は見ない。`fs.watch` は `recursive` なしで開く
- **見つからないライブラリは見ない**: 無いフォルダーを渡すと、`DirWatches.open` は失敗を黙って捨て
  （dir-watches.ts の `open`）、`sync()` のたびに開こうとし直すだけになる（2 秒ごとの開き直し `REOPEN_MS` は、
  開いていた監視が失敗したときの 1 回だけ）。`missing` のライブラリは監視の対象から外し、次にペインが
  見えるようになったときの読み直しに任せる
- **見ている間にライブラリが消えたとき**（ドライブを外した）: 監視が失敗すると `DirWatches` はすぐ `notify` し、
  2 秒後に開き直そうとする。STEAM はその `notify` で読み直し、フォルダーが無ければそのライブラリを `missing`
  にして `active()` から外す。2 秒後の開き直しは `active()` に無いので行われない（dir-watches.ts の `failed`）
- **画像のフォルダーは見ない**: librarycache と `hicolor` は監視しない。「画像なし」は次の `steam.update` まで
  しか覚えない（§6.3）。ページも、ボードを受けるたびに「画像なし」を忘れて求め直す（§6.3 の `forget`）ので、
  後から Steam が取ってきた画像は、次に一覧が変わったときか、次に見えたときに出る
- **購読が 0 なら 1 つも開かない**。ペインとポップアップ、2 つのウィンドウが同時に見ていても、main の
  監視は 1 組（`PageSubscribers` で数え、`DirWatches` の `active()` はライブラリの集合を返すだけ）
- 監視の数は「見つかったライブラリの数」（多くて数個。上限 64）。診断の `watching` の行に並べる

#### 通知を受けたときの仕事（増分）

- `DirWatches` の通知にファイル名は来ないので、**そのライブラリだけ**を `readdir` し、`appmanifest_*.acf` の
  `stat` で mtime と大きさを前回と比べ、変わったもの・増えたもの・消えたものだけを読む。ほかのライブラリは
  触らない。`toolmanifest.vdf` の `stat` は、acf が変わったゲームだけ
- ダウンロード中は Steam が 1 つの acf を数秒ごとに書き直すので、2 秒に 1 回、そのライブラリの `readdir` と
  acf の数だけの `stat` と、書き直された acf 1 つの読み取りが走る。1 ライブラリ 300 本で数 ms の見込み。
  実装時に架空の 300 本で測って decisions.md に書き、Windows で 1 回 20 ms を超えたら、`DirWatchDeps.watch` の
  ファイル名を `DirWatches` の通知まで通す形を考える
- 同じ appid の acf の中身が変わっても、一覧に出る値（名前・`StateFlags` の判定・`LastPlayed`・大きさ）が同じなら
  `steam.update` を送らない（ダウンロードの進み具合だけの書き直しでは、ページは何も描き直さない）
- `libraryfolders.vdf` の mtime か大きさが変わったときだけ、ライブラリの集合を作り直し、`DirWatches.sync()`
  で監視を足し引きする

#### 開いているペインにゲームが現れるまで（§12 の 8 で確かめる）

| Steam の操作 | Steam が書くもの（未確認を含む） | ペイン |
|---|---|---|
| ゲームのインストールを始めた | `appmanifest_<appid>.acf` を作る（`StateFlags` に 4 が無く、`InstalledDepots` が空） | 通知は来るが、§5.2 で除くので出ない |
| ダウンロード中 | 同じ acf を書き直し続ける | 2 秒に 1 回増分で読むが、一覧の値が変わらないので `steam.update` は送らない |
| インストールが終わった | acf を書き直す（4 が立ち、`InstalledDepots` が入る） | 2 秒以内に読み直し、タイルが現れる（`steam.update`） |
| アンインストール | acf を消す | 2 秒以内に消える |
| 別のライブラリへ移動 | 片方の acf を消し、もう片方に作る | 両方のライブラリを見ているので、2 秒以内に移る |
| ライブラリを足した | `libraryfolders.vdf` を書き直す | `steamapps/` の側が書き直されれば 2 秒以内に監視も足す。されなければ次に見えたとき |
| ペインが裏のタブ・最小化の間に起きた変化 | — | 見えるようになったときの読み直し（すべてのライブラリを増分で）で反映 |

**ディスクに一覧を残さない**（ランチャーの `launcher-catalog.json` に当たるものを作らない）。ランチャーが残す
のは Windows の走査が PowerShell 込みで 1.3 s かかるからで、Steam の走査はテキストを数十〜数百読むだけ。
実装時に架空の 300 本で測り、Windows で 100 ms を超えたら考え直す（decisions.md に実測を書く）。
レジストリの読み取り（§3.3）は 1 起動に 1 回なので、走査のたびの `spawn` は無い。

**`watching()`**（e2e の後片付けの確認用、§4.1 of architecture.md）は、購読するページがあれば `['board']`、
無ければ `[]`。Steam が見つかったかどうかによらない（DOCKER の `['engine']` と同じ形）。既定のスタブは
「Steam なし」なので、見ているフォルダーの並びを答えると、見えている間も `[]` になってライフサイクル契約が
「購読していない」と読んでしまうため。見ているフォルダーの並びは診断（§8）の側に出す。

e2e に「1 ページに 2 枚、1 枚閉じても購読が続く」を置く。

## 6. 画像（art.ts）

### 6.1 探す場所

librarycache の配置は**非公開の仕様**で、版によって違う。両方を見る:

| 配置 | 正方形のアイコン | 透過のロゴ | カバー（縦長） | ヘッダー（横長） |
|---|---|---|---|---|
| 古い（平ら） | `<appid>_icon.jpg` | `<appid>_logo.png` | `<appid>_library_600x900.jpg` | `<appid>_header.jpg` |
| 新しい（appid ごとのフォルダー） | `<appid>/<ハッシュ>.jpg`（40 桁の hex の名前） | `<appid>/logo.png` | `<appid>/library_600x900.jpg` | `<appid>/header.jpg` |

新しい配置ではさらにハッシュ名のサブフォルダーの下に置かれることがある（版による）。`<appid>/` の下は 1 段まで
降りて探す。**どれも実機で確かめる**（§12）。

**実機で分かったこと（2026-12-19、作者の Windows の Steam、78 本）**: ロゴとカバーは言語ごとの名前でも置かれる
（`logo_japanese.png`、`library_capsule_japanese.jpg`。それぞれハッシュ名のフォルダーに 1 つずつ）。カバーは
新しいゲームでは `library_capsule.jpg` という名前になっている（`library_600x900.jpg` 16 本、`library_capsule*.jpg`
7 本）。そこで:

- ロゴとカバーは `<名前>_<言語>` → `<名前>` → ほかの言語の `<名前>_<言語>` の順に探す。カバーの名前は
  `library_600x900` と `library_capsule` の両方。ほかの言語は appid のフォルダーの中だけで探す（平らな
  librarycache を一覧すると数千件になる）
- 言語は、そのゲームの acf の `UserConfig` の `language`（Steam がそのゲームに使う言語）。小文字の英字だけを
  受け付け、それ以外は無いものとする（ファイル名の一部になるため）
- ロゴが見つかったとき、ページは**タイルの名前を出さない**（ロゴが題名そのもののため。ボタンの名前には残す）。
  ロゴが無くアイコンで代用したときは名前を出す。main は画像に `logo` かどうかを添えて返す（`SteamArt`）
- ゲームの名前は acf の `name` のまま。Steam のライブラリの表示にある言語別の副題（例: `- お絵かき人狼`）は
  acf には無く、`appcache/appinfo/appinfo_<2 桁>.vdf`（新しい Steam ではこの名前に分かれたバイナリの vdf）の
  `name_localized` にある。**読まない（利用者の決定 2026-12-19、見送り）**: 143 ファイル・387 KB で全部読んでも 20 ms と速さは問題にならないが、形式は非公開で（先頭の印 `0x0756442A` は資料のある `…28`・`…29` と違い、ファイルが分かれたのも最近）、Steam の更新でいつ壊れてもおかしくない。テストは自分で解いた形式の架空のファイルでしか書けず本物との食い違いを見つけられない。得られるのは名前の言語別の副題だけで、ペインの役目（見分けて起動する）は acf の `name` で足りる

- 正方形のアイコンは、分かっている限り **32×32 の不透明な JPEG**（黒地のものも多い。未確認）。ハッシュ名の
  JPEG が複数あることもありうるので、名前だけで決めず、**小さな正方形のもの**をアイコンとする。寸法は
  JPEG の頭（SOF のマーカー）から読む。画像を解かないので main は止まらない（純粋な関数で、テストできる）
- **Linux では透過のある大きなアイコンがあるかもしれない**: Steam がデスクトップのショートカットを作ると、
  `<データの場所>/icons/hicolor/<size>/apps/steam_icon_<appid>.png` も置くはず（未確認）。**場所は OS ではなく
  Steam の版ごとに違う**ので、`SteamPlatform` に `artDirs(realRoot, variant, deps): string[]` を足し、根と版ごとに返す
  （`deps` は §3.2 の `PlatformDeps`。ホームと `XDG_DATA_HOME` を読むため）:

  | 版 | 探す `hicolor`（この順。どれも未確認） |
  |---|---|
  | native | `$XDG_DATA_HOME/icons/hicolor` → `~/.local/share/icons/hicolor`（違うときだけ。§4.1 と同じ扱い） |
  | flatpak | `~/.var/app/com.valvesoftware.Steam/data/icons/hicolor`（Flatpak の Steam の `XDG_DATA_HOME` は `…/data`）→ `~/.var/app/com.valvesoftware.Steam/.local/share/icons/hicolor` |
  | snap | `~/snap/steam/common/.local/share/icons/hicolor` |
  | windows・mac | 無し（空の配列） |

  ゲームの画像は、そのゲームを採った根（§4.3）の版の場所だけを見る。A 案では、あればこれを先に使い、
  `shape="mask"` でランチャーと同じ切り抜きで描く（ぼやけない）。名前は検証済みの appid と固定の形から
  組み立て、大きいほうの寸法から順に探す
- 32×32 は 2rem のタイル（高 DPI で 56〜64 画素）では引き伸ばしになり、ぼやける。カバーの中央を正方形に
  切り出す代わりの案は、`nativeImage` での加工が要るので**初版では作らず**、依頼者の感想を聞いてから（§14）

### 6.2 どれをタイルに使うか

タイルに使う画像の種類は見た目の選択で、モックで 3 案を描いて比べる（§7.3、§14）。案に応じて
`art.ts` の「選ぶ順番」の表だけが変わり、無ければ次へ、最後はモノグラム。

### 6.3 読み方と安全

- パスは**検証済みの appid（数字だけ）と固定の名前**から組み立てる。ページから名前やパスは受けない
- `realpath` した実体が `librarycache` の中か、platform の `artDirs` が返した場所（Linux の `hicolor`。§6.1）の中に
  あることを確かめる（シンボリックリンクで外へ出ない）
- **型はファイルの先頭のバイトで決める**（拡張子で決めない）: `FF D8 FF` なら `image/jpeg`、PNG の署名
  （ランチャーの icon-store.ts の `PNG_SIGNATURE` と同じ 8 バイト）なら `image/png`、どちらでもなければ捨てる
- **どの案でも main では縮めない**: **バイトをそのまま読んで** `data:` URL で渡し、画像の解読と縮小は
  Chromium が描く側で行う。main で `nativeImage` を使わないので、同期の処理も、1 枚ずつ流す工夫も、その
  時間の計測も要らない。上限は A のアイコン 256 KB、B のカバーと C のロゴ 1 MB（カバーは 600×900 で
  100 KB 前後）。超えたものは読まない。CSP（`img-src 'self' data:`）は変えない。ファイルの読み取りは `fs.promises`
- **ページのキャッシュに上限は付けない**: A 案は数 KB × 数百本で足りる。B 案のカバー（100 KB 前後）を数百本
  開いても数十 MB で、ペインを閉じれば捨てる。上限を付けて古いものを捨てると、今のランチャーの
  IntersectionObserver は一度見えたタイルの監視をやめる（LauncherWidget.svelte の `observer.unobserve`）ので、
  捨てた画像が二度と求められず、モノグラムのまま戻らない。後で上限が要ると分かったら、`lazyArt` の観察を
  「見えるたびに、無ければ求める」形に変えてから付ける（§7.2）
- 1 枚ずつ、タイルが見えたときに id で要求する（ランチャーと同じ。`IntersectionObserver` と下へペイン半分の先読み）
- **キャッシュ**: main のメモリに data URL を、id と元のファイルの mtime・大きさの組で覚える（上限 1,000 件。
  購読が 0 になったら捨てる）。「画像なし」は次の `steam.update` までしか覚えない（Steam が後から画像を
  取ってくる）。**ディスクには残さない**: ランチャーの `launcher-icons/` は PowerShell を避けるための
  もので、ここでは元の画像がもう Steam のディスク上のキャッシュにある
- **ページのキャッシュ**（`lazyArt`、§7.2）: 画像のあるものはページ内で 1 回だけ求める。**「画像なし」
  （`null`）は覚え続けない**: ページ全体で共有するキャッシュが `null` を持ったままだと、main が忘れても
  ページはもう求めない（タイルは `unobserve` 済み、ペインを開き直しても `has(id)` が真）。そこで:
  - `lazyArt` は `forget(filter)` を持つ（ランチャーの `forgetLauncherIcons` を一般化したもの。ランチャーは
    `forget(() => true)` で今と同じ）
  - **求め中の答えと競合しない**: `lazyArt` は世代の番号を持ち、`forget` のたびに 1 つ進める。要求は出した
    ときの世代を持ち、答えが届いたとき世代が変わっていれば**捨てる**（キャッシュに入れない）。`forget` は
    求め中の印も消すので、新しい世代の要求が出直す。これで「`forget` の前に出した要求の古い `null` が後から
    届いてキャッシュに入り、タイルは `unobserve` 済みで画像が出ない」が起きない
  - `forget` は、描かれている該当のタイルを `IntersectionObserver` に**もう一度 `observe`** する（`observe` は
    最初の交差の通知をすぐ出すので、見えているタイルはその場で求め直す）。そのため `lazyArt` は描かれている
    タイルの要素と id を覚える
  - **タイルの登録と解除**: `lazyArt` はタイルに付ける Svelte のアタッチメント（`{@attach art.tile(id)}`）を
    返し、その始まりで要素と id を登録して `observe`、終わり（絞り込みで消えた、アンマウント）で登録を外して
    `unobserve` する。切り離された要素を持ち続けたり、それに `observe` したりしない
  - **1 つのボードに 1 回**: `lazyArt` はページで共有するので、STEAM のペインが 2 枚（レイアウトの 2 枚）
    あってもペインごとに `forget` を呼ばない。main はボードに通し番号 `rev` を付け（`SteamBoard` の
    `rev`。送るたびに 1 つ進める）、ページの `widgets/steam/art.ts` の `forgetMissing(rev)` が、前回と同じ
    `rev` なら何もしない。各ペインはボードを受けたらこれを呼ぶだけ（購読が 0 から 1 になったときも、main は
    手元のボードをすぐ送るので、これで足りる）
  - `rev` は「ボードの版」ではなく「**送るたびに進む番号**」。購読の要求に応えて手元のボードを送るときも進める
    （§5.4 の DOCKER と違う点）。そうしないと、表に戻したとき `forgetMissing` が何もしない
  - ボードは一覧に出る値が変わったときにしか送られないので、ダウンロード中に「画像なし」を 2 秒ごとに求め直す
    ことにはならない
  - 画像が差し替わった（Steam が別の画像を取ってきた）ものは、ページを読み直すまで古い画像のまま。
    毎回 mtime を見るにはゲームごとに `stat` が要るので、初版ではこれを許す

## 7. アイコンのテーマ色（ランチャーと共通）

### 7.1 今のランチャー

`LauncherWidget.svelte` の `.glyph`（decisions.md「ランチャーのアイコン色」、2026-11-02 の 2 項）:

- アイコン自身をマスクにしてアクセント色の背景を切り抜き、グレースケールにしたアイコンを乗算で重ねて陰影を残す
- `data-icons="tinted"`（既定）/ `"ink"`（アクセントの明度 25 % 未満: Paper・Black。スクリーンで重ねる）/
  `"color"`（`effects.iconTint: false`: Business。元の色）。判定は `iconLook`（shared/theme.ts）だけ
- ホバー・フォーカスで元の色。押下の点滅ではアイコンが反転色に。画像が無ければモノグラム

### 7.2 共通の部品

アイコンだけでなく、タイルまわりをまるごと切り出す（コピーすると、格子・タイル・点滅の CSS 約 120 行、
`blink()` の約束、IntersectionObserver の効果、画像のキャッシュが二重になる）。

| 部品 | 中身 |
|---|---|
| `widgets/common/AppIcon.svelte` | `<AppIcon src name shape testid />`。`.glyph`・マスク・グレースケール・`ink`・`color`・モノグラム |
| `widgets/common/AppTile.svelte` | ボタン（`data-press="off"`、`data-app-tile`）、点滅の class、`AppIcon`、名前（2 行）、札のスニペット（`badge`）。**`aspect`**（`'square'` 既定 / `'portrait'`: B 案の 2:3。画像の枠の縦横比と大きさを CSS 変数で変える。ランチャーは渡さない）。**省略できる `title`**（ランチャーは今のツールチップをそのまま渡す）と、**省略できる詳細カードのスニペット**（STEAM が `GameCard` を渡す）。HoverCard を import するのは `GameCard.svelte` の側（hover-card.test.ts は `../common/HoverCard.svelte` を import するファイルを数えるため） |
| `lib/lazy-art.svelte.ts` | `lazyArt(fetch: (id) => Promise<string \| null>)` が、ページ内で共有する `SvelteMap` と「見えたら求める」効果（`rootMargin` でペイン半分の先読み）を返す工場。ランチャーの `icons.svelte.ts` はその 1 つの実例。今のランチャーと同じく、見えたタイルは `unobserve` する（キャッシュから消さないので、それで足りる。§6.3） |
| `lib/tile-blink.svelte.ts` | ランチャーの起動の点滅（600 ms、終わりを待てる約束、アンマウントで終える）。今は部品の `$state`（`blinking`・`endBlink`・`gone`）で書かれているので、runes のファイルの工場 `tileBlink()` が `{ blinking, blink(id), dispose }` を返す形にする。押下の点滅の `lib/blink.ts`（`CHOICE_BLINK_MS` = 300 ms）とは別のもの |

**CSS のスコープ**: ホバー・フォーカス・押下・点滅はタイル（祖先）の状態なので、`AppIcon` の中で
`[data-app-tile]:hover .glyph` と書くと Svelte のスコープが付き、祖先がコンポーネントの外にあるため
「使われていない」として消される。**`:global(...)` で祖先を書く**:

```css
:global([data-app-tile]:hover) .glyph, :global([data-app-tile]:focus-visible) .glyph { background: transparent; }
:global([data-app-tile]:active) .glyph, :global([data-app-tile].blinking) .glyph { animation: glyph-blink 100ms linear infinite; }
```

ランチャーが既に `:global(:root[data-icons="ink"]) .glyph img` で使っている書き方。`ink` の規則をホバーの
規則より前に置く順番（同じ詳細度で、後のホバーが勝つ。LauncherWidget.svelte の注釈）も保つ。
`data-testid="launcher-icon"` は `testid` で渡し、ランチャーの spec を変えない。

- `shape="mask"`: 今のランチャーと同じ（透過のある画像向け）
- `shape="flat"`: マスクをかけず、グレースケールの乗算（`ink` ではスクリーン）だけ。**透過の無い JPEG 向け**。
  マスクをかけると画像全体がアクセント色の長方形になるため（§7.3）
- ランチャーは `shape="mask"` だけを使い、**見た目も振る舞いも変えない**。切り出しは独立したコミットにする。
  jsdom はホバーも合成も描かないので、コンポーネントのテストは class と属性まで。**見た目の守りは前後の
  スクリーンショット**（テーマ 6 種の `gen:screenshots`、ランチャーのホバーと点滅の 1 枚ずつ）と既存の
  ランチャーの e2e

### 7.3 Steam の画像の描き方の 3 案（モックで比較）

| 案 | 画像 | 描き方 | 見え方 |
|---|---|---|---|
| **A. アイコン** | Linux は `hicolor` の PNG（§6.1）→ 正方形のアイコン（JPEG）→ 無ければロゴ | `mask`（`hicolor` の PNG）/ `flat`（JPEG） | ランチャーと同じ大きさのタイル。アクセント色の濃淡の小さな正方形。数が多くても一覧性が高い |
| **B. カバー** | 縦長のカバー（JPEG） | `flat` | Steam のライブラリのような縦長のタイル（2:3）。大きく見栄えがするが、1 画面に入る数は A の 1/3 ほど |
| **C. ロゴ** | 透過のロゴ（PNG）→ 無ければアイコン | `mask`（ロゴ）/ `flat`（アイコン） | ランチャーと同じ切り抜き。ロゴは横長の文字なので、2rem のタイルでは小さく読みにくい |

**3 つとも作り、設定 `steam.look` で選ぶ。既定は A**（利用者の決定 2026-12-19。§4.4）。A はランチャーと並べて
違和感が無く、5 画面の HUD に何十本も並べる使い方に合う。どの案も画像はバイトのまま渡す（§6.3）ので、
B・C のために main の処理は増えない。B はタイルが縦長（2:3）になり、格子の寸法が変わる（モックの B のとおり）。
そのため `AppTile` は**最初から** `aspect`（`'square'` 既定 / `'portrait'`）を引数に持つ（§7.2）。

## 8. 診断（依頼者が離れた場所から調べるため）

### 8.1 中身（main が作る `SteamDiagnostics`）

```
elecdex 0.1.14-beta.1 · linux · deb package · steam pane
runs      steam → /usr/games/steam (fixed path; not on PATH)
steam://  → Steam
candidates
  settings      (none)
  ~/.steam/steam            → ~/.local/share/Steam (native)   ok
  ~/.local/share/Steam      native    duplicate of ~/.steam/steam
  ~/.var/app/com.valvesoftware.Steam/.local/share/Steam  flatpak  absent
  ~/snap/steam/common/.local/share/Steam                 snap     absent
libraries
  ~/.local/share/Steam      native   38 games
  /mnt/games/SteamLibrary   native   missing (listed in libraryfolders.vdf)
watching  ~/.local/share/Steam/steamapps
vdf   libraryfolders: new format · manifests: 43 read, 38 with LastPlayed
games 38 shown · hidden: 4 tools, 0 soundtracks, 1 not fully installed, 0 broken, 0 too big, 0 duplicate
art   layout: per-appid folders (2 in hash subfolders) · 32 icons · 6 none
```

- 候補ごとの結果: `ok` / `absent`（フォルダーが無い）/ `no libraryfolders.vdf` / `unreadable`（権限など）/
  `too big` / `duplicate of …`
- ライブラリごとの結果と本数、除外の理由ごとの件数
- 遠くから調べるための手がかり: vdf の形式（新旧）、acf のうち `LastPlayed` を持つ数、librarycache の配置
  （平ら・appid ごと・ハッシュのサブフォルダーの数）と画像の有無の数、起動に使うプログラムの実際のパス
  （PATH で見つけたもの。native の版なのに snap の `steam` が当たっている、などが分かる）、elecdex の入れ方
  （deb・AppImage・インストーラー。AppImage は環境変数 `APPIMAGE` で分かるが、deb とそれ以外の見分け方は
  未確認: 実行ファイルの場所で見る案）
- **画像の調べは ⓘ か COPY を押したときだけ**走る（ふだんの画像はタイルが見えたときに 1 枚ずつで、全体の
  数は分からないため）。調べるのは**一覧に出ているゲームの appid だけ**（librarycache には持っている・見た
  ことのあるすべてのアプリのフォルダーがあり、数千になりうる）
- 監視しているフォルダーの並び（`~` に置き換えたもの）も載せる（`watching()` は `['board']` だけなので）
- **ホームは `~` に置き換える**。さらに、OS のユーザー名と同じパスの区切りはどこにあっても `<user>` に置き換える
  （`/media/<user>/…`、`/run/media/<user>/…`、`D:\Users\<user>\…`。Windows では大文字小文字を区別しない）。
  **置き換えは main が `SteamDiagnostics` を作るときに行う**（`src/main/steam/redact.ts`。ホーム・ユーザー名・
  大文字小文字を区別するかを引数で受ける純粋な関数。区別するかは `SteamPlatform.pathsIgnoreCase` が答え、
  `redact.ts` は OS を見ない）。ページに生のユーザー名やホームのパスは渡らない
  アカウント id・ゲームの名前は入れない（そのまま公開の issue に貼られる）。それ以外のパス（`/mnt/games/…`）は
  そのまま出るので、画面に「パスが含まれる」と添える
- テキストにする関数は `shared/steam/diagnostics.ts`（純粋。**整形だけ**で、置き換えはしない。ページは
  ユーザー名も OS も知らない）。main の `watching()` とは別のもの（あちらは
  e2e の後片付けの確認用）

### 8.2 出す場所

| 状態 | 表示 |
|---|---|
| Steam が見つからない | ペイン全体が診断（「steam not found」と候補の一覧）と **COPY**、**LOOK AGAIN**（今すぐ探し直す。見つからない間は監視するフォルダーが無いため。ショートカットはここにフォーカス） |
| 見つかった | 状態行の右に小さく `2 libraries · 5 hidden ⓘ`。押すと診断がペインの中に開く（もう一度押すか Escape で閉じる）。**COPY** はその中 |

COPY は `navigator.clipboard.writeText`（PaneFault の COPY DETAILS と同じ経路。クリップボードの許可は
既にある）。

## 9. ショートカット

`SUMMONS`（layout/summon.ts）に `'steam.focus': 'steam'`、keybindings.ts に
`{ id: 'steam.focus', label: 'Search the Steam library', chord: … }`。ランチャーと同じく、レイアウトに STEAM
ペインがあればそこへ（複数なら順に）、無ければポップアップで開き、絞り込み欄を選択状態にしてキーボードを
取る（`onSummoned`）。起動したら点滅の後 `ondone` で閉じる。キーは設定で変えられる（既存の仕組みのまま）。

**候補**（今、Ctrl+Shift の文字で空いているのは B・C・D・H・I・J・N・R・V・X）:

| キー | 衝突の心配 | 覚えやすさ |
|---|---|---|
| **Ctrl+Shift+J**（決定） | 既知の衝突なし。Chromium の既定（JS コンソール）は elecdex ではメニューごと外してある | 「Joystick」 |
| Ctrl+Shift+B | 既知の衝突なし（Windows の Win+Ctrl+Shift+B は別のキー） | 「Big Picture」 |
| Ctrl+Shift+D | 既知の衝突なし | 「Deck」 |
| Ctrl+Shift+N | 既知の衝突なし（ブラウザーの新規ウィンドウの慣習） | 弱い |
| Ctrl+Shift+X | 一部の端末でカット | 弱い |
| ×C・V | 端末のコピー・貼り付けの慣習 | — |
| ×I・R | 開発者ツール・再読み込みの慣習 | — |
| ×H | 既知の衝突は無いが、ヘルプの慣習 | — |

**Ctrl+Shift+J に決めた**（利用者の決定 2026-12-19。§14）。`keyboard.md`（3 言語）に書き、ショートカットを押す e2e spec を流す。

## 10. 画面

### 10.1 並び（案 A）

```
┌ STEAM ───────────────────────── 38 games ┐
│ [type to find · enter to play    ] RECENT A–Z │
│  ┌──┐   ┌──┐   ┌──┐   ┌──┐   ┌──┐   ┌──┐     │
│  │▓▓│   │▓▓│   │▓▓│   │▓▓│   │▓▓│   │░░│     │
│  └──┘   └──┘   └──┘   └──┘   └──┘   └──┘     │
│ Hollow  Star-  Rust   Paper  Orbit  Quiet     │
│ Lantern forge  Bloom  Kites  Drift  Harbor    │
│                                     UPDATE    │
│ STARTED STARFORGE           2 libraries ⓘ    │
└───────────────────────────────────────────────┘
```

- タイル・格子・ホバー・点滅・状態行は、ランチャーと同じ大きさと作法（アイコン 2rem、名前は 2 行まで
  `--step--1`）。タイルは共通の `AppTile`（§7.2）で、`UPDATE` の札はそのスニペットに入れる
- 右上の `RECENT` / `A–Z` で並べ替え（§5.3）
- `UPDATE` の札は `--step--2`、`--warn`
- 副題: `38 games`、読み込み中は `scanning…`、見つからなければ `not found`
- **詳細カード**（HoverCard、architecture.md §7.4）: ディスク上のサイズ、最後に遊んだ日、ライブラリ
  （ホームは `~`）、版（Flatpak などのとき）、appid。名前はタイルにあるので繰り返さない。タイルの `title` は
  使わない（`GameCard.svelte`）

### 10.2 状態

| 状態 | 表示 |
|---|---|
| 読み込み中 | `scanning steam library…` |
| Steam が見つからない | 診断（§8.2） |
| ゲームが無い | `no games installed` と ⓘ |
| 絞り込みで 0 件 | `nothing matches “…”` |
| 起動に失敗 | 状態行に赤で理由（例: `flatpak: command not found`）。`alarm` の音。ポップアップが点滅の後に閉じた後で失敗が分かったとき（§11.2 の 1.5 秒）は、トーストで知らせる: `toasts.show({ title: 'steam: launch failed', body: <理由>, tone: 'danger' })`（stores/toasts.svelte.ts。故障の報告の lib/fault-report.ts は使わない: これは elecdex の故障ではない） |

### 10.3 操作の作法（既存の決まりのまま）

- 打つと絞り込み、Enter で先頭を起動。IME の変換中のキーは見ない（`composing`）
- Escape: **ランチャーと同じ**。絞り込みは「出ていくついでに」消し、Escape を自分のものにしない（呼び出しで
  出したポップアップが、打った後でも 1 回の Escape で閉じる）。SteamWidget.svelte は `data-owns-escape` を
  持たないので、escape-owner.test.ts の `NO_MARK` にランチャーと同じ理由の行を置く。診断の Escape は
  `DiagnosticsView.svelte`（別のファイル）が持ち、開いている間その要素が `data-owns-escape` を持つ
- クリックで 600 ms 点滅して起動、`granted` の音。タイルは自分の点滅を持つので `data-press="off"`
  （ランチャーと同じ。`AppTile` の中）。ほかのボタン（RECENT、A–Z、ⓘ、COPY）は共通の押下の点滅
- **ポップアップは点滅が終わったら閉じる**（ランチャーと同じ時点。起動の成否の判定（§11.2 の最大 1.5 秒）は
  待たない）。ENOENT はふつう点滅の間に分かるので状態行に出る。それより遅い失敗はトーストで知らせる。
  そのときポップアップの部品はもう無い: `steam.launch` の答えを待つ続きは、部品の `$state` に触れず、
  モジュールの `toasts.show` だけを呼ぶ（部品が残っていれば状態行にも出す）
- 絞り込みの文字はペインの移動で残す（`keepTyped`）
- アニメーションは点滅（CSS）だけで、フレームのループは使わない
- 並びが RECENT のとき、起動しても**その場では並べ替えない**（Steam が `LastPlayed` を書くのはゲームが
  始まってから。書けば監視で届き、そのとき並びが変わる）

### 10.4 ウィジェット登録

```ts
registerBuiltin({
  id: 'steam',
  title: 'steam',
  description: 'Installed Steam games, started with a click. Read from Steam’s own files on this computer; nothing goes online.',
  component: SteamWidget,
  minSize: { w: 200, h: 120 },   // ランチャーと同じ
  zoom: 'full',
  popup: true,                    // 呼び出しショートカットに要る（SUMMONS のユニットテストが確かめる）
})
```

`keepWhileHidden` は無し（見えていない間は何もしない）。`multiple` は無し（ランチャーと同じ）。

## 11. 起動（platform/ と ipc/steam.ts）

### 11.1 境界

- ページに渡すのは **id = appid の文字列**だけ。ページは id で起動と画像を頼む。根のパスを混ぜたハッシュに
  すると、2 つの Steam のどちらを選ぶか（§4.3: `LastPlayed` で決まる）が変わるたびに id が変わり、ページの
  持つ id・画像のキャッシュ・起動中の要求が古くなるため。appid は Steam の公開の番号で、パスではない
- main は**自分のカタログ**で id から appid と版を引き、`platform.launch(appid, variant)` で `LaunchPlan` を
  作り、`launch.ts` が実行する。カタログに無い id は 1 回だけ走査し直してから断る（ランチャーと同じ）
- ページから URL・パス・コマンドを受けない。入力は zod（`/^\d{1,10}$/`）で検証する
- `openExternalIfSafe`（main/window.ts）は http(s) だけを通す。これは**広げない**。Steam 用には
  `steam://rungameid/<appid>` だけを組み立てる経路を別に作る（任意の `steam://` は開かない:
  購入やアンインストールの画面を開く URL もある）

### 11.2 起動のしかた

| 版 | LaunchPlan |
|---|---|
| windows・mac | `external`: `steam://rungameid/<appid>` を OS に渡す（OS に登録された Steam が受ける。根には結び付けない）。先に受けるアプリがあるかを確かめる（下） |
| native | `spawn`: `steam steam://rungameid/<appid>` |
| flatpak | `spawn`: `flatpak run com.valvesoftware.Steam steam://rungameid/<appid>` |
| snap | `spawn`: `snap run steam steam://rungameid/<appid>` |

`manual` の根は `variantOf` で上のどれかに決まってから来る（決まらない Linux の根は native）。

- プログラム名は**固定**（`steam`、`flatpak`、`snap`）。設定・レジストリ・ファイルの中身から取らない。
  レジストリや vdf から読んだパスが実行されるプログラムになることは無い。Linux は PATH から探し、見つけた
  実際のパスを診断に出す
- **PATH に無ければ固定の絶対パスも探す**: Debian・Ubuntu の `steam` は `/usr/games/steam` にあり、デスクトップ
  から起動した elecdex の PATH に `/usr/games` があるとは限らない。`linux.ts` が版ごとに固定の候補を持つ
  （`steam`: `/usr/games/steam`・`/usr/bin/steam`、`flatpak`: `/usr/bin/flatpak`、`snap`: `/usr/bin/snap`）。どれもコードに書いた定数なので、上の方針は崩れない。`LaunchPlan` の `spawn` は
  `{ argv, fallbacks }` で、`launch.ts` は `resolveProgram`（`programs.ts`。PATH の探索に `env` と `stat` を受ける）で
  見つけた実体を起動する。診断の `runs` の行も同じ関数を使う
- **`steam://` を受けるアプリを先に確かめる**（Windows・macOS）: Steam を消した後の残骸を手動指定で読むと、
  一覧にはゲームが出るのに `steam://` を受けるアプリが無い。そのまま `shell.openExternal` を呼ぶと OS の
  「アプリを選ぶ」画面が出る。Electron の `app.getApplicationNameForProtocol('steam://')` が空なら開かずに
  `no app handles steam://` で失敗にする（`launch.ts` は確かめる関数も引数で受ける）。結果は診断にも
  1 行出す（`steam://  → Steam`）。Linux は固定のコマンドで起動するので確かめないが、診断には同じ関数の
  結果を出す（Linux で xdg の登録を返すかは未確認。§12）。この関数は**同期**で、Linux では xdg-mime の子
  プロセスを main で待つかもしれない（未確認）。Linux では ⓘ・COPY のときだけ呼び、所要時間を測って
  decisions.md に書く（CLAUDE.md の「main の `spawn` は同期」の決まり）。テストでは `stub.ts` が代わりの関数を
  渡す（機械の本当の登録を読まない）
- Windows で、ゲームを見つけた Steam の `steam.exe` を直接起動する案（2 つの Steam を入れた PC で確実に
  その Steam を使う）も考えたが、レジストリや設定から読んだパスを実行することになるので採らない
- `spawn` はシェルを挟まず、detached・`stdio: 'ignore'`。**失敗を見逃さない**:
  - `spawn` と `error` のどちらが先かを待つ（コマンドが無い: ENOENT）
  - さらに **1.5 秒以内に 0 以外で終わったら失敗**とする（`flatpak run` はアプリが無いと 1 で終わる）。
    1.5 秒を過ぎたら成功とみなし、その後の終わり方は見ない
  - 終わり方を待つため `exit` を聞くが、子には `unref()` を呼び、elecdex の終了を妨げない（1.5 秒の
    タイマーも `unref`）
- Steam が動いていれば、`steam` コマンドは URL を動いている Steam に渡して終わる。動いていなければ Steam が
  起動してからゲームが始まる（数十秒かかることがある。1.5 秒の時点で失敗が無ければ状態行は `sent to Steam: <名前>`、その先は Steam 側の画面に任せる。待つ間も別のゲームは押せ、同じゲームの二度押しだけ捨てる。状態行の成功は最後に押したゲームのものだけ、失敗はどれも出す。ポップアップは最後まで点滅し終えたときだけ閉じる。次の押下に切られた点滅では閉じない）
- **Steam が動いていないとき、Linux では Steam は elecdex の子として始まり**、elecdex の環境を受け継ぐ。
  初版では環境を手直ししない: ランチャーも Steam（その `.desktop`）を elecdex の環境のまま起動しており、
  STEAM だけ変えると食い違う。AppImage が何を足すか（`APPDIR`、`LD_LIBRARY_PATH` など）も未確認。§12 の 3 で
  確かめ、問題があればランチャーと共通の手当てを 1 つ作る

### 11.3 チャンネル（10。購読は DOCKER と同じ形）

| チャンネル | 向き | 中身 |
|---|---|---|
| `steam.subscribe` / `steam.unsubscribe` | send | 見えている間の購読（§5.4） |
| `steam.update` | main → page | `SteamBoard` = `{ rev: number, state: 'scanning' \| 'ok' \| 'missing', games: SteamGame[], libraries: number, hidden: number }`（`libraries`・`hidden` は足元の行の数） |
| `steam.art` | invoke | id と見た目 → `SteamArt` = `{ src: data URL, logo: boolean }` か null（`logo` はロゴが見つかったとき。§6.1） |
| `steam.launch` | invoke | id → `LaunchResult`。購読しているページからだけ受ける（DOCKER の `control` と同じ） |
| `steam.diagnostics` | invoke | → `SteamDiagnostics`（ⓘ・COPY・見つからないとき。画像の調べもここで） |
| `steam.watching` | invoke | `['board']` か `[]`（e2e の後片付けの確認。§5.4） |
| `steam.pickRoot` | invoke | 引数なし。main が OS のフォルダー選択を開き、確かめて `steam.root` に書く → `{ root }`・`{ problem }`・`null`（取り消し）（§4.4） |
| `steam.clearRoot` | invoke | 引数なし。`steam.root` を空にする |
| `steam.lookAgain` | invoke | 引数なし。Steam を今探し直す（見つからないときの LOOK AGAIN。レジストリの覚えも捨てる）。購読しているページからだけ |

`SteamGame` = `{ id, name, updating, lastPlayed, sizeOnDisk, library, variant }`。`library` はホームを `~` に
した表示用の文字列で、main はこれを受け取らない（起動も画像も id だけ）。

## 12. 実機で確かめる点（依頼者へのテスト手順の下書き）

Windows（利用者の Steam のある PC）と Linux（依頼者: 配布パッケージ・Flatpak・snap のどれか）、macOS（確かめる人が
いれば）で:

1. ペインを開くと一覧が出るか。本数は Steam のライブラリの「インストール済み」と合うか
2. 画像が出るか（どの配置: `librarycache/<appid>_icon.jpg` か `librarycache/<appid>/…` か）
3. クリックで起動するか。**Steam が動いているときと、動いていないとき**の両方（動いていないと Steam は
   elecdex の子として始まり、elecdex の環境を受け継ぐ。.deb 版と AppImage 版の elecdex の両方で）。
   いちばん失敗しそうなのは **AppImage 版の elecdex から、Steam が動いていないとき**（AppImage の
   `LD_LIBRARY_PATH` などを受け継いだ Steam が 32 ビットのランタイムの読み込みで失敗しうる）。依頼者には
   .deb 版の elecdex を勧め、AppImage は確かめられれば確かめてもらう
4. 別のドライブのライブラリのゲームが出るか（Flatpak・snap では特に。vdf のパスと外から見たパスが違わないか）。
   Flatpak なら、Steam の根が `~/.var/app/com.valvesoftware.Steam/.local/share/Steam` と `…/data/Steam` のどちらか
5. ⓘ の診断の内容が実際と合うか。COPY して issue に貼れるか。ユーザー名が残っていないか
6. 最近遊んだ順が Steam の「最近」と合うか（`LastPlayed` が acf にあるか）
7. 更新待ち・更新中・**更新の一時停止中**のゲームが消えずに `UPDATE` 付きで出るか。初回のダウンロード中の
   ゲームは出ないか
8. ゲームをインストール・アンインストールしたとき、開いたままのペインに 2 秒ほどで反映されるか。ダウンロード中は
   出ず、終わったときに出るか（§5.4 の表）
9. 画像がぼやけていないか（32×32 のアイコンの引き伸ばし。§6.1）。Linux では `steam_icon_<appid>.png` が
   どこにあるか: native は `~/.local/share/icons/hicolor/*/apps/`、Flatpak は
   `~/.var/app/com.valvesoftware.Steam/data/icons/hicolor/*/apps/` か `…/.local/share/icons/…`、snap は
   `~/snap/steam/common/.local/share/icons/…`
10. **初回のダウンロード中のゲームの acf を 1 つ取っておいてもらう**（ゲーム名は消してよい）。`StateFlags`、
    `InstalledDepots`、`BytesDownloaded`・`BytesToDownload`、`common/<installdir>` がもうあるか（§5.2）
11. Proton・Steam Linux Runtime のフォルダーに `toolmanifest.vdf` があるか（§5.2）
12. 診断の `steam://` の行に何が出るか（Linux で xdg の登録を返すか。§11.2）
13. Debian・Ubuntu で、**デスクトップのメニューから**起動した elecdex の PATH に `/usr/games` があるか（診断の
    `runs` の行。端末から起動すると PATH が違うので、メニューからの起動で見る）
14. Steam の設定でライブラリ（別のドライブ）を足したとき、開いたままのペインにそのライブラリのゲームが
    出るか（`steamapps/libraryfolders.vdf` も書き直されるか。§5.4）
15. （macOS で確かめる人がいれば）外付けドライブ（`/Volumes/…`）のライブラリで、ペインを開いたときに
    「リムーバブルボリューム上のファイルへのアクセス」の許可を求められるか。断ったとき診断に何が出るか。
    elecdex をアップデートした後に、もう一度求められるか

**未確認の点と、確かめる項目**（確かめたら本文の「未確認」を外す）

| 未確認の点 | 本文 | 確かめる項目 |
|---|---|---|
| vdf・acf・librarycache の形と配置 | §2、§6.1 | 1、2 |
| 古い Flatpak の根 `~/.var/app/…/data/Steam` | §4.1 | 4、5 |
| 更新中に 4 のビットが消えること、`InstalledDepots`、`common/` が先に作られること | §5.2 | 7、10 |
| `toolmanifest.vdf` で道具を見分けられること | §5.2 | 11 |
| アイコンが 32×32 の JPEG であること、`hicolor` のアイコンと版ごとの場所 | §6.1 | 2、9 |
| ライブラリを足したとき `steamapps/libraryfolders.vdf` も書き直されるか | §5.4 | 14 |
| インストールの始まり・終わりで acf がどう書かれるか | §5.4 | 8、10 |
| macOS で `/Volumes` のライブラリを読むと許可を求められるか | §14 の 8 | 15 |
| elecdex の入れ方の見分け方 | §8.1 | 5 |
| AppImage が子に渡す環境 | §11.2 | 3 |
| Linux の `getApplicationNameForProtocol` | §11.2 | 12 |
| main の `TextDecoder` が `shift_jis` を持つか | §3.3 | `test:packaged`（Windows・日本語のパス） |
| `--generate-notes` がベータのタグを直前とみなすか | §13.4 | 0.1.14 を出すとき |

## 13. テスト版の配布（実装の完了後。**タグの push は利用者の承認を得てから**）

### 13.1 手順

1. `npm version 0.1.14-beta.1 --no-git-tag-version`
2. publishing.md の手順 2 のとおり `npm run package:dir` と `npm run test:packaged`
3. `v0.1.14-beta.1` タグを push。タグの push で CI の全スイートが全 OS で走り（約 20 分）、緑でなければ
   リリースは作られない。その実行を読む。release.yml はすべてのリリースを**プレリリース**として作り
   （`--prerelease`、electron-builder.yml の `releaseType: prerelease`）、人が正式版に昇格させる。
   **ベータは昇格させない**。正式版は `v0.1.14` として別に出す
4. issue #50 にリンクを貼る（アプリ内の更新確認は正式版だけを知らせるので手動で入れてもらう）

### 13.2 更新確認との関係（確認済み）

- `parseRelease`（shared/updates.ts）は `prerelease: true` を捨て、問い合わせ先も `releases/latest`（GitHub は
  プレリリースを返さない）。**ほかの利用者に通知は出ない**
- `compareVersions('0.1.14', '0.1.14-beta.1') > 0`（semver: 正式版はそのプレリリースより新しい）。
  既存のテストは `1.0.0-beta.2 < 1.0.0` を持つ。`0.1.14-beta.1` の組をテストに足す。**テスターにも正式版の通知が届く**

### 13.3 .deb のバージョン（コードで確認済み）

electron-builder は deb と rpm の版の `-` を `~` に置き換えてから fpm の `--version` に渡す
（node_modules/app-builder-lib/out/targets/LinuxTargetHelper.js の `getSanitizedVersion`、v26.18.0）。
.deb の版は `0.1.14~beta.1` になり、dpkg は `0.1.14` をこれより新しいと見なす。**ダウングレードの問題は無い**。
設定の変更は要らない。念のため、ベータの CI が作った .deb に `dpkg-deb -I` をかけて `Version:` を見る
（Windows では .deb を作れないので、CI の成果物で見る）。ファイル名は `artifactName` どおり
`elecdex-linux-x64-0.1.14-beta.1.deb` の形。

### 13.4 ノート・README

- **release.yml は変えない。** ノートは今も手で書き足している（各リリースの「What's changed」）。ベータの
  ノートの先頭に、テスト版であること・issue #50 へのリンク・更新確認が知らせないことを英日で手で足す
- **README のステータス行は変えない。** ステータス行は「最後にリリースした版」を名乗る決まりで、ベータは
  リリースとして数えない（0.1.13 のまま）。ガイドの STEAM の節は *unreleased* の印を付けたまま。正式版
  0.1.14 で印を外す。この扱いを publishing.md に「ベータの例外」として書き足す
- **README のリリースのバッジにはベータが出る**: バッジは `?include_prereleases` 付き（README.md・ja・zh-CN の
  6 行目）なので、ベータを出すと `v0.1.14-beta.1` と表示される。外すことはできない: release.yml はすべての
  リリースを `--prerelease` で作るので、外すとバッジに何も出なくなる。バッジは「最新の配布物」を示すもので、
  ステータス行（最後に正式に出した版）とは別のものとして、ベータの間は `v0.1.14-beta.1` と出ることを許す
  （publishing.md のベータの例外に書く）
- **正式版 0.1.14 のノートの範囲**: release.yml の `--generate-notes` は、GitHub が `v0.1.14-beta.1` を直前の
  タグとみなすと、0.1.14 の変更をベータ以降の分だけにしてしまうかもしれない（未確認）。0.1.14 を出すとき、
  ノートの「Full Changelog」と「What's changed」は `v0.1.13` からの範囲で手で直す（`gh release edit`。
  release.yml は変えない）。これを publishing.md のベータの例外に書く。将来 release.yml で自動にするなら、
  `gh release create` の `--notes-start-tag v0.1.13` で範囲を指定できる（gh の help で確認済み）

## 14. 決めたこと

利用者の決定（2026-12-19）。未決は無い。

1. ペインの名前は `steam`（説明は「Steam のライブラリを読む」と書き、公式の製品と誤解されないようにする）
2. ショートカットは Ctrl+Shift+J
3. 画像の描き方は A・B・C の 3 つを作り、設定 `steam.look` で選ぶ。既定は A（§4.4、§7.3）。A でアイコンが
   無いゲームはモノグラム。カバーの中央を正方形に切り出す代わりの案は、依頼者の感想を聞いてから
4. 同じゲームが 2 つの Steam にある（ほぼ Linux で、配布パッケージの Steam から Flatpak に乗り換えて古いほうを残したとき）ときは、
   タイルを 1 つにまとめ、最近遊んだほうの Steam で起動する。もう一方は診断に「重複」と出る（§4.3）
5. ガイドは新しいページ `docs/guide/panes-games.md` を作る（§16）
6. プリセットには入れない
7. インストール先は設定ダイアログで選べ、`settings.json` の `steam.root` に入る。空なら既定の場所を探し、
   指定があればまずそこを探す（§4.4）

8. **macOS の外付けドライブ（`/Volumes/…`）のライブラリはそのまま読む**（案 A）。macOS が初めて読むときに
   許可のダイアログ（「リムーバブルボリューム上のファイルへのアクセス」。TCC。未確認、§12 の 15）を出すことが
   あり、許可は OS が覚える。ただし署名の無い elecdex は、アップデートでアプリが入れ替わるたびに求め直される
   かもしれない（未確認）。断られたら EPERM になり、そのライブラリだけ診断に
   `unreadable (macOS: allow elecdex in Privacy & Security → Files and Folders)` と出し、ほかのライブラリは出す。
   ガイドの STEAM の節にも「外付けドライブのライブラリでは macOS が許可を求めることがある（アップデートの後
   にも）」と書き、「1 回だけ」とは言い切らない。外付けを読まない
   案 B（設定で読むようにする）は採らない

## 15. テスト

**どれも実機の Steam・レジストリ・ホームに触れない。**

- **ユニット**
  - `vdf.ts`: 引用符、エスケープ（`\\`、`\"`、`\n`）、入れ子、`//` のコメント、BOM、引用符の無いトークン、
    `#include`・`#base`（読み飛ばす）、壊れたファイル（閉じない括弧、途中で切れた文字列）、非 ASCII の名前、
    キーの大文字小文字
  - `platform/windows.ts`・`linux.ts`・`darwin.ts`（3 つとも、どの OS の上でも）: 候補の順番、手動指定が先頭、
    レジストリの小文字とスラッシュ、`reg.exe` の出力の読み取り（cp932 の非 ASCII のパス、`REG_SZ` 以外）、
    `XDG_DATA_HOME`、版の判定（シンボリックリンクの先で）、起動の組み立て
  - `locate.ts`: 全候補を当たる、実体での重複除去、`config/` と `steamapps/` の vdf、`SteamApps`、結果の種類、
    2 つの根に載ったライブラリの版が候補の順で決まること
  - `library.ts`: 新旧の vdf、存在しないライブラリ、壊れた・上限超えの acf、一時ファイル、ファイル名と中の
    appid の食い違い、除外の規則、`StateFlags`（4、6、1026、初回のダウンロード中）、2 つの Steam の同じ appid、
    増分の読み直し（mtime と大きさ）
  - `art.ts`: 新旧の配置、ハッシュ名の JPEG が複数あるとき、無いとき、上限超え、librarycache の外を指すリンク
  - `programs.ts`: PATH にあるとき、無くて固定のパスにあるとき、どちらにも無いとき
  - 起動の実行（`launch.ts`）: ENOENT、1.5 秒以内の 0 以外の終了、1.5 秒後の終了は見ない、`unref`、
    PATH に無いとき固定のパスで起動、`steam://` を受けるアプリが無ければ開かずに失敗
  - `scan-queue.ts`: 走査中の要求は 1 回にまとまる、`steam.root` が変わった後の古い結果を捨てる、
    設定のほかの値の変化では走査しない
  - `SettingsHandle.write`: `steam.root` を書ける、`settings.changed` が配られる、`applySettingsPatch` を通らない
  - 画像の型: 先頭のバイトで JPEG・PNG を見分け、どちらでもなければ捨てる
  - `hicolor` の場所: 実体がその中にあることの確かめ（外を指すリンク）、`$XDG_DATA_HOME` の扱い
  - `libraryfolders.vdf` が `steamapps/` と `config/` で食い違うときの和集合、`missing` のライブラリを監視しない、
    `config/` は監視しない、監視するフォルダーの集合（実体で重複を除く、根の `steamapps` を 1 つに数える）
  - `watch.ts`: `isListFile`（acf と `libraryfolders.vdf` は通す、`downloading/`・`.tmp` などは捨てる、`filename` が
    null なら通す、大文字小文字を区別しない、`.tmp` から `.acf` への名前の変更と `.acf` の削除で
    最終の名前が通る）。`error` で閉じて `onError` を呼ぶこと（偽の watcher で）
  - ライブラリが消えたとき: `notify` で `missing` になり、`active()` から外れ、開き直しを試さない
  - 進み具合だけの acf の書き直しでは `steam.update` を送らない、通知はそのライブラリだけを読み直す
  - `artDirs`: 版ごとの `hicolor` の場所（native の `$XDG_DATA_HOME`、Flatpak の `data/`、snap）
  - 除外: `InstalledDepots` の有無、`toolmanifest.vdf` のある道具、`music/` にあって `common/` に無いサウンドトラック
  - id: 不正な形の拒否、カタログに無い id は 1 回走査し直してから拒否、`steam://rungameid/` の組み立て（数字だけ）、
    2 つの Steam のどちらを選んでも id が変わらないこと
  - JPEG の頭から寸法を読む関数（壊れた・切れたファイル）
  - `DirWatches` のまとめる時間の選択肢（既定は 200 ms のまま）
  - `sort.ts`、`diagnostics.ts`（整形、ゲーム名が入らないこと）、`redact.ts`（`~` と `<user>` への置き換え、
    大文字小文字を区別しないとき・するとき）
  - ソースの検査: `process.platform` は `platform/index.ts` だけ
  - 設定: `steam.root` がページからの patch で変わらない（変えられるのは main のフォルダー選択だけ）、`steam.look` は patch で変わる、`steam.look` の不正な値は既定の icon に戻る
  - 更新確認: `compareVersions('0.1.14', '0.1.14-beta.1') > 0`
- **コンポーネント**: `lazyArt` の `forget`（`null` を忘れると、見えているタイルが求め直し、画像が出る。
  ランチャーの `forget(() => true)` は今の `forgetLauncherIcons` と同じに働く）。`forget` の前に出した要求の
  答えが後から届いても捨てられる（世代）。消えたタイル（絞り込み、アンマウント）は登録から外れ、`forget` で
  `observe` されない。`forgetMissing` は同じ `rev` で 2 回呼んでも 1 回しか忘れない（ペイン 2 枚）。`AppIcon.svelte`・`AppTile.svelte` の class と属性（`shape`、`aspect="portrait"`、モノグラム、点滅の class、
  `data-press="off"`、testid）。ランチャーと Steam の両方のタイルで。jsdom はホバーと合成を描かないので、
  見た目は前後のスクリーンショットで守る（§7.2）
- **e2e**（`tests/e2e/panes/steam.spec.ts`。`ELECDEX_STEAM_STUB` が指す偽の根: テストが一時フォルダーに
  新旧両形式の vdf・acf・librarycache を作る。ゲームは架空）
  - 一覧、並べ替え、絞り込み、Enter
  - 起動の要求（stub は `LaunchPlan` を記録するだけで、何も起動しない）
  - acf を足すと開いたペインに現れる。インストール中の acf（4 が無く `InstalledDepots` が空）は出ず、書き直して
    インストール済みにすると現れる。`downloading/` の下にファイルを書いても読み直さない（`watching()` は変わらず、
    スタブの読み取りの回数が増えない）
  - Steam が見つからないときの診断と COPY
  - ショートカットでの呼び出し（ポップアップ、起動で閉じる、打った後でも 1 回の Escape で閉じる）
  - 1 ページに 2 枚（ペイン 2 枚。ペインとポップアップは同時に出ない）: 1 枚閉じても購読が続く
  - 裏のタブにマウントしたペインは購読しない
  - 画像なしのゲームがあるペインを裏のタブに回し、その間に画像のファイルを足して表に戻すと、画像が出る
    （購読し直しで `rev` が進むこと）
  - ライフサイクル契約の行（見えている間だけ `watching()` が `['board']`、見えなくなったら `[]`。既定のスタブ
    「Steam なし」のままで成り立つ）
  - IPC 契約の行（断る例を含む。`launch` は購読していないページからは断る。`steam.pickRoot`・`steam.clearRoot`
    は引数が無いので、`diskmap.pickFolder` と同じ例外の行）
  - 設定の STEAM の節: CHOOSE…（`pickerAnswers` で偽の根 → `steam.root` に入り、開いたペインが作り直される）、
    Steam でないフォルダーを選ぶと `no Steam library here` で書かれない、CLEAR で空に戻る、`look` の切り替えで
    タイルが変わる
  - 診断の `steam://` の行と `runs` の行が、スタブの答えになっている（機械の本当の登録を読まない）
- **流す spec**: steam.spec、launcher.spec（共通化）、ショートカットを押す spec（keybindings.spec など）、
  契約（lifecycle、ipc、press、escape。dialogs は該当なし）、file ペインの spec（DirWatches の選択肢）、smoke

## 16. 文書（実装と同じコミット。英・日・中の 3 言語）

- **新しいページ `docs/guide/panes-games.md`**（3 言語。§14）: ページの H1 と要約の段落、STEAM の H2、早見表（どこ・読むもの・更新・OS・プライバシー）、本文、
  `pane-steam.jpg`。新しいグループなので `docs/guide/index.md` の Panes の表にも 1 行（3 言語）
- README の panes の表に 1 行（3 言語）
- `keyboard.md`: ショートカット
- `data-sources.md`: ローカルの Steam のファイルを読むこと、書き込まないこと、通信しないこと。macOS では外付けドライブのライブラリで OS が許可を求めることがあること（§14 の 8。panes-games.md の STEAM の節にも）
- `themes-settings.md`: `steam.root`（既定は空）と `steam.look`（既定は `icon`）
- *unreleased* の印
- `docs/architecture.md` に節、`docs/decisions.md` に判断と実測（共通化したアイコン、OS ごとの構成、
  レジストリの読み方、走査の時間、画像をディスクに残さない理由）
- `.claude/rules/steam.md` を作り、CLAUDE.md の表と「Layout of the code」に `steam/` を足す
- スクリーンショット: `gen:screenshots` の `shootPane` に足す。架空のゲームと画像のスタンドイン
  （画像はスクリプトで描いて `tests/fixtures/steam/` に置く）

## 17. 作業の進め方

1. この設計書とモック → **利用者の承認**
2. フェーズごとにコミット（英日併記）:
   1. 共通化（`AppIcon`・`AppTile`・`lazyArt`・`tileBlink`。ランチャーの見た目と振る舞いを変えない
      リファクタリング。独立したコミット。前後のスクリーンショットを比べる）
   2. `vdf`・`library`・`locate`・`art`・`platform/`（main だけ。ユニットテスト付き）
   3. IPC・preload・設定・stub
   4. ペインの UI・画像・診断
   5. ショートカット
   6. 文書とスクリーンショット
3. コミット前に `npm run verify`、`npm run build`、`npm run test:e2e:smoke` と §15 の spec。流した spec を報告する
4. 完了したら、要約と §12 の確認点（依頼者へのテスト手順の下書き）を出す
5. テスト版（§13）。タグの push は利用者の承認の後

## 18. レビューの記録

### 18.1 Fable 5.2（2026-12-19、第 2 版に対して）

阻むものは無し。直すべき点 12 と細かい点 3。すべて取り込んだ:

| 指摘 | 取り込んだところ |
|---|---|
| 更新中のゲームは `StateFlags` の 4 が消えることがあり、消えてしまう | §5.2 の規則を「4 が無く、かつ初回」に |
| 32×32 の JPEG のアイコンをモックが正直に描いていない。ハッシュ名の選び方 | §6.1、モックの A を 32×32 の黒地に、§14 の 3 |
| 生の `fs.watch` の `error`、ダウンロード中の全読み直し、`libraryfolders.vdf` の変化 | §5.4: `DirWatches` を使う、増分の読み直し |
| `PageSubscribers` は数えない（Set） | §5.4（第 4 版で DOCKER の形に改めた。§18.2） |
| タイルまわりのコピー。`[data-app-tile]` は `:global` でないと消える | §7.2: `AppTile`・`lazyArt`・点滅も切り出す、`:global` |
| `reg.exe` の出力はコードページ | §3.3 |
| .deb は既に `~` になる | §13.3 を確認済みに、§14 の 7 を削除、§13.1 に package と CI |
| 起動の失敗の見逃し、根に結び付かない起動、子の環境 | §11.2 |
| Escape がランチャーと違う | §10.3 |
| 変えるファイルの漏れ、builtins の値、チャンネルの数 | §3.4、§10.4、§11.3 |
| 診断: ホームの外のユーザー名、画像の数の矛盾、手がかりの不足 | §8.1 |
| 画像のキャッシュの無効化、main で同期の縮小 | §6.3 |
| `applySettingsPatch` の名前、`steam.roots` の変化で読み直す | §4.4、§5.4 |
| 候補の追加、2 つの根に載ったライブラリ、`realpath.native`、`LastPlayed` は秒 | §4.1、§4.2、§4.3、§5.2 |
| モック: 起動で並びが変わる、副題の数、カードが名前を繰り返す | モックを直し、§10.3 に「その場で並べ替えない」 |

### 18.2 Opus 5.5（2026-12-19、第 3 版に対して）

阻むものは無し。直すべき点 11 と細かい点。すべて取り込んだ:

| 指摘 | 取り込んだところ |
|---|---|
| Windows で根の下の `steam.exe` を起動するのは、依頼の「固定のプログラム名」と食い違い、レジストリのパスを実行することになる。`launch` も純粋でなくなる | §11.2: Windows も `steam://` を OS に渡す。`steam.exe` 案は採らない理由を書いた |
| 購読の数え方は preload の `keyedSubscriptions` と DOCKER の形で既に解けている。マウントしただけで読む | §5.4、§11.3: DOCKER と同じ `subscribe`・`update` のボードに。見えていないペインは購読しない |
| 既定のスタブ（Steam なし）では `watching()` が `[]` のままで、ライフサイクル契約が落ちる | §5.4: `watching()` は購読があれば `['board']`。§3.4 に `WATCHING_MODULES`・`Footprint`・`idle()` |
| 変えるファイルの漏れ（press.test、launcher-widget.test、hover-card.test の数え方、escape-owner の `NO_MARK` が意味を持つ条件、CLAUDE.md） | §3.4、§3.1（`GameCard.svelte`、`DiagnosticsView.svelte`）、§10.3 |
| `AppTile` はランチャーの `title` を変えてしまう。起動の点滅は `$state` なので `lib/blink.ts` に置けない | §7.2: `title` とカードを省略できる引数に、`lib/tile-blink.svelte.ts` |
| `DirWatches` の移動は何も得ない。まとめる時間は定数 | §3.1、§5.4: その場所のまま使い、まとめる時間を選択肢に |
| レジストリの読み直しの条件が 2 か所で食い違う。`chcp` に 3 つ目のプロセス。main の `TextDecoder` | §3.3 |
| A 案なら `nativeImage` は要らない。診断の画像の調べは数千のフォルダーになりうる | §6.3: バイトをそのまま、§6.1: 寸法は JPEG の頭から、§8.1: 一覧のゲームだけ |
| 子の環境の手直しは、ランチャーと食い違い、効き目も未確認 | §11.2: 初版では手直ししない |
| id（根と appid のハッシュ）が、2 つの Steam のどちらを選ぶかで変わる | §11.1: id = appid |
| 0.1.14 のノートの範囲がベータからになるかもしれない | §13.4 |
| 細かい点: 診断の `launcher` の語、入れ方の見分け方、`manual` の行き先、ポップアップの閉じる時点、モックの診断と状態 | §8.1、§3.2、§10.3、モック |

### 18.3 利用者のレビュー（2026-12-19、第 5 版に対して）

コードで確かめたうえで、すべて取り込んだ。Steam 側の振る舞いでここで確かめられないものは「未確認」とし、
§12 の確認項目に結び付けた。

| 指摘 | 確かめたこと | 取り込んだところ |
|---|---|---|
| main が settings.json に書く手段が無い。DISK MAP の `pickFolder` はカタログに書く | 事実（`SettingsHandle` は `current`・`onChange`・`file` だけ） | §3.4 に `SettingsHandle.write`、§4.4 で DISK MAP との違い |
| 走査が重なる。`onChange` はどの設定の変化でも呼ばれる | 事実（`notify` は patch・手での編集のたび） | §5.4 の直列化と世代、`scan-queue.ts` |
| 版の名前 `deb` が実態と合わない。PATH に `/usr/games` が無いことがある | 妥当 | `native` に改名、§11.2 に固定の絶対パス |
| 「`common/<installdir>` が無い」は初回のダウンロード中でも成り立たないかもしれない | 未確認（Steam の振る舞い） | §5.2 を `InstalledDepots` に、§12 の 10 |
| `steam://` を受けるアプリを確かめていない | 事実（Electron 45 の型に `getApplicationNameForProtocol`） | §11.2、診断の 1 行 |
| B・C でも `nativeImage` は要らない、型は先頭のバイトで | 妥当（ランチャーは `PNG_SIGNATURE` を見ている） | §6.3、§7.3 |
| `toolmanifest.vdf` で道具を見分ける | 未確認 | §5.2、§12 の 11 |
| `reg export` で文字コードの問題を避ける | 妥当 | §3.3 の表に E |
| Linux の `hicolor` の大きなアイコン | 未確認 | §6.1、§6.3、§12 の 9 |
| 2 つの `libraryfolders.vdf`、`missing` を監視しない、`config/` の通知 | 妥当。ただし理由は違った: 無いフォルダーは開けず、`sync()` のたびに開こうとし直すだけ（2 秒ごとの開き直しではない。Opus の再レビューで訂正） | §4.2、§5.4 |
| `AppTile` に縦横比の引数が無い | 妥当 | §7.2 に `aspect` |
| README のバッジにベータが出る | 事実（`?include_prereleases`）。外すとすべてプレリリースなので何も出ない | §13.4: 許す |
| `--notes-start-tag` | 事実（gh の help） | §13.4 |
| `unref`、トーストの手段、未確認と §12 の対応 | 妥当 | §11.2、§10.2（`toasts.show`）、§12 の表 |

### 18.4 Opus 5.5 の再レビュー（2026-12-19、第 6 版に対して）

阻むものは無し。直すべき点 7 と細かい点。コードで確かめて、すべて取り込んだ:

| 指摘 | 取り込んだところ |
|---|---|
| `DirWatches` の開き直しの説明が違う（無いフォルダーは開けずに黙る。2 秒ごとの開き直しは開いていた監視の失敗のときだけ） | §5.4、§18.3 の行を訂正 |
| `pickRoot` のスタブは DISK MAP の前例と違う（前例はテストから `pickerAnswers` で差し替える） | §4.4、§15（設定の節の e2e、IPC 契約の例外の行） |
| 走査の直列化の置き場所が §3.1 と §5.4 で食い違う | `service.ts` が `scan-queue.ts` を使う |
| `getApplicationNameForProtocol` は同期で、Linux では子プロセスかもしれない。スタブが無い | §11.2: Linux は ⓘ・COPY のときだけ、測る、`stub.ts` が渡す |
| 規則のファイルの漏れ（tests.md の `STUB_ENV`、publishing.md） | §3.4 の文書 |
| 遅れた失敗のトーストは部品が消えた後 | §10.3 |
| プログラムの探索が 2 か所に要る。`/snap/bin/snap` は誤り | `programs.ts` の `resolveProgram`、§11.2 |
| 細かい点: `write` の型、§8.1 の `watching` の行、`hicolor` と `$XDG_DATA_HOME`、古い Flatpak の確認項目、§15 の不足、`DiagnosticsView` はダイアログでない、§12 の 13 の言い方 | §3.4、§8.1、§6.1、§12、§15、§3.1 |

### 18.5 利用者の 2 回目のレビューと監視の点検（2026-12-19、第 6 版に対して）

| 指摘 | 確かめたこと | 取り込んだところ |
|---|---|---|
| `lazyArt` の上限で消した画像は二度と求められない | 事実（LauncherWidget.svelte の `observer.unobserve`） | §6.3、§7.2: 上限を付けない |
| Flatpak の `hicolor` は `…/data/icons`。場所は版ごと | 妥当（未確認） | §3.2 に `artDirs(realRoot, variant)`、§6.1 の表、§12 の 9 |
| macOS の外付けドライブで許可のダイアログ | 未確認 | §14 の 8（その後、案 A に決定）、§12 の 15 |
| AppImage から Steam が動いていないときの起動 | 妥当（未確認） | §12 の 3、依頼者には .deb を勧める |
| §9・§7.3 の書き残し | 事実 | §9 を決定に、§7.3 の A の行 |

**監視の点検**（利用者の依頼）: 表示中にゲームが追加されたら反映されるか、無駄な監視が無いかを見直した。

- 反映される: 見つかったライブラリの `steamapps` を見ており、インストールが終わって acf が書き直されると、
  2 秒以内にそのライブラリを増分で読み直してタイルが出る（§5.4 の表）。ダウンロード中は §5.2 の規則で出ない
- 無駄を省いた:
  - `config/` の監視をやめた（Steam が頻繁に書く `config.vdf` が同居する）
  - `fs.watch` の通知をファイル名で絞る（`downloading/`・`shadercache/` などの出入りを捨てる）。`DirWatches` 自体は
    変えず、STEAM が渡す `watch` の中で絞る
  - 再帰しない。根の `steamapps` は根のライブラリと同じフォルダーなので 1 つに数える
  - ダウンロードの進み具合だけの acf の書き直しでは `steam.update` を送らない
  - 通知のときは、そのライブラリだけを読み直す
- 残る負荷: ダウンロード中、2 秒に 1 回、1 ライブラリの `readdir` と acf の数の `stat` と acf 1 つの読み取り。
  実装時に 300 本で測り、Windows で 20 ms を超えたら、ファイル名を `DirWatches` の通知まで通す形を考える

### 18.6 利用者の 3 回目のレビュー（2026-12-19、第 8 版に対して）

| 指摘 | 確かめたこと | 取り込んだところ |
|---|---|---|
| STEAM の `watch` が `error` を拾わないと main が落ちる | 事実（`error` を拾い `persistent: false` を付けるのは src/main/ipc/fs.ts の `watch` で、`DirWatches` ではない） | §5.4、§3.1 に `watch.ts`、§15 |
| ページの `lazyArt` が「画像なし」を覚え続け、後から取ってきた画像が出ない | 事実（`unobserve` 済み、ページで共有する `SvelteMap` の `has(id)` が真のまま） | §6.3 の `forget` ともう一度の `observe`、§5.4、§15 |
| 一時ファイルからの名前の変更、Windows の大文字小文字 | 妥当 | §5.4、§15 |
| 見ている間にライブラリが消えたとき `active()` から外す | 妥当（`failed` は `active()` にあるときだけ開き直す） | §5.4、§15 |
| macOS の許可はアップデートの後に求め直されるかもしれない | 未確認 | §14 の 8、§16、§12 の 15 |
| §18.5 の「未決」、`artDirs` の引数の数 | 事実 | §18.5、§6.1 |

### 18.7 利用者の 4 回目のレビュー（2026-12-19、第 9 版に対して）

| 指摘 | 取り込んだところ |
|---|---|
| `isListFile` が Windows だけ大文字小文字を区別しないと、`platform/` の外で OS を見ることになる | §5.4: どの OS でも区別しない |
| `forget` の前に出した要求の古い `null` が後から届き、画像が出ない | §6.3: 世代の番号で古い答えを捨てる |
| ペイン 2 枚でペインごとに `forget` すると 2 回求める | §6.3: ボードの `rev`、`forgetMissing(rev)` は 1 つのボードに 1 回 |
| `lazyArt` が覚えるタイルの要素をいつ外すか | §6.3: アタッチメントの始まりと終わりで登録と解除 |

### 18.8 利用者の 5 回目のレビュー（2026-12-19、第 10 版に対して）

| 指摘 | 確かめたこと | 取り込んだところ |
|---|---|---|
| 購読し直したとき手元のボードを同じ `rev` で送ると、裏のタブの間に取ってきた画像が出ない | 事実（DOCKER の `subscribe` は `watcher.board()` をそのまま送る） | §5.4 に DOCKER と違う点、§6.3、§15 の e2e |
| 診断の `<user>` への置き換えを共有の関数でするとページが名前と OS を知る | 妥当 | §8.1: main の `redact.ts`、`pathsIgnoreCase` |
