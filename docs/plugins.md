# elecdex プラグイン仕様（v0.0.5: widget プラグイン、apiVersion 2: canvas・keys・sound）

> 状態: **v0.0.5 で実装済み**。範囲は **widget プラグイン**（ペインを足す）。端末に書き込む command プラグインは §11 のとおり後続版。
> **apiVersion 2**（canvas ブロック・キー入力・音）は §13（2026-09-27 実装、未リリース）。
> 同梱サンプルは `examples/plugins/pomodoro/`（ポモドーロタイマー、新しい plugins フォルダに書かれる）と、
> apiVersion 2 の見本 `examples/plugins/keystream/`（リズムゲーム、フォルダから入れる）。

---

## 1. 方針

| 決定 | 内容 | 理由 |
|---|---|---|
| 配布形式 | `<userData>/plugins/` に `.ts` / `.js` を1枚、または **フォルダ**（`index.ts` と相対 import） | npm・ビルド・パッケージ化が要らない。数百行のプラグインはファイルを分けて保守・テストできる |
| 実行場所 | renderer の **blob Worker、1プラグイン1つ** | Node・DOM・`window.elecdex`・アプリ状態に構造的に届かない。main はテキストを変換するだけで実行しない |
| 構成 | **service**（データの取得と保持、プラグインに1つ）と **view**（ペインごとの描画） | 同じプラグインのペインが2つあっても取得は1回。データはペインを閉じても残る |
| 描画 | **ブロック宣言型**。view はデータ（`Block[]`）を返し、ホストが Svelte で描く | サンドボックスを緩めない。テーマ・フォント・eDEX の見た目に作者の手間なしで揃う |
| 通信 | **宣言し同意したホストだけ**、main が代行する `ctx.fetch`。ログインが要るサイトはプラグイン専用セッション | 外部 API を読むのが最大の用途。renderer の CSP（`connect-src 'self'`）は変えない |
| 信頼 | 置いただけでは**無効**。有効化時に権限を見せて同意を取り、権限が広がったら取り直す | 置かれたファイルが勝手に通信・プロセス一覧の読み取り・常駐を始めない（説明を読むためにトップレベルのコードは動くが、何の権限も持たない。§4.1） |

### 本体との関係

レイアウト側はすでにプラグインを受けられる。`registry.ts` の動的層に `plugin:<id>` で載れば、分割・タブ・移動・保存・ピッカーは変更不要。
全プラグインが共通の `PluginPane.svelte` を component として登録し、それが Worker に view を開かせる。
非公式 API を使うプラグインや個人用のプラグインは userData に置くだけで、このリポジトリには入れない。

**導入**: 設定の PLUGINS に「install from a folder…」がある。main が OS のフォルダ選択を開き
（ページはパスを一切渡さない＝API にパスを取る呼び出しを増やさない）、選ばれたフォルダから
**entry から辿れるモジュールだけ**を `<userData>/plugins/<フォルダ名>` にコピーする
（`src/main/plugins/install.ts`）。`index.ts`/`index.js` から import を辿り、そこで見つかった
ファイルだけが対象で、辿り着かないもの（テスト、古い版、メモ）は**コピーも検査もしない**——
Worker が読み込むのも entry から require されたものだけであり、リポジトリにはプラグイン以外の
ものが一緒に置かれているため。同名があれば置き換えるか尋ねる（権限と保存データは id に紐づく
のでそのまま残り、id が変われば同意は取り直しになる）。入れたプラグインは**無効のまま**で、
手で置いたものと同じ同意の道を通る。

フォルダ名は見ない。`tests/` の中のファイルでも、entry から import していればコピーされる
（していなければコピーされない）。

辿る途中で、実行せずに分かることを確かめる。(1) 各ファイルが sucrase を通ること＝構文、
(2) import がすべて**スキャナがモジュール表に入れるファイル**に解決すること。ここはスキャナの
規則そのもので、コードファイルであること、どの階層でもドット始まりと `node_modules` でないこと、
深さの上限（`PLUGIN_LIMITS.depth`）に収まることを見る——スキャナが束ねないファイルは Worker が
読み込めないファイルであり、コピーしても開いた瞬間に落ちるため。解決規則は Worker の `resolve`
（shared/plugin-runtime.ts）と同じもので、片方を変えたらもう片方も変える。パッケージの import
（`from 'lodash'`）、フォルダの外に出る import、存在しないファイル、コードでないファイルの
import はここで断る——Worker が読み込んだ時点で初めて気づくのでは、インストールし、有効化し、
ペインを出した後になってしまうため。記述子（id・name・panes）の検証だけは実行が要るので、
従来どおり読み込み時に行われ、設定の行に理由が出る。指定されたフォルダがプラグインを
**含んでいる**だけのとき（別の elecdex の plugins フォルダなど）は、その旨を答える。


---

## 2. プラグインの形

```ts
// <userData>/plugins/pomodoro/index.ts
import type { ElecdexPlugin } from '../elecdex-plugin'   // 型だけ。変換時に消える

export default {
  apiVersion: 1,
  id: 'pomodoro',                  // /^[a-z0-9][a-z0-9-]{0,39}$/、全プラグインで一意
  title: 'pomodoro',
  description: 'A focus timer: work, short break, long break.',
  permissions: {
    metrics: [],                   // 購読してよいメトリクス
    hosts: [],                     // ctx.fetch してよいホスト（完全一致）
    session: [],                   // hosts のうち、ログインセッションを使うもの
    background: false,             // ペインが無くても service を動かす
    notify: true,                  // 効果音とシステム通知
  },
  settings: [
    { key: 'work', type: 'number', label: 'Work (min)', default: 25, min: 1, max: 120 },
  ],
  minSize: { w: 180, h: 120 },
  zoom: 'panel',                   // 'full' | 'panel' | 省略（前面表示しない）
  multiple: true,

  service(ctx) { /* 取得・保存・ctx.publish(model) */ },
  view(ctx) { ctx.onData((model) => ctx.render(blocks(model))) },
} satisfies ElecdexPlugin
```

- `export default` にオブジェクトを1つ。`service` / `view` 以外は**データだけ**（descriptor として取り出せること）
- `zoom` はペインを前面に大きく出せるか（Ctrl+Shift+Z、× の隣の ⤢）。`'full'` はワークスペースのほぼ全面で、
  与えられた場所を埋めるペイン（リスト・グラフ・ページ）向け。`'panel'` は真ん中に読みやすい大きさで出す。
  **省略するとボタンも出ず、ショートカットも効かない**（数値がいくつか並ぶだけのペインはこれが正しい）
- `view` は必須、`service` は任意
- 値の import はフォルダ内の相対パスだけ。`require`・パッケージ名・フォルダ外は実行時に throw
- 動的な `import()` は書かない。変換が require に直すが、変換の後に `import` と `(` の形（間に空白とコメントだけ。文字列やコメントの中でも、`import` という名のメソッドでも）が残っていれば、そのプラグインは読まない（`checkNoImport`、issue 29。ページが file:// だったころは、Worker からの `import()` がディスクのどのファイルも読めた。いまはページを app:// から配るのでプラットフォームが断り、これは二重の壁）
- `apiVersion` がこのビルドより新しいものは読まずに「新しい elecdex が必要」と表示。canvas・keys・sound を使うなら 2（§13）

---

## 3. 読み込み（main: `PluginService`）

1. `plugins/` が無ければ作り、同梱サンプル `pomodoro/` を書く。**フォルダが既にあれば（空でも）二度と書かない**
2. `elecdex-plugin.d.ts` を毎回このビルドの API に同期する（手編集不可と明記）。中身は `src/shared/plugin-api.ts` そのもので、ホストとプラグインの型は同じファイルから来る
3. 走査
   - 直下の `*.ts` / `*.js`（`*.d.ts` 除く）は1ファイルのプラグイン
   - 直下のフォルダで `index.ts` か `index.js` を持つものはフォルダのプラグイン。中の `.ts` / `.js` を最大 4 階層・64 ファイルまで読む
   - `lstat` で**通常ファイルとフォルダのみ**（symlink を追わない）
   - 1 プラグイン合計 **1 MiB 超は読まない**
   - 各ファイルを sucrase（`transforms: ['typescript', 'imports']`）で CJS に変換し、`{ "<相対パス>": function (module, exports, require) {…} }` の表にまとめる（ファイル名は `JSON.stringify` で埋める）
   - 変換後に動的な import の形が残るファイルは断る（`checkNoImport`）
   - 失敗はプラグイン単位で隔離し、他を止めない
4. フォルダを再帰で監視（300 ms デバウンス）し、変わったら全体を再走査して、中身のハッシュが変わったものだけ renderer が再起動する
5. **main はコードを実行しない**

変換器は elecxzy と同じ sucrase 3.35.1（最新）。Node の `module.stripTypeScriptTypes` は `export` を CJS にできず、classic Worker で読めないため採らない。

---

## 4. 実行（renderer: `PluginHost`）

### 4.1 descriptor の取り出し

読み込み時に**使い捨て Worker** で評価し、関数を除いた descriptor を返させる（3 秒で terminate）。

- **同意前にトップレベルのコードが動く**。`ctx` も通信も保存も無い Worker の中なので届くものは無いが、CPU は使える。無限ループのプラグインを並べても1コアしか占有しないよう、**1つずつ順に**読む（2026-09-16 のレビューで並列だったのを修正）
- AST からの静的抽出は採らない。`const plugin = {...}; export default plugin` や設定の配列を別ファイルに置く書き方ができなくなり、「1枚置くだけ」の手軽さと引き換えにする利点が、権限を持たないコードの CPU 3 秒に見合わないため
zod で検証し、id 重複・不正な権限・不正な設定定義はそのプラグインをエラーにする。この段階では `ctx` を渡さないので何にも届かない。

### 4.2 プラグインの Worker

```
[prologue]  fetch / XMLHttpRequest / WebSocket / WebTransport / EventSource / importScripts /
            Worker / SharedWorker / indexedDB / caches / BroadcastChannel / RTCPeerConnection /
            Notification を
            自身とプロトタイプの両方から消す。navigator.storage と navigator.locks も消し、
            FontFace はバイト列からだけ作れるようにする（アドレスからは読まない）。
            モジュール表と相対 require を用意
[plugin]    sucrase 変換済みのモジュール表
[runtime]   ctx を組み立て、ホストとのメッセージを処理
```

- **classic Worker**。CSP の `script-src` に `blob:` は無く `worker-src blob:` だけで動く。`eval` も CSP で使えない
- グローバルの消去は多層防御にすぎない。真の封じ込めはアプリ CSP。**CSP を緩める変更をしたら再監査必須**（tests/unit/plugin-csp.test.ts が CSP 文字列を固定する）
- Worker を動かす条件
  - `background` 同意済み: 有効な間ずっと（アプリ起動中）
  - それ以外: そのプラグインのペインが1つ以上ある間。最後のペインが閉じたら terminate
- 有効化の取り消し・ファイル変更・権限拡大で terminate（変更なら作り直す）

### 4.3 暴走対策

- ホストは 2 秒ごとに ping、**5 秒応答が無ければ terminate**。ペインは「plugin not responding」と再起動ボタンに落ちる
- `ctx.render` は 10 fps のフレームループに合わせて間引き、最後の1回だけ描く
- 未捕捉例外はペインにエラー表示（先頭数行）。view の例外はそのペインだけ、service の例外は全ペイン

### 4.4 見えていないとき

ペインが見えない間（隠れたタブ・画面外）は **view の** `ctx.every` を止め、見えたら1回すぐ発火する。
service のタイマーは止めない（データを積む役目だから）。background でないプラグインは、ペインが無くなれば Worker ごと止まる。

---

## 5. `ctx` API（apiVersion 1）

```ts
interface CommonContext<S> {
  readonly settings: S                      // プラグイン設定の値（settings 定義から型が付く）
  readonly locale: string                   // 'ja' | 'en' など、アプリの言語
  every(ms: number, fn: () => void | Promise<void>): () => void   // 最小 1000 ms
  on(event: 'settings', fn: () => void): () => void
  log(...args: unknown[]): void
}

interface ServiceContext<S, M> extends CommonContext<S> {
  publish(model: M): void                   // 全 view に配る。後から開いた view にも最新を渡す
  metrics: { on<K extends MetricSourceId>(id: K, fn: (value: MetricValue<K>) => void): () => void }
  fetch(url: string, init?: { headers?: Record<string, string> }): Promise<PluginResponse>
  storage: { get<T>(key: string): T | undefined; set(key: string, value: unknown): void; delete(key: string): void }
  notify(message: { title: string; body?: string; sound?: boolean }): void   // permissions.notify
  setOptions(key: string, options: readonly { value: string; label: string }[]): void  // select の選択肢
  closeSignIn(): void                        // ログインが通ったらログイン窓を閉じる
  readonly views: { open: number; visible: number }                        // 開いている・見えているペインの数
  on(event: 'settings' | 'session' | 'views', fn: () => void): () => void  // session: ログイン・ログアウトした / views: ペインの開閉と表示の変化
  on(event: 'action', fn: (action: PluginAction) => void): () => void     // view から来た操作
}

interface ViewContext<S, M> extends CommonContext<S> {
  onData(fn: (model: M) => void): () => void
  render(blocks: readonly Block[]): void    // 呼ぶたびに全置き換え
  readonly size: { w: number; h: number }
  readonly visible: boolean
  state: { get<T>(): T | undefined; set(value: unknown): void }   // ペイン状態（JSON、64 KiB）
  subtitle(text: string | null): void
  badge(text: string | null, tone?: Tone): void
  on(event: 'settings' | 'resize' | 'visibility', fn: () => void): () => void
  on(event: 'action', fn: (action: PluginAction) => void): () => void
}

/** list / button のクリック。view が受け、既定で service にも届く。 */
interface PluginAction { action: string; item?: string; pane: string }

interface PluginResponse { status: number; headers: Record<string, string>; text(): string; json(): unknown }
```

- `service` がないプラグインでは `publish` 系は無く、view が `every` などで自分で描く
- `fetch` / `storage` / `metrics` / `notify` は service だけが持つ。取得と保存をプラグインに1か所へ寄せるため
- `views` で、ペインにしか出さないもの（稼働状況など）はペインがある間だけ取り、積み続けるもの（履歴など）は background で取り続ける、と分けられる。数は Worker 内のランタイムが数えるので、ホストとの往復は無い
- view の `on('action')` はペイン固有の反応（表示切替など）に使い、同じ action は service にも届く
- `service` と `view` は解除関数を返してよい（terminate 前に呼ぶが保証はない）

---

## 6. ブロック（描画スペック）

```ts
type Tone = 'ok' | 'warn' | 'danger' | 'dim' | 'accent'

type Block =
  | { t: 'heading'; text: string }
  | { t: 'text'; text: string; tone?: Tone; size?: 'sm' | 'md' | 'lg' }
  | { t: 'big'; value: string; unit?: string; label?: string; tone?: Tone }
  | { t: 'rows'; rows: readonly { label: string; value: string; tone?: Tone }[] }
  | { t: 'bar'; value: number; label?: string; text?: string; tone?: Tone; segments?: number }  // value 0..1
  | { t: 'steps'; count: number; done: number; label?: string; tone?: Tone }                   // ●●●○
  | { t: 'spark'; values: readonly number[]; min?: number; max?: number; label?: string }
  | { t: 'chart'; height?: number
      x: { min: number; max: number; time?: boolean }
      y: { min: number; max: number; unit?: string }
      series: readonly { points: readonly (readonly [number, number])[]; line?: 'solid' | 'dashed' | 'dotted'; tone?: Tone; fill?: boolean }[]
      rules?: readonly { x?: number; y?: number; label?: string; tone?: Tone }[]
      labels?: readonly { x: number; y: number; text: string; tone?: Tone }[] }
  | { t: 'time'; at: number; style: 'relative' | 'countdown' | 'clock' | 'date'; label?: string; tone?: Tone }
  | { t: 'table'; columns: readonly string[]; rows: readonly (readonly string[])[]; align?: readonly ('left' | 'right')[] }
  | { t: 'list'; items: readonly { id: string; text: string; sub?: string; tone?: Tone }[]; action?: string }
  | { t: 'buttons'; items: readonly { action: string; text: string; icon?: ButtonIcon; busy?: boolean; primary?: boolean; disabled?: boolean }[] }
      // icon: refresh / play / pause / stop / skip / reset / add / remove / settings / open。アイコンだけを描き、text はツールチップと読み上げ名になる。busy の間はアイコンが回る（refresh・reset 以外は明滅）
  | { t: 'link'; text: string; href: string }            // https のみ。開くサイト名を必ず添えて描く
  | { t: 'signin'; host: string; text?: string }         // session のホストにログインするボタン
  | { t: 'notice'; text: string; tone?: Tone }           // エラー・出典・「非公式」表示
  | { t: 'divider' }
  | { t: 'canvas'; id: string; height?: number }          // apiVersion 2。Worker が自分で描く面（§13）
```

- `chart` の `fill` は、各位置の線から基線へ、線の色が透明へ消えるグラデーションで塗る（本体の CPU・メモリ・通信のグラフと同じ）
- **色は指定できない**。`tone` を semantic トークンに写す（`accent` はテーマの差し色）。テーマ切替と Business (Light) の暗色補正に自動で追従
- `time` はホストが毎秒描き直す（countdown は `mm:ss`、relative は「2h 13m」）。view が毎秒 render しなくてよい
- `signin` はホストが描くボタンで、**利用者のクリックでだけ**ログイン窓が開く。プラグインから窓を開く API は無い
- 上限: ブロック 200、文字列 2,000 字、`spark` 512 点、`chart` 系列 8・各 1,024 点・目盛りと補助線 16・高さ 40〜400、`table` 200 行・12 列、`list` 200 件、`buttons` 8 個。ブロック数の超過はペインに注記し、文字列と配列は黙って切り詰める。`list` の行の `id` は重ねない（同じ `id` の行があるとブロックごと落とし、理由をペインに出す）
- `time` は `size: 'md' | 'lg'` で大きさを選べる
- ホストが zod で検証する。不正なブロックはそれだけ落とし、理由をペインに出す。HTML は解釈しない
- `link` は、文字列がサイト名や URL に見えるなら `href` のホストと一致しなければ落とす。一致しても、描くときは開くサイトのホスト名を文字列の隣に必ず出す（表示と遷移先の食い違いによる誘導を防ぐ）

---

## 7. 通信（main: `PluginNet`）

renderer の `PluginHost` が Worker の `ctx.fetch` を中継し、**Worker を所有するプラグイン id を自分で付けて** main に送る（プラグインは他を名乗れない）。main は renderer から来た descriptor を信じず、settings.json の**同意済み権限だけ**を見る。

| 規則 | 値 |
|---|---|
| スキーム | `https:` のみ |
| ホスト | 同意済み `hosts` に完全一致。ワイルドカード・IP リテラル・`localhost` は宣言できない |
| メソッド | GET のみ（v1） |
| ヘッダ | プラグイン指定は `accept` / `accept-language` / `authorization` / `x-*` のみ |
| リダイレクト | 最大 3 回、行き先も同意済みホストに限る。最初の要求と別オリジンに移ったら、以後は `authorization` と `x-*` を送らない（ブラウザと同じく、あるサイト用の資格情報を次のサイトに渡さない） |
| 応答 | 1 MiB 上限、15 秒タイムアウト。`set-cookie` は返さない |
| 頻度 | プラグインごとにトークンバケット（容量 5、毎分 30 回分を補充）。超過は即エラー |

### 7.1 セッション

- `session` に挙げたホストへの取得は、プラグイン専用の保存領域 `persist:plugin-<id>` の Cookie を付けて、Electron の `net`（Chromium の通信経路）で送る。User-Agent は Chromium 標準から Electron と elecdex の表記を除いたもの
- それ以外のホストはメモリ上の共用領域で、Cookie を送らず残さない。User-Agent は `elecdex/<version> plugin/<id>`
- 開いている間にその領域の Cookie が変わると（1 秒待ってまとめて）service に `session` イベントを送る。プラグインはそこで取得をやり直し、通るようになったら `ctx.closeSignIn()` で窓を閉じる。ログインのあと利用者が窓を閉じる必要はない
- ログインの自動更新はしない（資格情報は持たない）。領域は永続なので、サイトの Cookie が有効な間は再起動をまたいでログインが続き、切れたらプラグインが `signin` を出して利用者のクリックを待つ
- ログイン窓: `signin` ブロック（または設定の「sign in」）のクリックで開く BrowserWindow。プラグインごとに1枚で、2度目は前面に出すだけ。その領域を使い、preload なし・sandbox・権限要求はすべて拒否。https の遷移は許し（Google などの外部ログインのため）、ポップアップは同じ窓で開き、今の origin をタイトルに出す。閉じたら service に `session` イベント
- 設定の「ログアウト」とプラグインの削除で、その領域を消す
- プラグインから Cookie の値は見えない。見えるのは応答だけ

テストでは `ELECDEX_PLUGIN_HOST_MAP=api.example.test=127.0.0.1:<port>` で、名前のホストへの https をローカルの http スタブに送る。許可判定は本番と同じまま（本番では未設定）。

リダイレクトを1段ずつ判定するため、main は `net.fetch` ではなく `net.request`（`redirect: 'manual'`）を使う。Electron 44 の `net.fetch` は `redirect: 'manual'` を「Redirect was cancelled」で失敗させる（実測）。

---

## 8. 保存・通知・設定

### 8.1 `ctx.storage`

プラグイン単位のキーと値。main が `<userData>/plugin-data/<id>.json` に書く（1 秒デバウンス、終了時に書き出し）。JSON で合計 1 MiB 上限、超える `set` は例外。キーは `[A-Za-z0-9_.:-]` の 1〜100 文字で、`__proto__`・`constructor`・`prototype` は使えない（Worker と main の両方で確かめる）。起動時に全体を Worker に渡すので `get` は同期。ファイルがあるのに読めない（他のプログラムが開いたまま）ときは、少し間をおいて何度か読み直し、それでも読めなければ service を起動しない。空として渡すと、プラグインはそれを自分の保存したものと取り違え、その間の `set` は main がすべて断るため。ペインは失敗と理由を表示し、restart でやり直す（2026-11-27）。

### 8.2 `ctx.notify`

`permissions.notify` に同意したプラグインだけ。アプリ内ではペインを光らせ、インターフェース音が有効ならチャイムを鳴らす（`sound: false` で鳴らさない）。ウィンドウが前面にないときはシステム通知も出す。システム通知は main が数え、続けて 2 回まで、その後は 1 分に 6 回まで（光とチャイムはインターフェース音の間隔だけで抑える）。

### 8.3 状態

`settings.plugins[<id>] = { enabled, granted: { metrics, hosts, session, background, notify }, values }`

- `power.battery` に `remainingSeconds`（OS の見積もった残り時間、秒。AC のときや読めないときは null）を足した（*unreleased*）。電池のレポート `power.report` は非公開の指標で、プラグインには渡さない
- `granted.metrics` にはプラグインに渡せる指標（`PLUGIN_METRIC_SOURCE_IDS`）しか残らない。settings.json を手で書いても `net.sockets` などの非公開の指標は読み込みで落ち、ホストも購読しない（2026-10-14、レビューで）
- 設定の `secret: true` は入力欄を伏せるだけで、値は settings.json に平文で入り、Worker にもそのまま渡る（AI のキーのような暗号化はしない）。見られて困るものは、プラグインが自分で `ctx.storage` に置くか、サインイン（§7.1）を使う
- 設定の `description` は欄の下に出る（ツールチップにはしない）

- 新しく見つかったプラグインは `enabled: false`
- 有効化時に権限を平易な説明付きで見せて同意を取る
  - メトリクス: `proc.list` は「動いているプログラム名が見える」、`net.connections` は「通信先の IP が見える」など
  - 求められるのは `PLUGIN_METRIC_SOURCE_IDS`（`shared/metrics.ts`）にあるソースだけ。接続一覧ペインの `net.sockets`（どのプログラムがどこと通信しているか）は `PRIVATE_METRIC_SOURCE_IDS` にあり、**どのプラグインにも許可できない**。新しいソースは必ずどちらかに入れる（単体テストが確かめる）
  - `session`: 「このサイトにあなたとしてアクセスします」
  - `background`: 「ペインを閉じても動き続けます」
  - `keys`: 「ペインにフォーカスがある間に押したキーを受け取ります（Ctrl や Alt との組み合わせは渡しません）」、`sound`: 「音楽と音を鳴らします」（§13）
- **ファイルを編集しても、権限が広がらなければ同意は保つ**（開発中の保存のたびに聞かない）。広がったら動かさず「要同意」
- 同意は id と**ファイル名（またはフォルダ名）**の組に結びつける（`settings.plugins[id].key`）。別のファイルが同じ id を名乗っても権限は引き継がず、「x.ts が y.ts に同意した id を使っている」と示して聞き直す
- 個人情報に当たるメトリクス（プロセス名、接続先、ネットワークアドレス、機種、OS とマシン名）と通信先を同時に求めるプラグインには、同意画面で「それらを通信先へ送れる」と明記する
- フォルダから消えたプラグインの同意は自動では外さない。エディタの保存（一時的な削除や改名）で無効になるのを避けるため。消す場合は設定の「忘れる」を使う

### 8.4 設定ダイアログ「plugins」

ファイル一覧、状態（有効・無効・要同意・エラー・新しい elecdex が必要）、権限、有効化トグル、プラグイン設定（`settings` 定義から生成。型は `string` / `number` / `boolean` / `select`）、サインインとログアウト、「忘れる」（保存データとセッションを消して設定から外す）、「フォルダを開く」。保存すれば自動で読み直すので再読み込みボタンは無い。`select` の選択肢は定義に書くか、service が `setOptions` で後から渡す。

### 8.5 ピッカーとレイアウト

- 有効なプラグインだけピッカーに出し、「plugin」バッジを付ける
- レイアウトに `plugin:<id>` があるのに無効・削除・エラーなら、ペインは理由と「設定を開く」ボタンを出す（ツリーは消さないので、戻せば復活する）
- ビルトインの上書きはできない（`plugin:` 名前空間で衝突しない）
### 8.6 ペイン状態の再検査

`ctx.state` の 64 KiB 上限は Worker 内のランタイムが守るが、プラグインは `self.postMessage` で直接ホストに送れる。ホストは受け取った値を JSON にして大きさを確かめ、超えたものは layout.json に入れずペインにエラーを出す。

保存された状態は、レイアウトを読み直した後（再起動、レイアウトの切り替え）ペインが Worker に mount するときに渡す。レイアウトはこれを Svelte の状態（プロキシ）として持つので、ホストは `$state.snapshot` で素のデータに写してから送る。プロキシのまま `postMessage` すると DataCloneError で mount が失敗し、view が作られずにペインが空のままになる（2026-09-27 に直した。tests/component/plugins.test.ts と tests/e2e/plugins.spec.ts が再起動の経路を確かめる）。

### 8.7 検討して対応しないもの

- **DNS rebinding・社内ネットワークへの到達**: ホスト名の解決先 IP は確かめない。https 必須・ポート指定不可（443 のみ）・Chromium による証明書検証があり、攻撃者のドメイン名の有効な証明書を持つ 443 番のサービスが手元のネットワークにある状況は現実的でないため、二重解決の複雑さに見合わない

---

## 9. 同梱サンプル: ポモドーロタイマー

`examples/plugins/pomodoro/`（フォルダ形式）。API の主な機能を一通り使う見本で、通信はしない。

- **service**
  - 状態（フェーズ、終了予定時刻、何本目か）を `ctx.storage` に置き、再起動しても続きから
  - フェーズ終了で `ctx.notify`
- **view**
  - `big` の残り時間（`time` countdown）、VFD 風の `bar`（segments）、今日の本数の `steps`、`buttons`（start / pause / skip / reset）
  - ペインが狭いときは数字だけ（`ctx.size`）
- 設定は作業・短い休憩・長い休憩の分数と、長い休憩までの本数

---

## 10. テスト

| 層 | 対象 |
|---|---|
| unit | descriptor・ブロック・設定・Worker からのメッセージの zod 検証。ホスト許可判定（IP・localhost・リダイレクト先）。トークンバケット。ブロック上限の切り詰め。走査のハードニング（symlink・深さ・ファイル数・1 MiB・scaffold 一回性・`.d.ts` 同期）。モジュール表と相対 require。Worker ランタイム（偽の self で ctx を動かす）。ポモドーロの状態遷移 |
| component | `PluginPane` とブロック描画（Worker は差し替え可能なインターフェース越し）: action 送信・見えない間の停止・エラー・not responding・`signin` |
| e2e | 一時 userData にプラグインを置き、有効化 → 同意 → ペイン追加 → 描画。ファイル編集で再読み込み。ローカルスタブへの fetch と未同意ホストの拒否。storage が再起動をまたぐ。閉じたら Worker・タイマー・fetch が止まる |
| security | Worker 内で `fetch` 等が使えない（プロトタイプ経由も CSP で届かない）、CSP 文字列の固定、無限ループの terminate、他プラグイン id の詐称不可、権限拡大で止まる |

外部サービスには一切つながない。

---

## 11. 後続版に回すもの

- **command プラグイン**（アクティブ端末の可視テキスト・cwd・直前コマンドの終了コードを受け、書き込みを返す）。キーバインド割り当てかコマンドパレットかを決めてから
- `columns` による横並び、ペインごとの設定フォーム（`canvas` ブロックは apiVersion 2 で実装した。§13）
- POST 等の GET 以外

---

## 12. 実装順（v0.0.5）

1. 共有の型とスキーマ（`plugin-api.ts`、`plugins.ts`）、設定の `plugins`
2. `PluginService`（走査・変換・監視・`.d.ts`・scaffold）、`PluginNet`、storage、ログイン窓、通知、IPC
3. Worker ランタイムと `PluginHost`（descriptor・常駐・ping・メトリクス中継）
4. `PluginPane.svelte` とブロック
5. 設定ダイアログ・ピッカー・レイアウトの欠落表示
6. ポモドーロ、e2e、README、decisions.md

---

## 13. canvas・keys・sound（apiVersion 2）

> 状態: 実装済み（2026-09-27、未リリース）。見本は `examples/plugins/keystream/`（リズムゲーム KEYSTREAM）。
> ブロックでは描けないもの——表示レートで動く絵、押したキーへの即座の反応、音楽——のための 3 つの汎用の機能。
> どれもゲーム専用ではなく、メトロノーム・可視化・別のゲームにもそのまま使える。

### 13.1 方針

| 決定 | 内容 | 理由 |
|---|---|---|
| 版 | 使うプラグインは `apiVersion: 2` を宣言する。`permissions.keys` / `sound` は 2 でしか宣言できない（記述子の検証で断る） | 古い elecdex はこの権限を黙って捨てて動かしてしまう。2 と宣言すれば「新しい elecdex が必要」と言う。1 のプラグインはこれまでどおり読む |
| 描画 | `canvas` ブロック。ホストが `<canvas>` を作り `transferControlToOffscreen()` で Worker に**渡し切る**。2D のみ | Worker の中で描けば、ページにコードを持ち込まずに自由な絵が描ける。WebGL は GPU コンテキストの予算（CLAUDE.md）を食うので出さない |
| フレーム | `ctx.animate(fn)`。Worker の `requestAnimationFrame` を、ペインが見えていてウィンドウが画面にある間だけ回す | 10 fps のフレームループでは落ちてくるノーツが読めない（ELEC と同じ判断）。見えない間は 1 フレームも描かない |
| キー | `permissions.keys`。**ペイン自身にフォーカスがある間**だけ、Ctrl・Alt・システムキーを含まないキーを `code` で渡す。ペインの隅にホストが **KEYS** のランプを出す | シェルやアプリのショートカットを奪わない。キーを取っている間を、プラグインが描けない場所で必ず見せる（偽の入力欄への誘導を防ぐ） |
| 音 | `permissions.sound`。ホストの合成音源（Web Audio。サンプルは使わない）に、音色と時刻を指定した音符を渡す | Worker には Web Audio が無い。音色を固定の一覧にすれば、音量と同時発音数をホストが抑えられる |
| 時計 | 時刻はすべて Worker の `performance.now()`（ミリ秒）。ページと Worker の間は `timeOrigin` を足したエポックミリ秒で渡す | ページと Worker は時間原点が違う。キーの時刻、フレームの時刻、音の時刻が 1 本の時計にそろえば、判定も表示も音もずれない |

### 13.2 `canvas` ブロックと `ctx.surface`

```ts
{ t: 'canvas', id: 'screen' }             // 高さを省くとペインの残りを埋める
{ t: 'canvas', id: 'meter', height: 120 } // CSS px、40〜2000
```

- id は `/^[a-z0-9][a-z0-9-]{0,39}$/`。1 ペインに 4 つまで、同じ id は 2 つ目から落とす（`readBlocks`）
- 描けるようになると view に `surface` イベント。`ctx.surface(id)` で今のものを取れる。`g` は CSS px 単位に拡大済みの 2D コンテキスト（`Canvas2D`、plugin-api.ts に DOM 型なしで書き出した部分集合）、`w`・`h` は CSS px、`dpr` は画素比
- 大きさが変わる（ペインのリサイズ、画素比の違う画面への移動）と、キャンバスは消えて `surface` がもう一度来る。描き直す
- 大きさ 0（タブの裏）は伝えない。消した絵を誰にも見せないために描き直させることはしない。キャンバスを Worker に渡すのは ResizeObserver の最初の報告のとき（デバイス画素の大きさが分かってから）。先に渡すと、ペインが現れるときに 2 度大きさを決め直す（1 度消える）
- 大きさは CSS px の実数と、ブラウザーが言うデバイス画素（`devicePixelContentBoxSize`）で伝え、キャンバスはデバイス画素ちょうどの大きさにする。丸めで 1 px ずれると、拡大縮小されてにじむ
- **キャンバスは 1 つの Worker にしか渡せない**。プラグインの再起動（編集・restart）ではペインの「epoch」が上がり、ホストが canvas 要素ごと作り直して新しい Worker に渡す
- `ctx.theme`: テーマの色（`ground`・`text`・`accent` など 15 色、ページが計算した `rgb()`）・フォント・明暗・モーション低減。テーマが変わると `theme` イベント
- アプリのフォント（Chakra Petch・Saira Condensed・JetBrains Mono）は、最初の canvas のときにホストがバイト列で Worker に渡し、Worker が `FontFace` にする。ページの `@font-face` は Worker に届かず、プラグインの Worker には fetch も無い（CSP も `font-src 'self'`）ため。フォントのモジュールは遅延読み込みで、canvas を使うプラグインが無ければ読まない。読み終わると `theme` イベントで描き直させる

### 13.3 `ctx.animate`

- `ctx.animate(fn)` は解除関数を返す。`fn(now)` は表示のフレームごと、ペインが見えていて（`visible`）ウィンドウが最小化・格納されていない間だけ呼ばれる
- **動くものが無くなったら止める**のはプラグインの責任。KEYSTREAM はメニューで静止し、エフェクトが消えたところで止める（メニューで止まっている間は、KEYSTREAM 1 ペインだけのアプリ全体で約 2%）
- 実測（2026-09-27、Windows 開発機、1920×1080、KEYSTREAM 1 ペインのアプリ全体、1 コア比）: 演奏中 約 65%。内訳は、ペイン全面のキャンバスを毎フレーム出すだけで約 33%、合成音の伴奏が約 6%、描画が約 26%。ELEC ペイン（§5.8）と同じく、滑らかさを取った

### 13.4 `ctx.keys`

```ts
permissions: { keys: true }
ctx.on('key', (k) => { k.code; k.down; k.shift; k.at })   // at は Worker の時計
ctx.on('focus', () => ctx.keys.focused)
ctx.keys.labels.KeyQ                                        // この配列で印字されている文字（AZERTY なら 'A'）
```

- 渡すのは `PLUGIN_KEY_CODES`（英字・数字・記号・Space・Enter・Escape・Backspace・矢印）だけ。**Ctrl / Alt / システムキーとの組み合わせ、Tab、ファンクションキー、IME の変換中は渡さない**（`keyFate`、shared/plugin-keys.ts）。押しっぱなしのリピートはページから取り上げるが渡さない
- ペインは `tabindex=0`・`role="application"` になり、クリックでフォーカスを取る。ボタンなどペインの中の部品にフォーカスがあるときは渡さない
- フォーカスかウィンドウのフォーカスが離れると、押されたままのキーを「離した」として渡し、`focus` イベント
- Escape は、ペインが前面表示（Ctrl+Shift+Z）のときはワークスペースが先に取って戻す（既存の規則）
- `labels` は `navigator.keyboard.getLayoutMap()` から。取れなければ US 配列の表記

### 13.5 `ctx.sound` と `ctx.keys.play`

```ts
permissions: { sound: true }
ctx.sound.play([{ voice: 'epiano', pitch: 64, at: now + 500, length: 300, level: 0.8, pan: 0 }])
ctx.sound.stop()                                  // このペインの音を止め、予約を捨てる
ctx.keys.play({ KeyA: { voice: 'epiano', pitch: 60 } })   // キーを押した瞬間にホストが鳴らす
ctx.keys.play({ KeyA: { voice: 'lead', pitch: 60, hold: true } })   // 押している間だけ鳴る
ctx.keys.sustain(true)                            // サステインペダル: 離したキーの音も鳴り続ける
```

- 音色: `piano`・`epiano`・`lead`・`guitar`・`chip`・`bass`・`pluck`・`pad`・`organ`・`marimba`・`ebass`・`kick`・`snare`・`clap`・`hat`・`openhat`・`crash`・`tom`（renderer/plugins/voices.ts。インターフェース音と同じく合成で、ファイルもライセンスも無い）。`piano`（§13.8）、`guitar`（§13.9）、ドラム（§13.10）、`epiano`（§13.11）、`chip`（§13.12）、`lead`・`bass`・`pad`・`pluck`（§13.13）、`organ`（§13.14）、`marimba`（§13.15）、`ebass`（§13.16）、つまり全音色は音符ごとのノードの組み合わせでなく、音声スレッドで楽器の物理や回路のモデルを計算する
- `ctx.keys.sustain` のペダルは、押さえている音を鳴らし続けるだけでなく、ピアノの弦のダンパーも上げる（打っていない弦が共鳴する。§13.8）
- `at` は「聞こえる時刻」。ホストは出力のタイムスタンプ（`getOutputTimestamp`）でコンテキストの時刻に直すので、出力の遅延を含めて合う。過去の時刻と省略はすぐ鳴らす
- 1 回に 4096 音まで、10 分先まで、1 ペインの予約は 16384 音まで。曲を丸ごと渡すと長い曲や密な曲はこの上限に当たるので、数秒先までずつ渡すのがよい（KEYSTREAM は 5 秒先まで、残りが 3 秒を切ったら次を渡す。schedule.ts）。音高 0〜127、長さ 30 秒まで、音量 0〜1、定位 −1〜1 に丸める（`readNote`、shared/plugin-sound.ts）。遠い音符はキューで待ち、鳴る 250 ms 前にノードになる（曲を丸ごと渡してもノードは数個ずつ）
- 同時発音は 64 まで（古いものから切る）。最後にリミッターを通す
- **`keys.play` の音はホストがキーを受けた場で鳴らし、それから Worker にキーを渡す**。楽器が Worker の往復を待たない
- `hold` の付いた音はキーを押している間（30 秒まで）鳴り、キーが上がると音色ごとのリリースで消える（`Played.release`）。`keys.sustain(true)` の間は、キーが上がっても鳴り続け、`sustain(false)` で上がっているキーの音をすべて離す。鳴り続けているキーをもう一度打つと、前の音は止めてから鳴らし直す（ピアノのダンパーと同じ）。この規則は renderer/plugins/held.ts（`HeldNotes`）にまとめ、合成音源とは関数 2 つでつなぐ
- `sound.stop()` はペインの音をすべて止めるので、押さえている音とペダルの状態もホストから消える。ペダルを踏んだままにしたいプラグインは、止めたあとに `sustain(true)` を送り直す（KEYSTREAM の FREE モードがそうしている）
- インターフェース音のオン・オフとは別（プラグインの音量はプラグインの設定で持つ）。ペインが閉じる・Worker が止まると、そのペインの音は止まる。見えなくなったときに止めるかはプラグインが決める（KEYSTREAM は一時停止する）
- 何も鳴らなくなって 4 秒で AudioContext を suspend する（待機中に音声スレッドを回さない）
- テストでは音量 0 のまま鳴らし、ペインの `data-notes`（合成音源が受け取った音符の数）で確かめる

### 13.6 同意と検査

- 同意画面の文言: keys「ペインにフォーカスがある間に押したキーを受け取る（Ctrl や Alt との組み合わせは渡さない）」、sound「音楽と音を鳴らす」
- keys・sound は main を通らない（ページのホストが持つ）。メトリクスの中継と同じく、ホストが settings.json の同意（`grant.keys` / `grant.sound`）を見てから渡す・鳴らす。Worker 内のランタイムも、宣言していない `ctx.keys` / `ctx.sound` は例外にする
- 検査: Worker から来る `sound`・`sound-stop`・`keymap` は `WorkerMessageSchema` で形を、`readNotes` / `readKeymap` で中身を確かめる

### 13.7 見本: KEYSTREAM（`examples/plugins/keystream/`）

落ちてくる文字を判定線で打つと主旋律が鳴り、伴奏はゲームが鳴らすリズムゲーム。インストールは設定の「install from a folder」でこのフォルダを選ぶ（新しい plugins フォルダには書かない。keys と sound の同意が要るため）。

- **鍵盤**: ホーム段（A〜'）が白鍵、その上の段が黒鍵。QWERTY の段のずれが鍵盤の黒鍵の並びにそのまま重なる（R と I の位置は E–F、B–C の間で、鍵盤にも黒鍵が無い）。18 キーで C4〜F5、どの曲でも同じキーは同じ音（keyboard.ts）
- **譜面**: 旋律を「打つキーの文字」で書く（`'h.k.;-lk|h--.fghk'`、notation.ts）。伴奏は曲ごとに書く（`band`、arrange.ts）: 16 分 16 個で 1 小節のパターン（section。キック・スネア・クラップ・ハット・オープンハット・タム・クラッシュ、ベース、コード、アルペジオ、パッド）を幾つかと、各小節がどれを鳴らすかの並び（form。`*` で小節の頭にクラッシュ、`!` で最後の拍をスネアのロール）。ベースとコードはその小節のコードに従い、コードは旋律の下（D3〜C#4）に置く。どの曲にもある小節は songs/parts.ts。曲の拍の置き方に伴奏を合わせるため、スタイルから組み立てる方式はやめた
- **曲**: 21 曲、やさしい順（NORMAL の星の順。単体テストが一覧をこの順に保つ）。どの曲も `style`（HOUSE・J-POP・CHIPTUNE …）を持ち、メニューの行と結果に出す（曲を選ぶ手がかり）。その上にメニューのタブにする `genre`（CLASSICS 8・POP 4・DANCE 5・ELECTRO 4、genres.ts）を持つ。elecdex のオリジナル 13 曲: BOOT SEQUENCE（118 BPM、シンセウェイブ）・SAKURA SIGNAL（140、J-POP 風。A メロは 1 小節ずつ下がるベース、サビは F–G–Em–Am）・NEON CIRCUIT（120、ハウス）・HOTLINK（128、ファンク寄りのハウス。Grok に書いてもらった曲を、鳴らないキー `c` を `s` に直して収めた）・AFTERGLOW（124、ディスコハウス）・LOOPBACK（112、シティポップ。Fmaj7–E7–Am7–Gm7 C7 のループにファンクのキックとゴーストノート入りのスネア、スラップベース、ローズ。どれも旋律が動く 8 分の上に置く。サビは Dm7–G7 の上のロングトーン）・HEART PROTOCOL（124、K-POP 風。808 のヴァース、ハーフタイムのプリコーラス、フック、ダンスブレイク）・ZERO GRAVITY（128、EDM。ブレイクダウン、ビルドアップ、ドロップ）・PIXEL RUSH（160、チップチューン。16 分のアルペジオとオフビートのコードを chip の音色で。サビに 16 分の駆け下り、ハーフタイムのブリッジ。`band.arp` でアルペジオの音色を指定できる）・PACKET STORM（150、ユーロビート）・OVERCLOCK（172、ドラムンベース）・FEVER CALL（180、アイドルポップ）・REDLINE（200、J-CORE）。**FEVER CALL と REDLINE は EASY で乗るための曲**（利用者の依頼 2026-09-28）: EASY は拍の上の音だけを打つので、旋律の拍の上をパートごとに 1 つのキーに揃え（FEVER CALL はヴァースが G、サビが ;。REDLINE はヴァースが H、ドロップは和音ごとに ; ' L ; と隣り合うキー）、旋律の動きは裏拍に置いた。EASY は 1 つのキーをリズムに合わせて叩くだけで、残りはゲームが歌う。NORMAL は裏拍も自分で打つ。FEVER CALL のプリコーラスは 1 小節ごとに H J K L と上がってサビの ; へ、ブレイクは 3・3・2 の掛け声。2 番のヴァースは後半で拍のキーが H に上がってプリコーラスへつながり、最後のサビの後半は拍のキーが ; L K と 1 小節ずつ下りて終わりの C に着く。REDLINE のドロップは同じキーを 1・2・2 の裏・3 の裏・4 で叩くトランスのリフ。2 番のヴァースは拍を小節ごとに和音の根音（H F G）に置き、2 回目のドロップの後半は 3 度上（K K J）で応え、ハーフタイムのブレイクダウン（1 小節に長い音 1 つ）で手を休めてから、最後のドロップは 4 拍とも打つ（最初の版は単調すぎた、と利用者。2026-09-28）。拍の上の持続音は和音に合わせた（サビの F は Fmaj7、REDLINE のヴァースの E の上の A は Esus4 からの掛留）。星は NORMAL が 4、EASY が 2（同じキーの連打を軽く数えるので）。**伴奏は旋律のリズムで打つ**: コードとベースは旋律が打つ所（か伸ばしている間）にだけ鳴り、キックは EASY で打つ拍のすべてに入る。旋律の 8 分より細かいのは弱いハイハットだけ（最初の版はサビのコードが 16 分の先取り、REDLINE のベースが裏拍で、旋律と別のリズムを刻んでいて乗りにくかった。利用者の指摘）。単体テストが、この 2 曲のベースとコードが旋律の休みに鳴らないことを保つ。**どの曲の伴奏も 16 分の裏で勝手に打たない**: キック・スネア・クラップ・タム・ベース・コードが 16 分の裏（8 分の間）で鳴るのは、旋律がそこで打つか伸ばしている間だけ（ハイハットとアルペジオは地の刻みなので除く）。8 分で動く旋律の下で 16 分先取りのコード（以前の `COMP_PUSH`）やファンクのキックが鳴ると、プレイヤーが打つのと別のリズムになる。単体テストが全曲をこれに保つ。パブリックドメインの 8 曲を原曲の旋律から編曲: TWINKLE（きらきら星）・FROG CHORUS（かえるの合唱。伴奏が 2 小節遅れで旋律を追う輪唱、`round`）・ODE TO JOY（ベートーヴェン「歓喜の歌」）・SWAN LAKE（チャイコフスキー「白鳥の湖」情景の主題、トランス）・GALOP INFERNAL（オッフェンバック「天国と地獄」）・SYMPHONY 40（モーツァルト「交響曲第 40 番」冒頭）・MOUNTAIN KING（グリーグ「山の魔王の宮殿にて」、96→176 BPM）・TURKISH MARCH（モーツァルト「トルコ行進曲」、原曲の 5 度下の D マイナー）。どれも GPL-3.0。シューベルト「魔王」は入れていない（知られているのはピアノの 3 連符の連打で、歌の旋律は確かに書けない）
- **バンドの音色**: 曲の `band` で、コード（`comp`、既定はエレピ）、アルペジオ（`arp`、既定はプラック）、ベース（`bass`、既定はシンセベース）の音色を選べる。シティポップ・J-POP・ディスコ・ファンク（LOOPBACK、SAKURA SIGNAL、AFTERGLOW、HOTLINK）はバンドのエレキベース（`ebass`）、GALOP INFERNAL のオンパはオルガン、TWINKLE のコードと FROG CHORUS の輪唱はマリンバ
- **難易度**: EASY は拍頭の音だけを打ち、残りはゲームが弾く。NORMAL は全部。HARD は判定幅を 3/4 にし、SIGNAL が尽きると NO CARRIER で終わる
- **判定**: SYNC ±40 ms、LOCK ±80、ACK ±120、打てなかった音は DROP で鳴らない。どの音にも当たらないキーは STRAY と数えるが罰しない。**時計は 1 本**: キーは `KeyboardEvent.timeStamp`（OS が受けた時刻）をエポックに直して Worker へ渡し、音は `getOutputTimestamp` で「聞こえる時刻」をその時計に合わせ、フレームは Worker の rAF の時刻（§13.1）。音の時刻ちょうどにキーを発火させると判定は +0.0〜0.3 ms（e2e で計測、2026-09-28）。**描画は 1 フレーム先を描く**（frame-lead.ts）: rAF の時刻はそのフレームが始まった vsync で、描いた絵は次の vsync に出るので、そのままではノーツが線に着くのが音より 1 フレーム（60 Hz で 17 ms、SYNC の幅の半分）遅れて見え、目で合わせる人がその分だけ遅れる。フレームの間隔をフレーム自身から測り（中央値、120 Hz なら 8 ms）、レーン・カウント・FREE の拍の脈をその分先の時刻で描く。判定はキーの時刻のままで、この補正には触れない。残るのは奏者とキーボードの分（下の「設定」）で、結果画面が設定すべき Timing offset を SET OFFSET +20 のように教える
- **画面**: ヘッダー（スコア・チェイン・精度・SIGNAL ゲージ）、ピアノロール状のレーン、判定線、eDEX-UI のオンスクリーンキーボード。幅があれば左に打鍵のログ（TX）、右にこれから打つ文字の列（RX）と曲の位置。読み込みは起動ログ風。
- **メニュー**（draw/menu.ts、動きは draw/menu-motion.ts）: ディレクトリの一覧風。上にタブ（ALL と 4 ジャンル（曲数付き）、その後に FREE PLAY。←→ で替える）、行は通し番号・難しさの星・曲名・スタイルと作者・テンポ・長さ・選んでいる難易度の最高記録。FREE PLAY は ALL の最後と FREE PLAY のタブにだけ出て、ジャンルのタブには出ない（`rowsOf`。利用者の決定 2026-09-28）。星は 1〜5 で、選んでいる難易度の音符から出す（1 秒あたりの平均と、いちばん混む 4 秒の平均の中間、difficulty.ts。直前と同じキーの音は 0.6 個と数える（`REPEAT_WEIGHT`: 同じキーをもう一度打つのに要るのはタイミングだけで、キーを探す手の移動が無い）。HARD は NORMAL と同じ音符だが、判定幅が狭く SIGNAL が尽きると終わる分を音符からは測れないので、NORMAL の星に 1 つ足す（5 が上限、`levelStars`。利用者の決定 2026-09-28、当面の扱いで後で見直す。音符を増やして難しくするのは、今でも HARD が難しいので採らない））。狭いペインでは星を「★3」の 1 つにまとめ、テンポが変わる曲は単位を省いて（96→176）スタイルの語を残す。一覧が長ければスクロールして選んだ曲の FIRST LINE の場所を残し、一覧の高さはいちばん長いタブに合わせて固定する（タブを替えても下の段が動かない。短いタブの空きは点線の空き枠）。動き（elecdex の作法に合わせた。モーション低減では止まる）: タブを替えると一覧がペインの電源のオン・オフのように 1 本の線に畳まれて新しい一覧が開き、選んだタブの帯が滑って移る。行はランチャーやファイルシステムのタイルのように上から順に現れる。↑↓ でカーソルが残像を曳いて行へ素早く移り（ヒュンという息の音付き）、選んだ曲の曲名がランダムな文字から左から順に確定し（デコード）、詳細の行と FIRST LINE が打ち直され、星が 1 つずつ点く。**難易度は一覧でも、曲を選んだ後のパネルでも選べる**（利用者の決定 2026-09-28。一度パネルだけにしたが、一覧の最高記録がどの難易度のものか分からなくなったので戻した）: 一覧の下の段に LEVEL と EASY / NORMAL / HARD のチップ（光の帯が滑って移る）、その難易度が何を求めるか、楽器の札を並べ、< > で難易度を替える（一覧の星と最高記録もその難易度になる。FREE PLAY を選んでいる間は難易度が無いので何もしない）。Enter で、選んだ曲の難易度のパネルが一覧の上に 1 本の線から開く（ペインの電源オンと同じ）。EASY / NORMAL / HARD の 3 行に、その難易度の星・打つ音の数・最高記録・何を求めるかを並べ、↑↓・←→・< > で光の帯が残像を曳いて移る。Enter でその行が eDEX のタイルと同じく 100 ms 周期で約 0.5 秒点滅してから始まる（点滅中は他のキーを受けない）。Esc / Backspace でパネルが線に畳まれて一覧へ戻る。FREE PLAY は難易度が無いので Enter ですぐ始まる。短い一覧ではパネルは要るだけの高さを取って下の詳細の上に重なる。曲から戻るとメニューは曲選びから。タブと難易度の切り替えに短い電子音、開始に上がる 2 音（プラグインの音量に従う）。**プレビュー**（preview.ts）: カーソルが 0.4 秒止まると、その曲の聴きどころ（曲ごとに `preview` で小節を指定。`barsIn(INTRO, ...VERSE)` のように前の行から数える。無ければ旋律の始まり）から、小節単位で約 15 秒の伴奏と主旋律を、フェードイン・アウトと 0.7 秒の間を挟んでループする。詳細の行の端に ▶ PREVIEW。**Space でプレビューを切る・入れる**（曲選びでもパネルでも。切ると鳴っているものがすぐ止まり、詳細の端が PREVIEW OFF になる。入れるとカーソルの静止を待ってから鳴る。どちらかはペインの状態 `preview` に残す）。数秒先までずつ `ctx.every` で送るので、再生中にメニューは描き直さない。カーソルの移動・タブの切り替え・開始・フォーカスが外れる・見えなくなると止まる。音量 0 なら鳴らさない
- **結果**: ゲームのリザルト画面の運び（draw/result.ts、result-parts.ts）: 見出しを打ち出し、スコアを数え上げ、判定ごとのバーを順に伸ばしてから、ランクを菱形に叩き込み（S と A は光の輪）、ランプ（CLEAR / FULL CHAIN / ALL SYNC / NO CARRIER、`lampOf`）を押す。前の最高との差、FAST / SLOW（SYNC の外の早い・遅い、`fastSlow`）、精度のリング、打鍵のずれの分布を添え、ランクが決まる瞬間にランクに応じた和音を鳴らす（fanfare.ts）。演出は 2.5 秒で終わり、その後の画面は止まる（最後のフレームが静止画面そのもの）。結果は 1 本の光る線から開き（ペインの電源オンと同じ作法）、判定の行はタイルのように左から順に入る。Enter / R を押すと、その案内のキーが 100 ms 周期で 0.4 秒点滅し、画面が線に畳まれてからメニューへ戻る・やり直す（`TUBE`、`EXIT_MS`）。狭いペインでは分析のパネルを 1 行にまとめる
- **操作**: 曲選びでは ↑↓ 曲（タブの中で回る）、←→ か < > でジャンルのタブ（選んでいた曲がそのタブに無ければタブの先頭へ。タブはペインの状態に残す）、Enter で難易度のパネル。パネルでは ↑↓ / ←→ 難易度、Enter 開始、Esc / Backspace 戻る。どちらでも Space でプレビューの入・切。演奏中は Esc / Space 一時停止（R やり直し、Q メニュー）、↑↓ で落下速度。フォーカスが外れる・ペインが見えなくなると一時停止（読み込み中なら、カウントの前で止まって待つ）。再開は 3・2・1 のカウントダウンの後。ただし曲が始まる前（カウントイン中）に止まっていたなら、カウントインを頭から鳴らし直すだけで、カウントの前にカウントは出さない（`Chart.start`、`countWord`）。鍵盤はメニュー・一時停止・結果の画面でも楽器として鳴る（判定はしない。音を覚えるため。一時停止の R と Q は音の無いキー）。音はキーの文字でなく位置で決まることをメニューに書く
- **記録**: service が `ctx.storage` に曲×難易度の最高記録を持つ。service と view は同じ Worker で動くので、view は records.ts を通して直接読み書きする
- **作り**: app.ts はどの画面か（メニュー・演奏・結果・FREE）を持ち、キーを振り分けて描画を呼び分けるだけ。メニュー（タブ・一覧・難易度のパネル・プレビュー）は menu-controller.ts、1 回の演奏（ブートログ・カウント・伴奏を窓ずつ送る・判定・一時停止と再開・結果の集計）は play-controller.ts、曲と譜面・星の作り置きは tracks.ts。コントローラは app.ts が渡す小さな host（ctx・音量・楽器・開始の合図）だけを見る
- **楽器**（instruments.ts）: 数字の段で、どの画面（メニュー・演奏中・一時停止・結果・FREE PLAY）でも一押しで切り替わる。1 E.PIANO、2 PIANO、3 GUITAR、4 SYNTH LEAD、5 CHIP、6 ORGAN、7 MARIMBA、8 E.BASS、9 PAD、0 PLUCK、- SYNTH BASS。曲の途中で持ち替えて演奏を変えられる（判定には影響しない。伴奏の中の主旋律のガイドは次の数秒分から）。切り替えると鍵盤の上に「3  GUITAR」のような札が線から開いて消え、メニューではその楽器で上がる和音を鳴らし、プレビューがその楽器で鳴り直す。選んだ楽器はペインの状態に残す（以前の FREE PLAY の音色があれば引き継ぐ。設定画面の Lead tone は、宣言されなくなった設定の値をホストが渡さないので引き継げない）。**残っていない・知らない楽器・型の違う値は 1（E.PIANO）にフォールバック**し、直した値はすぐペインの状態に書き戻す（`validInstrument`、`instrumentOfVoice`）。メニューとパネルの楽器は、選ばれたタブと同じく塗った札で示し、キーボードがつながったとき（ペインにフォーカス）にも鍵盤の上に今の楽器の札を出す。F キーは使えない: プラグインにはファンクションキー・Tab・Ctrl / Alt との組み合わせを渡さない（§13.4、アプリのショートカットをプラグインが装えないように）。数字の段にしたのは、文字の下の段が DAW のミュージカルタイピングの定番（Z / X オクターブ、C / V ベロシティ。Ableton Live、Logic Pro、GarageBand）で、FREE PLAY がそれに合わせるため（利用者の決定 2026-09-28）
- 設定: 音量、タイミングの補正（ms、既定 0、±150 を 5 刻み）、ガイド（自分のパートを小さく鳴らす）。主旋律の音色は設定から外した（楽器の段で選ぶ）。**補正の既定は 0 のまま**（見直し 2026-09-28）: 音は正確に合わせてあるので、耳で合わせる人の基準は 0。遅れる要因（キーボードのスキャンと USB、有線で 5〜15 ms、無線で 10〜30。目で合わせるなら残る表示の遅れ）と早まる要因（拍に合わせて叩く人は 20〜50 ms 先走る負の非同期、自分の音が出力遅延で遅れて聞こえるのに合わせて早く打つ）が打ち消し合い、平均でどちらに寄るかは人とキーボード次第で、片方に寄せた既定は半分の人を悪くする。その代わり**結果画面が値を教える**（`suggestedOffset`、judge.ts）: 10 音以上打った演奏で、平均のずれをその演奏の補正に足して 5 刻みに丸めた値が今の設定と違えば、分析パネル（狭ければ 1 行のまとめ）に SET OFFSET +20 のように出す。設定の説明文もそこへ導く
- **FREE モード**（free.ts、draw/free.ts）: メニューの FREE PLAY（ALL の最後と FREE PLAY のタブ）。何も落ちてこず、判定もしない。キーは押している間だけ鳴り（`hold`）、Space がサステインペダル（DAW の Tab に当たるが、Tab はプラグインに渡らない）。**DAW のミュージカルタイピングと同じく** Z / X でキー全体を 1 オクターブずつ ±2 まで、C / V で打鍵の強さを 5 段。楽器は数字の段（上の「楽器」）。GUITAR は押さえたまま次のキーを押すとレガート（ハンマリング・スライド）になる。伴奏（メロディなし、カウントなし）は ↑↓（か < >）で曲を選び、Enter で入れる・切る。鳴っている間に ↑↓ で選ぶと、その曲の伴奏へ替わる。一覧は選んだ曲と一緒にスクロールし、鳴っている曲には ▶ が付く（狭いペインでは見出しの BAND に選んでいる曲を出す）。伴奏も数秒先までずつ渡す（`loopBetween`）。弾いた音は鍵盤から上へ伸びる帯になって昇っていき、押さえている音はコード名で示す（chord-name.ts）。フォーカスが外れる・ペインが見えなくなると伴奏は止まる。オクターブと強さはペインの状態に残す（楽器、メニューで選んだ曲・難易度・落下速度も同じく残り、再起動しても同じ所から始まる）

### 13.8 ピアノの音色: 弦の物理モデル（`renderer/plugins/piano/`）

`piano` は、録音もサンプルも使わず、グランドピアノの弦・ハンマー・響板を物理式から計算する。はじめは他の音色と同じく、倍音を並べた波形 2 本にローパスとノイズを掛けたレシピ（voices.ts）だったが、利用者の指摘（ピアノらしくない）から作り直した（decisions.md）。

- **何も録音しない、何も測り取らない**。数値は、コンサートグランドの教科書的な形（弦の長さ・張力・ハンマーの質量・減衰時間）を鍵盤の上の滑らかな曲線にしたもので、音はその物理から出る。録音から取った倍音の表（AMY の方式など）も使わない。ライセンスの要るデータを持ち込まないため
- **弦**（model.ts）: 1 音は弦の部分音ごとの減衰する位相子（モード）の集まり。部分音は硬い弦の非調和性で伸びる（f_n = n f0 √(1 + B n²)、B は中音域で最小、高音で急に大きい）。調律もそれに合わせて低音をわずかに低く、高音を高く（Railsback）。最低音域は巻線 1 本、その上は 2 本、中音域から上は 3 本で、1 音の弦どうしは 1 セント弱ずつずらしてある（毎回同じ、少しだけ不完全なピアノ）
- **二段減衰とうなり**: 1 音の弦は駒でつながる（Weinreich）。弦ごとの極 iω − σ に、駒が全要素へ −η を足した複素対称行列の固有値が、その部分音のモードになる。弦がそろって動くモードは響板へ速くエネルギーを渡し（最初の大きな減衰）、逆向きのモードは残る（あとの長い余韻）。弦の水平方向の振動（駒がほとんど動かない向き）も第 2 の偏波として持つので、低音の 1 本弦にも余韻がある
- **ハンマー**（engine.ts）: フェルトは押しつぶすほど硬くなる（F = K dᵖ、p は低音 2.3 から高音 3.4、損失つき）。打鍵の速さ（音符の `level` を 0.35〜6.5 m/s に対応させる）でハンマーを弦に当て、接触している間は 1 サンプルを 4 段に分けて弦と押し合う。強く打つほど接触が短くなり、音が明るくなる（フィルタではない）。接触時間は C4 の mf で約 2.6 ms、ff で約 1.8 ms
- **縦振動とファントム部分音**: 弦は曲がると伸びるので、駒を弦の向きに押す力が横向きの力の 2 乗に比例する（EA / 2T²）。2 乗にはあらゆる部分音の和の周波数（ファントム部分音）が入り、弦自身の縦振動のモード（低音で基音の約 16〜23 倍）を鳴らす。強打の低音の金属的な響きで、弱く打てばほとんど無い（C4 の弱打で −46 dB、最低音域の最強打で −15 dB）
- **共鳴弦**（sympathy.ts）: ダンパーが上がっている弦は、打たれていなくても駒の動きで鳴る。ペダルを踏んでいる間はすべての弦が、踏んでいなくてもダンパーの無い最上音域（E6 から上。本物のピアノと同じく離しても鳴り続ける）がいつも。各弦の低い 4 部分音を、鳴っている弦が駒に掛ける力で駆動する。打った音の部分音が重なる弦ほど育ち、打鍵の瞬間にはどの弦もかすかに自分の音で鳴る。C4・E4・G4 の和音で、ペダルによる響きは約 −27 dB
- **整音（ボイシング）**: 物理のままだと、短い高音の弦は駒に大きな力を掛け（響板もそこをよく鳴らす）、長い低音の弦は弱い。調律師がハンマーのフェルトを針で柔らかくしたり固めたりして音階をそろえるのと同じく、鍵ごとの利得で、響板を通して聞いた mf の音階が数 dB 以内にそろい両端が少し弱くなるようにした（見直しで、mf の C7 が C4 より 9 dB 大きく、強打の高音がリミッター頼みだった）
- **出力のリミッター**: ホストの 4 本の出力それぞれに、1.5 ms 先読みのピークリミッター（ピアノの出力は 0.8、他は 0.9 を上限。全出力が同じだけ遅れるので時刻はそろう）。上限より下は遅れるだけで何もしない。強打の一瞬の山（1〜2 ms）が合成音源のコンプレッサーに届くと、遅すぎて頭が切れるか、0.1 秒ほど全体を下げていた。整音とあわせ、フォルテッシモの高音の山は、響板と部屋を通して 2.2 から約 1.05 に
- **鍵は弦であって音符ではない**: 鳴っている鍵をもう一度打つと、同じ弦を、揺れている位置のままハンマーが打ち直す。キーを離すとダンパーが下り、減衰が増えるだけ（ダンパーは低音ほど遅い）。止める（`sound.stop`・同時発音の上限）と数十 ms で消える
- **響板と部屋**（body.ts）: 弦の駒への力を、響板のインパルス応答に通す（commuted synthesis: 響板を計算する代わりに、その応答を畳み込む）。響板は数百のモードの板で、密度は一様、損失は数 %。聞こえるのは板の加速度に近いので、1.6 kHz あたりまで 1 オクターブ 6 dB 上がり、最初のモードより下は出ない。左右は少し違う 2 枚の板で、それが広がりになる。部屋は初期反射と、減衰しながら暗くなる残響（約 1.6 秒）。どちらも起動時にレシピから作る（数十 ms）。ハンマーの反動がアクションとフレームから響板に届く「打鍵音」も足す。鍵盤の位置で、低音を左、高音を右に少し振る
- **構成**: 物理（model.ts、engine.ts、sympathy.ts、body.ts）は純粋な TypeScript で、ページにも Web Audio にも依存しない。ピアノは音声スレッドの楽器の 1 つで、ペインごとのホスト（instruments/host.ts）が音色ごとに楽器を持ち（instruments/makers.ts。はじめての音の前に、静かなブロックで先に作る）、ページから音色付きで届く打鍵・離鍵・ペダルを渡し、出力を 4 本に書く（catalog.ts: ピアノ → 響板、ギター → キャビネット、その他、部屋へ送る分）。AudioWorklet（instruments/worklet.ts、Vite が `?worker&url` で別ファイルにし、ページの `script-src 'self'` のまま読み込む）、単体テスト、WAV を書くスクリプト（`node scripts/instruments-wav.mjs [出力先] [音色]`）が同じコードを動かす。ページ側（instruments/hall.ts）はコンテキストごとに 1 回モジュールを読み込み、楽器を鳴らすペインごとに 1 つのバンド（プロセッサー、響板、各出力の行き先）をそのペインのゲインと部屋へつなぐ。合成音源（synth.ts）は楽器の音色の音符だけをそこへ送り、読み込みが済むまでと、読み込めない環境では、voices.ts のレシピで鳴らす。**部屋はすべての音色で 1 つ**（合成音源に 1 つの畳み込み）で、音色ごとに送る量を決める（`ROOM_SEND`: 持続する音と柔らかい音は多め、ドラムとベースは少なめで低音と拍を前に）。ペダルはホストの `keys.sustain` から楽器にも伝える（`sound.stop` で忘れる。押さえている音と同じ）
- **打鍵の時刻**: 音符の開始と離す時刻を、コンテキストの秒でポートに送り、プロセッサーはそのサンプルで打つ。長さの無い音符は、元のレシピと同じ 1.4 秒押してから離す
- **負荷**: 無音のモード（その音の最大から 90 dB 下）は捨てるので、和音の負荷は高い部分音が消えるにつれ下がる。全体の上限 7000 モードを超えると、古い打鍵から切る。実測（2026-09-28、Windows 開発機、Chromium の AudioWorklet でオフライン描画）: 歓喜の歌の両手 3.3%、5〜6 音の和音 3.0%、ペダルでの分散和音 4.7%（共鳴弦 88 本ぶん）、低音 1.8%（1 コア比。響板と部屋の畳み込みは別）。音声スレッドは 1 ブロック（128 サンプル、48 kHz で 2.67 ms）で書き終えなければ音が途切れるので、打鍵の瞬間の仕事を抑えている: 鍵のモデル（固有値など）は静かなブロックで 1 鍵ずつ先に作り（中央の C から外へ）、打ち直しでは配列を確保し直さず、ハンマーは跳ね返った時点で離し、接触の刻みは接触の短い高音だけ細かくする（低音 1、C4 2、高音 4 段）。見直しの前は、ハンマーを打鍵後 12 ms まで 4 段で回していたので 6 音の和音の最初の 5 ブロックが各 2 ms かかり、初めて打つ鍵はそれぞれ 1.4〜3.3 ms を足していた。今は 6 音の新しい和音でも最初のブロックが 1.2 ms、次から 0.3 ms
- **テスト**: tests/unit/piano.test.ts（非調和性、弦の本数、固有値、二段減衰、縦振動の周波数と強さ、強打ほど明るい、ダンパー、打ち直し、止める、予算、共鳴弦、ポートの受け取り、応答の正規化）、tests/component/plugin-piano.test.ts（読み込み前後の切り替え、送る内容、ペダル、読み込めないとき）、e2e（plugins.spec: 本物のアプリで CSP の下に弦が読み込まれて鳴る。`data-strings` を読む）

### 13.9 リードギター: 弦・ピックアップ・アンプ・キャビネット（`renderer/plugins/guitar/`）

`guitar` は歪んだリードギター。ピアノと同じく録音を使わず、弦を物理で、電気系を回路の振る舞いで計算する。利用者の依頼（音色に（リード）ギターを。「まさにギターだ、というレベルまで」）から加えた。

- **弦と指板**（model.ts）: 648 mm スケール、ライトゲージ（.010〜.046、E・A・D が巻線、G から上がプレーン）。音符はリードギタリストが弾く場所で弾く: 5〜15 フレットに入る最も高い弦、無ければ届く最も高い弦（C4 は G 弦 5 フレット、A5 は 1 弦 17 フレット）。**1 本の弦は 1 音しか鳴らせない**ので、同じ弦の次の音は前の音を止める。同時に打った和音（35 ms 以内）の音は、空いている別の弦へ（パワーコードが 1 本の弦に重ならない）
- **撥弦**: ブリッジから 85 mm でピックが弦を押して放す（三角形の初期変位: k 次のモードは sin(kπb)/k²）。強く弾くほどピックの縁が硬く、明るい。モードは硬い弦の非調和性で少し伸び、高い倍音ほど速く減衰（巻線は長く鳴る）。2 回目のピックは鳴っている弦をほぼ止めてから弾く
- **ピックアップ**: ブリッジから 41 mm のリアピックアップが、その位置と幅（12 mm）で弦の速度を拾う（位置による櫛形の谷、幅による高域の減衰）。コイルとケーブルの共振（4.2 kHz 付近の山、その上は落ちる）がハムバッカーの芯
- **アンプ**（amp.ts）: 前段にオーバードライブ（歪ませる前に低音を切って締まりを、中域を持ち上げる「こぶ」）、2 段の非対称なソフトクリップ（真空管のグリッドが片側から導通するので偶数倍音も出る）、段間の結合コンデンサと高域の損失、後段にトーンスタック。**歪みはナイキストを超える倍音を作り、折り返すと音程と無関係な金属的なノイズになるので、4 倍のオーバーサンプリング**で計算し、前後を 4 次のローパスで切る。出力の DC を切る
- **キャビネット**（cabinet.ts）: 4x12 のスピーカーの 1 本にマイクを近づけた応答を、2 次フィルタの縦続（密閉型の低音の共振、箱の谷、コーンのプレゼンスの山、5 kHz より上の急な減衰、コーンの分割振動の谷）で作る。IIR なので最小位相で、スピーカーと同じく前に鳴らない。5 kHz より上がほぼ出ないことが、歪んだギターを「ファズをミキサーに直挿し」ではなくギターの音にする。左右はマイクの位置を少し変えたもの。後ろに左右のディレイ（0.31 秒と 0.46 秒、繰り返すたびに暗く）、部屋へ送る
- **奏法**（engine.ts）: 押さえた音があるうちに次の音が来たら（和音でなく、1 オクターブ以内）、弾き直さずに**レガート**: 2 フレット以内はハンマリング・プリング（音程がすぐ移り、指が少しだけ弦を鳴らす）、それより遠いとスライド（なめらかに滑り、何も足さない）。ただし弦がまだ鳴っている間だけで、弾いたときの 40%（-8 dB）を下回った弦は弾き直す（奏者もそうする。キーが 1 拍ずつ次の音へ鳴り込むリズムゲームの旋律では、1 本の消えてゆく弦の上でスライドが続き、曲の途中で音が消えていた）。押さえ続けると 0.32 秒後から**ベンドのビブラート**（弦を押し上げるので、元の音程より上にしか揺れない。5.4 Hz、最大 32 セント）、0.6 秒後から**アンプのフィードバック**（アンプの音が約 3 ms 後に空気と胴を通って弦に戻る。中域だけを戻す）で、音がいったん減衰してからふくらみ、押さえている間は鳴り続ける。キーを離すと押さえている指で弦をミュートする
- **フィードバックの量**: 歪んだアンプの出力は頭打ちなので、つり合うときの弦の振幅はフィードバックの量に比例する。大きすぎると弦が弾いたときの 40 dB 上まで育って音程が引っ張られた（ビブラートが +50 セントに張り付く）。弾いたときの少し下でつり合う量にした（1.5〜2。弦は −44 dB まで落ちてから −25 dB 前後に戻る）
- **構成**: 弦・アンプ（音声スレッドの楽器、host の出力 1）→ キャビネット・ディレイ・部屋（ページ、instruments/hall.ts）。Worklet が読み込めないときは、2 本のノコギリ波をクリップしてローパスに通すレシピで鳴らす
- **負荷**: Node で 30〜90 倍速（1 コア比 1〜3%）。アンプはオーバーサンプリングで 1 サンプル 24 回の 2 次フィルタと 8 回の tanh
- **テスト**: tests/unit/guitar.test.ts（弦とフレットの選び方、非調和性とピックアップの谷、アンプの無音と DC とクリップ、キャビネットの高域、全音域・全強さで有限、1 本 1 音と和音の割り振り、レガートは弾き直さない・1 オクターブを超えると別の弦・鳴り込む旋律が消えてゆかない、ミュートと休止、フィードバックで持続して有界）

### 13.10 ドラム: アナログのドラムマシンの回路（`renderer/plugins/drums/`）

`kick`・`snare`・`clap`・`hat`・`openhat`・`crash`・`tom` は、音声スレッドの楽器。プラグインのバンドが鳴らす音楽（ハウス、EDM、トランス、シンセウェイブ、チップチューン）のドラムはドラムマシンで鳴らすもので、そこでの「本物」は往年のアナログのドラムマシンなので、その回路が音を作るやり方（公開されている回路の説明から）に従う。録音は使わない。利用者の決定（すべての楽器を本物志向に）から。

- **キック**: サイン波の発振器を、音程の約 5 倍から速く、それから遅く、自分の音程（52 Hz）まで下げる。少し歪ませ、トリガーのクリック（ハイパスしたノイズの数 ms）を足す
- **スネア**: 音程のある胴（185 Hz と 332 Hz、少しだけ下がる）と、ハイパスしたノイズの「スナッピー」
- **クラップ**: バンドパス（1.15 kHz）を通したノイズを、10 ms 間隔で 4 回たたき直し（手が少しずつずれて鳴る）、その後に部屋の尾
- **ハイハットとシンバル**: 和音にならない周波数（205.3、304.4、369.6、522.7、540、800 Hz）の方形波 6 本を、止めずに回し続け（打つたびに違う位置から鳴る）、2 つのバンドパス（3.44 kHz と 7.1 kHz）に通す。有名なマシンの金属音。方形波は PolyBLEP で帯域を制限して折り返しを抑える。**クローズドハイハットがオープンハイハットを止める**（実機と同じチョーク。同じペインの中だけ）。シンバルは低い帯域が先に消え、高い帯域とノイズの広がりが残る
- **タム**: サイン波を音程の約 1.5 倍から、渡された音程まで下げる。スティックの当たりを短いノイズで
- **音量**: 置き換えたレシピと同じラウドネスに合わせた（実測で ±1 dB。曲のバランスを変えない）
- **構成**: 太鼓ごとに 1 つの楽器（host の plain 出力と部屋）。打鍵はそれぞれの時間軸でサンプル単位に置く。フィルタと発振器はその太鼓のすべての打鍵で共有し（エンベロープを足してから通す。ノイズと回り続ける発振器なら同じ音になる）、打鍵ごとに何も確保しない。1 つの太鼓で同時に 12 打まで（古いものから置き換える）
- **テスト**: tests/unit/drums.test.ts（打つまで無音・有限・鳴り終われば無音で休止、毎回同じ音、キックの下降とタムの音程、ハイハットのチョークは同じペインだけ、止めればフェード）

### 13.11 エレクトリックピアノ: トーン、トーンバー、ピックアップ（`renderer/plugins/epiano/`）

`epiano` は、トーン式のエレクトリックピアノ（Rhodes 型）を、公開されている解析（トーンの片持ち梁のモード、トーンバーとの結合、ピックアップの非線形）どおりに計算する。録音は使わない。以前は 2 オペレーターの FM のレシピだった。

- **トーン**: 片端を固定した細い棒。モードは弦の整数倍でなく片持ち梁の 1 : 6.27 : 17.55 : 34.39。上のモードは数十 ms で消える: アタックの「チン」というベル。ネオプレンのハンマーは、強く打つほど接触が短く（約 1.6 ms → 0.5 ms、高音ほど短い）、上のモードまで届く
- **トーンバー**: 基音に合わせた棒がトーンにねじ止めされていて、基音だけを長く保つ（わずかにずれてかすかにうなる）。中音域で約 6 秒、低音ほど長く高音ほど短い
- **ピックアップ**: トーンの先端のすぐ脇の電磁ピックアップ。電圧は磁束の時間変化で、磁束は先端との距離に比例せず落ちる（φ(x) = 1/(1 + (x − v)²)、電圧は φ'(x)·x'）。トーンをピックアップの軸から少し外して置く（ボイシング）ので、近づく振れが遠ざかる振れより強く効く。**弱く弾けば丸く、強く弾けば 2 倍音以上が育つ（バーク）**: A3 で H2/H1 は弱打 −15 dB、強打 0 dB。フィルタでなくピックアップだけから出る。高音のトーンは短く硬いのでほとんど振れず（振幅を音程の −0.7 乗に）、低音のトーンがいちばん吠える。コイルとケーブルが 5.5 kHz より上を丸める
- **整音**: 技術者が鍵ごとにピックアップの距離を合わせて音量をそろえるのと同じく、鍵ごとの利得で、mf の音階が中央の数 dB 以内（最上音は弱め）、ff も数 dB 以内にそろうようにした（見直しで、低音と最上音が中央より 10 dB 小さかった）
- **ダンパーとペダル**: 離鍵でフェルトのダンパーが止める（ペダルを踏んでいれば止めない。上げたときに止める）。鳴っている鍵をもう一度打つと、同じトーンを振れている位置から打つ
- **音量**: 置き換えたレシピと同じラウドネス（実測で一致）。強打の山は高い（バークのため。リミッターが抑える）
- **テスト**: tests/unit/epiano.test.ts（弱打は丸く強打は吠える、ベルはアタックだけ、基音の持続は低音ほど長い、ダンパーとペダル、全音域・全強さで有限）

### 13.12 チップ: 家庭用ゲーム機の音源チップ（`renderer/plugins/chip/`）

`chip` は、往年の家庭用ゲーム機の音源チップを、公開されている仕様どおりに鳴らす。録音は使わない。以前は Web Audio の方形波をそのまま鳴らしていた。

- **パルス**: CPU のクロックから 11 ビットのタイマーで刻む 8 段のデューティ・シーケンサー。音程はタイマーが作れるいちばん近い値なので、高音ほど数セントずれる（実機もそう）。デューティは 1/4（メロディに使われた細く鼻にかかった方形波）。辺は PolyBLEP で帯域を制限する
- **音量**: 16 段で、ゲームはビデオのフレームごと（1 秒に 60 回）に変えた: エンベロープは滑らかな曲線でなく、1/60 秒ごとの階段（音符の音量から 2 フレームに 1 段ずつ 6 割まで下げて保ち、離すと 1 フレームに 1 段ずつ 0 へ）
- **三角波**: C3 より下の音は、実機の作曲家がベースを置いた三角波チャンネルへ。32 段の階段の三角波で、音量は無く、鳴るか鳴らないか（離せば止まる）
- **ミックス**: チップの非線形な DAC（2 つのパルスを同時に鳴らしても 2 倍にはならない）と、本体の出力段のフィルタ（90 Hz と 440 Hz のハイパス、14 kHz のローパス）。単極の DAC に出力段のハイパスが掛かるので、鳴り始めに小さな「ポツ」が出るのも実機どおり
- **音量**: 置き換えたレシピと同じラウドネス
- **テスト**: tests/unit/chip.test.ts（タイマーの音程、フレームごとの音量の階段、三角波は音量が無く離せば止まる、全音域で有限）

### 13.13 シンセサイザー: アナログの信号経路（`renderer/plugins/synth/`）

`lead`・`bass`・`pad`・`pluck` は、1 つのアナログの信号経路に 4 つのパッチを載せたもの。シンセサイザーの「本物」は往年のアナログのシンセサイザーなので、その作りに従う。以前はノードの組み合わせのレシピ。

- **発振器**: ノコギリ波とパルス波。辺は PolyBLEP で帯域を制限し、折り返さない。パッドのパルスは遅い LFO で幅を動かす（PWM）
- **ラダーフィルタ**: トランジスタのラダーの 4 極ローパス。各極が飽和し（tanh。有理式の近似で、Math.tanh の数分の 1 の手間）、レゾナンスを 4 極の周りに戻し、2 倍のレートで回す。これらの音を決めるのは発振器よりこのフィルタで、レゾナンスが口笛のようにでなく唸るのはこのため
- **エンベロープと LFO**: フィルタとアンプの ADSR（減衰の係数は先に計算しておく）。LFO はサンプルごとに 1 回、全ボイスで共有
- **パッチ**: LEAD はノコギリ 2 本と 1 オクターブ下のパルス、**モノフォニック**で、押さえたまま次の音へ行くと**グライド**（エンベロープは続く）、押さえ続けると遅れてビブラート。BASS はノコギリと 1 オクターブ下のパルス、フィルタのエンベロープで弾く。PAD はノコギリ 2 本と PWM のパルス、ゆっくり開くフィルタとゆっくり動く LFO、**バケツリレー素子（BBD）風のコーラス**（遅い LFO で掃く短い遅延を左右で逆に）。PLUCK はフィルタが一瞬開いて閉じる
- **音量**: 置き換えたレシピと同じラウドネス（実測で ±0.5 dB）
- **負荷**: パッド 3 音・ベース・プラック・リードが重なる帯で Node 20 倍速（1 コア比 5%）。はじめは exp・tanh・sin をボイスごとサンプルごとに呼んで 7 倍速だったので、係数の前計算と近似に替えた
- **テスト**: tests/unit/synth-voices.test.ts（全パッチ・全音域で有限・離せば休止、プラックのフィルタが開いて閉じる、リードのグライドとレガート、パッドのコーラスの左右差）

### 13.14 オルガン: トーンホイールと回転スピーカー（`renderer/plugins/organ/`）

`organ` は、トーンホイールのオルガンを回転スピーカーに通したもの。公開されている構造の説明どおりに計算し、録音は使わない。利用者の依頼（ほかに加えるとよい楽器の提案があれば加える）から、本物らしさを出しやすい楽器として加えた。

- **ドローバー**: 1 鍵が 9 本のサイン波（16'、5⅓'、8'、4'、2⅔'、2'、1⅗'、1⅓'、1' ＝ 音程の 0.5・1.5・1・2・3・4・5・6・8 倍）。レジストレーションは定番の「888000000」に第 3 倍音のパーカッション。発電機の最上段より上の歯車は無いので、そこを超える倍音は 1 オクターブ下へ折り返す（実機と同じ）
- **エンベロープが無い**: 鍵は 9 つの接点を閉じるだけで、その跳ね返りがキークリック。音は鍵を離すまでそのまま鳴る
- **パーカッション**: 減衰する第 3 倍音。ほかの鍵を押さえていないときに打った鍵だけ（シングルトリガー）なので、レガートの旋律は頭の 1 音だけに付く
- **回転スピーカー**: 800 Hz で分け、上をホーン、下をドラムが回す。音は近づいては遠ざかり（ドップラー）、大きくなっては小さくなる。左右は 90 度ずらした 2 本のマイク。プリアンプの真空管が少し歪ませる。**サステインペダルが速度の切り替え**: 踏んでいる間はトレモロ（ホーン約 6.8 回/秒）へ加速し、離すとコラール（約 0.8 回/秒）へ惰性で戻る。軽いホーンは約 1 秒、重いドラムは数秒かけて（オルガン奏者のハーフムーン・スイッチの代わり）
- **テスト**: 押さえている間は一定で離せば止まる、パーカッションはシングルトリガー、ペダルでローターが加速し惰性で戻る（ホーンの方が速く追いつく）

### 13.15 マリンバ: 調律した板と共鳴管（`renderer/plugins/marimba/`）

`marimba` は、ローズウッドの板を毛糸のマレットで打ち、下の共鳴管が鳴るもの。調律した板の物理から計算し、録音は使わない。

- **板**: 板の倍音は整数倍から遠いので、作り手は板の下をアーチに削って、第 1 倍音を 2 オクターブ上、第 2 倍音を約 3 オクターブと 3 度上（1 : 4 : 9.9）に合わせる。マリンバの温かく中空な音
- **共鳴管**: 板の下の管が基音に合わせてあり、基音を大きく少し長くする（倍音には届かない）。基音は低音で長く（約 3 秒）、高音で短い
- **マレット**: 毛糸は柔らかく、弱く打てば数 ms 触れて基音だけ、強く打てば短く触れて倍音も起こす
- **ダンパーが無い**: 離しても何も変わらない（実機どおり）。低音を左、高音を右に置く
- **テスト**: 離しても同じ音、倍音は基音より早く消え、強く打つほど倍音が出る

### 13.16 エレキベース: 指弾きの 4 弦（`renderer/plugins/ebass/`）

`ebass` は、34 インチスケールのラウンドワウンド 4 弦を指で弾き、スプリットコイルのピックアップ、トーン、真空管の DI を通すエレキベース。弦の物理から計算し、録音は使わない。`bass`（シンセベース、§13.13）とは別。

- **指板**: ベーシストが弾く場所、ローポジション: 7 フレットまでで届く最も高い弦（E2 は D 弦 2 フレット）。1 本の弦は 1 音
- **撥弦**: 指はピックより広く柔らかいので弦は丸く離れ、強く弾くほど大きいだけでなく明るくなる。ブリッジから 13 cm で弾く
- **ピックアップ**: ブリッジから約 15 cm（弦の約 1/6）で、聞こえる倍音の形が決まる。トーンとケーブルが高域を落とし、DI の真空管がピークを丸める
- **離鍵**: 押さえている指で弦をミュートする
- **テスト**: 指板の選び方、離せばミュート、強く弾くほど明るい、全音域で有限

各楽器の音量は、置き換えたレシピ（オルガン・マリンバはエレクトリックピアノ、エレキベースはシンセベース）と同じラウドネスの帯に合わせた（オルガンは持続するので 3 dB 下）。KEYSTREAM では数字の段の楽器に加えた（§13.7）。
