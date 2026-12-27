# DISK MAP ペイン 設計

> 2026-12-13 に実装（v0.1.14 でリリース）。設計から変えたところは §14。

「ディスクが足りない。何が容量を食っているのか」に、1 枚で答えるペイン。ドライブかフォルダーを 1 つ
走査し、フォルダーとファイルの大きさを**ツリーマップ**で見せる。前回の走査と比べて**何が増えたか**、
**大きいファイル**、**種類ごとの内訳**、**たいてい消してよい場所**（キャッシュ、Temp、node_modules など）も添える。
GitHub issue #43「DISK MAP」への答え。**ネットワークは使わない。ファイルの中身は読まない。何も消さない。**

見た目のたたき台はモック [diskmap-mock/index.html](diskmap-mock/index.html)（ブラウザで開くだけで動く。
データは作り物の C: ドライブ。ほかのモックと同じく表示用のフォントだけ Google Fonts から読む）。

## 0. 決定の記録

| 日付 | 決定 | 経緯 |
|------|------|------|
| 2026-12-13 | issue #43 を、filesystem や DISK に足すのではなく、独立した DISK MAP ペインとして設計する | 利用者の指示（既存ペイン・実装とは疎結合に） |
| 2026-12-13 | 走査は**押したときだけ**。周期で走査しない、起動時に走査しない | 設計（§3）。C: 全体で 1 分・CPU 1 コア分かかる（§2 の実測） |
| 2026-12-13 | 走査は専用の utilityProcess で、同時に読むフォルダーは 1 つ、優先度を下げて | §2 の実測。4 並列は 25% 速いだけで CPU を 2.3 倍使う |
| 2026-12-13 | 既定の大きさは**ディスク上のサイズ**（割り当て）。APPARENT で切り替え | 実測: OneDrive のオンライン専用ファイルが見かけ 29.6 GB、ディスク上 0.23 GB |
| 2026-12-13 | 木は**フォルダーと大きいファイル**を持つ。10 MB 以上のファイルは全部、ほかはフォルダーごとに大きいものを数件、残りは 1 つの「ほかのファイル」にまとめる（§3.4） | 設計レビュー（フォルダーだけだと、中へ入ると直下の大きいファイルがマップから消える） |
| 2026-12-13 | ノードはページに**根からの名前の並び**で指す。数の id はページに出さない（§3.6） | 設計レビュー（走査し直すと数の id がずれ、保存したペイン状態や SHOW IN EXPLORER が別のフォルダーを指す） |
| 2026-12-13 | 走査は**アプリ全体で同時に 1 つ**。同じ根を見るペインは同じ走査を共有する（§3.1） | 設計レビュー（2 枚のペインで C: と D: を同時に走査すると「CPU 1 コア」が守れない） |
| 2026-12-13 | `previous` は**全体の走査でだけ**置き換える。RESCAN HERE は今の木の部分を差し替え、`previous` との差を計算し直す（§3.5） | 設計レビュー（部分の走査のたびに置き換えると、ほかのフォルダーの GREW SINCE の基準が壊れる） |
| 2026-12-13 | 走査中にペインが見えなくなっても続ける（ページへの通知だけ止める）。ペインを閉じたら止める。プリセットに入れない。ショートカットは割り当てない（アクションパレットに置く） | 利用者のレビュー（§12 の 1〜3 に同意） |
| 2026-12-13 | 走査中のペインで別の根に切り替えると、その根のペインがほかに無ければ 2 秒後に走査を止める（確認は出さない） | 利用者の決定（Opus 5.5 のレビューの指摘に対して）。切り替えは利用者の操作で、ペインを閉じたときと同じ。戻れば STOPPED と RESCAN が見える |

未決は §12。

## 1. 目的と非目的

**目的**

- ドライブがいっぱいのとき、**どのフォルダーが大きいか**が数秒で目に入る（ツリーマップ）
- 中へ入って、**何が**大きいのか（ファイル、種類）までたどれる
- **前回の走査から何が増えたか**が分かる（類似アプリにほとんど無い。§9）
- たいてい消してよい場所（キャッシュ、Temp、ごみ箱、node_modules、Docker の仮想ディスク）がどれだけあるか分かる
- 走査で見えない分（pagefile、hiberfil、システムの領域、権限の無いフォルダー）を「見えない分」として正直に出す
- PC に負荷をかけない（§2、§3）

**非目的**

- **削除・移動・ごみ箱へ送ること**。エクスプローラーで見せる（SHOW IN EXPLORER）までにする。消すのは利用者が
  エクスプローラーで行う。elecdex がファイルを壊しうる操作を持たない
- 管理者権限での MFT 直接読み（WizTree・WinDirStat 2.5 以降の高速化）。elecdex は昇格しない
- 重複ファイルの検出（中身を読むことになる。§12 の v2 候補）
- 常時監視・容量の警告（走査は押したときだけ）
- ネットワーク上のフォルダーの走査。UNC パスは `isNetworkPath` で断る（filesystem と同じ）。割り当てたネットワーク
  ドライブ（`Z:` など）は既存の `listDrives` では除かれないので、DISK MAP の根の一覧で別に除く（§3.6）

## 2. 実測（2026-12-13、この PC、i5-1335U、NVMe、Node 25）

走査のやり方を決めるために、`fs.promises.readdir({ withFileTypes })` と `lstat({ bigint })` で測った
（スクリプトは件数だけを出す）。

| 対象 | 同時に読むフォルダー | 壁時計 | CPU | ファイル / フォルダー | メモリ |
|---|---|---|---|---|---|
| C:\Program Files（温まった後） | 4 | 0.6 s | 1.6 s | 2.9 万 / 4,300 | 54 MB |
| C:\Program Files | 16 | 0.36 s | 1.3 s | 同じ | 61 MB |
| C:\ 全体 | **1** | **72 s** | **77 s**（≒ 1 コア） | 86.4 万 / 29.7 万 | 202 MB |
| C:\ 全体 | 4 | 57 s | 132 s（≒ 2.3 コア） | 同じ | 85 MB |

- **並列を上げても速くならない割に CPU を食う**。libuv のスレッドプール（4 本）が `lstat` を回すので、
  4 並列で 2.3 コア。1 並列で 1 コア、時間は 25% 延びるだけ。→ **既定は 1 並列**（§3.2）。
- 1 並列のメモリ 202 MB はハードリンクの重複除けの `Set` に文字列キーを 10.9 万個持ったため。実装では
  `nlink > 1` のものだけを `Set<bigint>` に、キーは `(dev << 64n) | ino` で持つ（§3.3）。`ino` は 64 ビット
  （NTFS の File ID も）なので、`number`（53 ビット）にすると別のファイルが同じキーになる。
- **ディスク上のサイズは取れる**。Windows でも libuv が `st_blocks` を `AllocationSize` から埋める
  （86 万件すべてで `blocks` あり）。`blocks × 512` がディスク上のサイズ。
- **OneDrive**: 8,661 件、**見かけ 29.6 GB、ディスク上 0.23 GB**。オンライン専用のファイルは割り当てがほぼ 0。
  見かけのサイズで描くと、消しても空かないものがマップの 1 割を占める。→ 既定はディスク上（ON DISK）。
- **ジャンクション**: `Dirent.isSymbolicLink()` が true、`isDirectory()` が false（`AppData\Local\Application Data`
  で確認）。→ たどらない（§3.3）。
- **走査で見えない分**: C: の使用量 240.4 GB に対し、走査の合計 205.5 GB。差の 35 GB は pagefile・hiberfil・
  System Volume Information（シャドウコピー）・MFT など、`lstat` できないか、列挙できないもの。エラー 591 件。
  → マップの外、下の帯に「NOT SEEN BY THE SCAN」として出す（WinDirStat の `<Unknown>` と同じ考え）。
- ハードリンク: `nlink > 1` が 10.9 万件（ほぼ WinSxS）。2 回目以降を数えないと Windows フォルダーが数 GB 膨らむ。

実装で、utilityProcess の中で同じものを測り直し、decisions.md に書く（§11）。

## 3. 走査

### 3.1 いつ走査するか

- **SCAN（RESCAN）を押したときだけ**。ペインを開いただけ、起動しただけでは走査しない。
- 前回の結果は main がファイルに持つ（§3.5）。開けば前回の結果を、いつの走査かを添えて出す
  （`LAST SCAN 12/06 · 7 DAYS AGO`）。
- **RESCAN HERE**: 選んだフォルダーだけを走査し直し、木のその部分を差し替える（WizTree 4.34、ncdu の `r`）。
  掃除の後の確認がすぐ済む。差し替えたら祖先の合計・種類の内訳を付け直し、`previous` との差を計算し直す
  （`previous` は置き換えない。§3.5）。
- 走査中に PAUSE / STOP。STOP はそこまでの結果を捨てる（不完全な木を「前回」として保存しない）。RESCAN HERE の
  STOP は、その部分を走査前のまま残す。
- **同時に走査するのはアプリ全体で 1 つ**（「CPU 1 コア」の約束を、ペインの数によらず守る）。
  - 同じ根を見るペインがいくつあっても、走査は 1 つで、進み具合を全部のペインに配る。
  - 別の根の走査中は、ほかのペインの SCAN・RESCAN HERE を押せない。押せない理由を添える
    （`SCANNING C:\ IN ANOTHER PANE`）。main も `scan` を `busy` で断る（ページの表示だけに頼らない）。
  - 走査中の根のペインでは RESCAN HERE を押せない。

**見えていないとき**: 押して始めた走査は、ペインがタブの裏に回っても、窓を最小化しても続ける（CLAUDE.md の
「答えを書いている途中」と同じく、利用者が始めた有限の仕事。利用者の決定 2026-12-13）。ページへの進み具合の
通知だけを止める。その根を見るペインが全部閉じたら止める。lifecycle 契約の表に「見えていなくても続くもの」として行を足す。

### 3.2 負荷を抑える

| 手だて | 中身 |
|---|---|
| 専用のプロセス | `utilityProcess.fork`（services/diskmap.worker.ts）。main のイベントループも metrics の collector も止めない。STOP とペインを閉じたときは kill するだけで片付く。落ちても main は落ちない |
| 1 並列 | 同時に読むフォルダーは 1 つ、`lstat` は 1 フォルダーの中で順に（§2）。設定で 2〜4 にできるようにはしない（v1） |
| 大きなフォルダーでも止まれる | フォルダーは `fs.opendir`（`Dir` の非同期の反復）で少しずつ読む。`readdir` のように数万件を一度に受け取らない。PAUSE・STOP と進み具合の通知は、フォルダーの区切りではなく **256 件ごとか 250 ms ごと**の早いほうで見る（WinSxS・`_cacache` のような 4〜8 万件のフォルダーでも、押してから 1 秒以内に止まる） |
| 優先度 | fork 直後に `os.setPriority(pid, PRIORITY_LOW)`（Windows は IDLE_PRIORITY_CLASS）。I/O の優先度（`PROCESS_MODE_BACKGROUND_BEGIN`）は Node から呼べないので v1 は CPU だけ。§11 で、走査中にほかのアプリの操作感が落ちないかを測る |
| 1 つのボリューム | `dev` が根と違うものに入らない（ncdu の `-x`）。マウントポイントのフォルダー、別ドライブへのジャンクションを数えない |
| 中身を読まない | `opendir` で名前を列挙し、`lstat` するだけ。ファイルを開かない。OneDrive のプレースホルダーを呼び戻さない（`lstat` は中身を取りに行かない） |
| 進み具合はまとめて | worker からの通知は 250 ms に 1 回まで（数えたファイル数、バイト数、いま読んでいるフォルダー、終わった上位フォルダー）。ページは受けた分だけ描き直す |
| 持つのはフォルダーと大きいファイル | 86 万件のファイルを 1 つずつは持たない。10 MB 以上のファイル、フォルダーごとに大きいものを数件、残りはフォルダーごとに 1 つの「ほかのファイル」にまとめる。種類の内訳はフォルダーごと（§3.4） |

### 3.3 数え方

- **大きさ**: ディスク上 `blocks × 512`（既定）と見かけ `size` を両方合計する。表示を切り替えても走査し直さない。
  `blocks` が `undefined` のファイルシステムでは、ディスク上も `size` を使う（`NaN` を合計に入れない）。`blocks` が 0
  なのは正しい値で、そのまま 0（NTFS の MFT に収まる 700 B ほどの小さいファイル、オンライン専用のファイル）。
  Windows では、4 KB 未満で空でないファイルの割り当てが 2 MB（NTFS の最大のクラスター）を超えたら、
  Windows が返した誤った値とみなして 0 とする（`allocatedBlocks`、decisions.md 2026-12-24）。
- **ハードリンク**: `nlink > 1` のファイルは `(dev, ino)` で 1 度だけ数える。2 度目以降は件数にも入れない。
  `Set<bigint>` に `(dev << 64n) | ino`、`nlink > 1` のものだけ（§2）。
  - **RESCAN HERE はそのフォルダーの中だけで重複を除く**。外とのハードリンクの共有（`WinSxS` と `System32`）は
    見えないので、部分の走査では外と共有するファイルも数える。全体の走査と合計がずれうることを、そのフォルダーの
    カードに `HARD LINKS: COUNTED WITHIN THIS FOLDER` と添える（次の全体の走査で消える）。
- **シンボリックリンク・ジャンクション**: たどらない。件数にも大きさにも入れない（`lstat` の大きさは 0 に近い）。
- **権限の無いフォルダー**: `EACCES`・`EPERM` は数えて先へ進む。そのフォルダーに印（マップで鍵の印、ホバーで
  `ACCESS DENIED`）。下の帯に `591 FOLDERS DENIED`。
- **消えた・変わった**: 走査中に消えたもの（`ENOENT`）は黙って飛ばす。
- **種類**: 拡張子の表（`shared/diskmap/types.ts`）で 9 分類（video、image、audio、archive、code、app、doc、system、
  disk image）と other。ファイル名は種類の判定にだけ使い、ファイルのノード（§3.4）以外は持たない。
- **年齢**: フォルダーの `mtime` は中のファイルの最大（AGE の色に使う）。
- **見えない分**: 走査の終わりに `fs.statfs` を 1 回。使用量 − 走査の合計（ディスク上）。根がドライブのときだけ出す。

### 3.4 木の形と、ページへ渡すもの

worker が全部の木を持ち、ページは**見ている深さだけ**を受け取る。

- worker の木のノードは 3 種類。
  - **フォルダー**: `{ name, disk, app, files, dirs, mtime, denied, types, children }`。`types` は種類ごとの
    ディスク上と見かけの合計で、0 でない種類だけを持つ（たいていのフォルダーは 1〜3 種類）。BY TYPE を
    中へ入った先ごとに出せ、RESCAN HERE で部分を差し替えても祖先へ足し直せる。
  - **ファイル**: `{ name, disk, app, mtime, type }`。次のどれかに当たるものだけ。
    - **10 MB 以上**のもの（数に上限なし。C: で数千件の見込み）。LARGEST FILES は、いまの根の下のファイルのノードを
      大きい順に並べるだけで正しい（全体で 200 件のヒープは持たない。部分の走査で大きいファイルが消えても、
      201 位以下で埋まらない穴ができない）。
    - そのフォルダーの 1% 以上かつ 64 KB 以上のもので、フォルダーごとに大きい順に 8 件まで（小さいフォルダーでも
      マップに中身が出る）。
  - **ほかのファイル**: フォルダーごとに 1 つ、ノードにしなかったファイルの合計・件数・種類の内訳・最新の `mtime`。
    フォルダーの合計 = 子フォルダー + ファイルのノード + ほかのファイル、が常に成り立つ。
- C: で 30 万フォルダーと数千のファイルのノード。1 ノード 100〜150 B として 40 MB 前後（§11 で測る）。
- worker が持つ木は**最後に走査した根の 1 つだけ**。ほかの根の `view` はキャッシュから答える。
- **RESCAN HERE は、根の全体の木が worker に無くても動く**（開き直してキャッシュから見ているとき、worker が別の根の
  木を持っているとき）。
  - worker が走査するのは選んだフォルダーの下だけで、その部分木を返す。根の全体の木を読み込み直さない。
  - 差し替えるのは**その根の木を持っている側**: worker がその根の木を持っていれば worker、無ければ main がキャッシュの
    `current` に。どちらも、部分木を差し替え、祖先の合計・種類の内訳を付け直し、`current` を書き直す（5 万ノードで
    切り直す）。`previous` は触らない（§3.5）。
  - 部分の走査のためだけに起こした worker は、部分木を返したら終わる（根の全体の木を持たないので、残しても
    `view` に答えられない）。
  - 再起動の後に掃除して確かめる、がこれで全体の走査なしに済む。
- ページへ: `view(rootId, at, depth = 4)` の答え。`at` は根からの名前の並び（§3.6）。根から 4 段、`at` の 0.2% 未満は
  親ごとに `+N small` にまとめる。マップに描けるのは多くて千数百の枠なので、それ以上送っても描けない。
- 全体を走査した worker は、その根を見るペインがある間（とキャッシュに書き終わるまで）生きている。ペインが全部閉じたら終わる。
- 次に開いたときは、キャッシュ（§3.5）から同じ形の `view` を main が答える（worker は起こさない）。キャッシュに無い
  小さいところへ入ろうとしたら RESCAN HERE を促す。

### 3.5 前回の結果（キャッシュ）と「増えたもの」

- 走査が終わると、main が `diskmap/<根の id>.json` に書く（`replaceFile` で）。木は**大きい順に 5 万ノードまで**
  （フォルダーとファイル。親が入らない子は入れない。落ちたものは親の「ほかの…」に足す）。決まった大きさ
  （「1 MB 以上」）で切ると、2 GB のプロジェクトフォルダーではほとんど何も残らず、C: では多すぎる。ノードの数で
  切れば根の大きさによらない。ほかに `statfs`、走査した時刻と所要時間。C: で 1〜2 MB を見込む（§11）。
- ファイルは 2 つ: `current`（いまの木）と `previous`（比べる相手）。
  - **全体の走査**が終わったら、`current` を `previous` に回し、新しい木を `current` にする。
  - **RESCAN HERE** は `current` のその部分だけを差し替え、`previous` は触らない。GREW SINCE の基準日は、どの
    フォルダーでも前回の全体の走査の日のまま。
  - 差は保存せず、`current` と `previous` から求める（`shared/diskmap/growth.ts`）。部分を差し替えても計算し直すだけ。
- **GROWTH**: 同じパスのフォルダーの `disk` の差。前回に無かったフォルダーは全部が増えた分。
  一覧は「増えたフォルダーのうち、その下に**しきい値**以上増えたフォルダーを持たないもの」を増えた順に
  （祖先が全部並ぶのを避ける）。しきい値は根の大きさに合わせる: `clamp(根のディスク上 × 1%, 1 MB, 300 MB)`
  （C: なら 300 MB、3 GB のフォルダーなら 30 MB）。減ったものは色にだけ出す（v1）。
- 「増えた」の基準日は前回の走査日（`GREW SINCE 12/06`）。走査が 1 回目なら GROWTH は押せない。
- キャッシュはパスを含む（利用者のフォルダー名）。この PC の main のファイルだけで、外へは出さない。
  CLEAR（ペインのメニュー）で根ごとに消せる。

### 3.6 根の選び方

- ドライブのボタンと **FOLDER…**（main の `dialog.showOpenDialog`、フォルダーのみ）。
- **ドライブの一覧は `listDrives` の答えから、ネットワーク上のものを除く**。`listDrives` は Windows では `A:`〜`Z:` に
  `statfs` するだけで、割り当てたネットワークドライブも返す。Linux も `cifs`・`nfs` を残す（`PSEUDO_FS` は疑似
  ファイルシステムだけ）。`listDrives` は filesystem ペインのものなので変えず、DISK MAP の側（`main/diskmap/roots.ts`）で除く。
  - Windows: `fs.realpath.native` で根を解き、UNC（`\\server\share`）になれば除く（`GetFinalPathNameByHandle` は
    割り当てたドライブを UNC で返す見込み。この PC には割り当てたドライブが無く未確認。実装で確かめ、だめなら
    `GetDriveType` に当たる手を探す。§11）。`subst` のドライブは実体のパスに解けるので、同じ場所を 2 度並べない。
  - Linux: `/proc/self/mounts` の `fstype` が `cifs`・`smb3`・`nfs`・`nfs4`・`fuse.sshfs`・`davfs`・`9p` なら除く。
  - macOS: v1 では除かない（`statfs` からファイルシステムの種類の名前が取れない）。§12。
  - FOLDER… で選んだフォルダーも同じ判定（`realpath.native` して UNC なら断る）。
- **ページはパスを送らない**。根は main が振った id（`diskmap-roots.json`。LOG WATCH の `log-files.json` と同じ形）。
  根の中のノードは**根からの名前の並び**（`at: string[]`）で指す。
  - 数の id にしない。走査し直すと振り直しになり、保存したペイン状態や、届くのが遅れた SHOW IN EXPLORER が別の
    フォルダーを指す。名前の並びなら、同じフォルダーがあれば同じものを、無ければ「無い」と分かる。
  - main はこの並びで**メモリの木をたどるだけ**で、ディスクのパスとしては使わない。各要素は検証する: 空でない、
    255 文字以内、`\0`・`/`・`\` を含まない、`.`・`..` でない。並びは 64 段まで。木に無ければ `not-found`。
  - SHOW IN EXPLORER と COPY PATH も根の id と並びを送り、main が木でたどれたものだけ、根のパスに名前を足して
    パスを作る（作ったパスが根の下にあることも確かめる）。
- 根は検証する（`validatePath` と同じ: 絶対パス、`\0` なし、UNC でない）。

## 4. 「たいてい消してよい場所」（HINTS）

名前と場所の決まった表（`shared/diskmap/hints.ts`）に合うフォルダーを、大きい順に出す。**消すボタンは無い**。
選ぶとマップでそこへ飛ぶ。ラベルは何であるかと、どう片付けるのが正しいかの一言だけ。

| 合うもの | ラベル |
|---|---|
| `node_modules`、`.venv`・`venv`（`pyvenv.cfg` を見ない。名前だけ）、`target`（`Cargo.toml` の隣）、Unity の `Library` | 作り直せる依存・ビルド物 |
| `%LOCALAPPDATA%\npm-cache`、pip・yarn・pnpm・NuGet・Gradle・Maven のキャッシュ、`CACHEDIR.TAG` を持つフォルダー | パッケージのキャッシュ |
| `%TEMP%`、`C:\Windows\Temp` | Temp |
| `$Recycle.Bin` | ごみ箱 |
| `C:\Windows\SoftwareDistribution\Download`、`Windows.old` | Windows Update の残り（ディスク クリーンアップで） |
| `CrashDumps`、`*.dmp` の多いフォルダー | クラッシュダンプ |
| Docker Desktop の `docker_data.vhdx`、WSL の `ext4.vhdx` | 仮想ディスク（中で prune してから縮める。直接消さない） |
| `Downloads` で 180 日以上更新の無いもの | 古いダウンロード |
| ブラウザーのキャッシュ（Chrome・Edge・Firefox の Cache フォルダー） | ブラウザーのキャッシュ |
| macOS・Linux: `~/.cache`、`~/Library/Caches`、Xcode の `~/Library/Developer/Xcode/DerivedData` | キャッシュ・ビルド物 |

- 合うのはフォルダーと、ファイルのノード（`docker_data.vhdx` のように 10 MB 以上なら必ずノードになる。§3.4）。
- 開発者向けの候補（node_modules、パッケージのキャッシュ、Docker）は類似アプリが持たない（§9 の調査）。
  elecdex の利用者には効く。
- 表に無いものを推測で「消してよい」と言わない。`ProgramData\Package Cache` などは「消すと修復・アンインストールが
  できなくなることがある」と添えるか、出さない。

## 5. 画面

### 5.1 広いとき

```
┌ DISK MAP ──────────────────────────── C:\ · 14.0 GB FREE · SCANNED TODAY 14:02 · 72 S ┐
│ [C:][D:][FOLDER…]  C:\ › Users › demo        COLOR [TYPE][AGE][GROWTH] [ON DISK][APPARENT] [RESCAN] │
│ ┌Users──────────────────165 GB┬Windows──────38.8 GB┐ │ THIS FOLDER            FOLDER │
│ │┌demo───────────────────────┐│WinSxS  System32 Inst│ │ C:\                           │
│ ││AppData 61 GB │source│Videos││ 9.4 GB  6.1 GB      │ │ 249 GB                        │
│ ││┌Local───────┐│ml-lab│capt..││─────────────────────│ │ OF VOLUME USED        87.7%   │
│ │││docker_data ││      │      ││Program Files (x86)  │ │ APPARENT              249 GB  │
│ │││.vhdx 38 GB ││game- │      ││ Steam  Galaxy Racer │ │ FILES · FOLDERS  256,104 · 64 │
│ ││└────────────┘│proto │      ││─────────────────────│ │ SINCE 12/06         +23.4 GB  │
│ ││Pictures│Downloads│Music    ││Program Files│ProgDat│ │ [OPEN▸][SHOW IN EXPLORER]     │
│ │└───────────────────────────┘│             │       │ │ LARGEST FILES / BY TYPE /     │
│ └─────────────────────────────┴───────────────────────┘ │ GREW SINCE / USUALLY SAFE ... │
├────────────────────────────────────────────────────────────────────────────────────────┤
│ ▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇░░░░░░░░░░░░░    □□□□□                   │
│ SCANNED 249 GB · NOT SEEN BY THE SCAN 35 GB · FREE 14 GB OF 298 GB · 591 FOLDERS DENIED │
└────────────────────────────────────────────────────────────────────────────────────────┘
```

- **見出し**（paneMeta の subtitle）: 根、空き、走査の時刻と所要時間。前回の結果なら `LAST SCAN 12/06 · 7 DAYS AGO`、
  走査中は `SCANNING 45%`。% の分母は、前回の結果があればその合計、無くて根がドライブならボリュームの使用量。
  根がフォルダーで前回も無ければ分母が無いので % を出さず、件数と大きさだけ（`SCANNING · 41,200 FILES · 3.1 GB`）。
  100 を超えない。
- **ツールバー**: 根（ドライブとFOLDER…）、パンくず（押すとそこへ）、色（TYPE / AGE / GROWTH）、大きさ
  （ON DISK / APPARENT）、SCAN / RESCAN。
- **マップ**: squarified treemap（Bruls ほか）。フォルダーは枠と 1 行の見出し（名前と大きさ）を持ち、入る限り
  中を入れ子で描く（最大 7 段、枠が 4rem × 2.6rem 未満なら中を描かない）。14 px 四方に満たないものは
  `+N small` にまとめる。
  - 色: **TYPE** は種類ごとの色相（テーマの彩度・明度に合わせる。green・black のような単色テーマでは accent の
    濃淡だけ）、**AGE** は新しいほど明るい accent、**GROWTH** は前回から増えたセルだけを warn の色で、増えた割合に
    応じて濃く。開いたフォルダーは枠だけで塗らない（中のセルで言う）。
  - OneDrive などクラウドのフォルダー（ディスク上と見かけの差が大きいフォルダー）は斜線。
  - 選択は HUD の角の印（launcher・filesystem のタイルと同じ言葉）、ホバーは明るい枠とツールチップ
    （名前、大きさ、親に対する %、件数、最後の更新、増えた分）。
  - クリックで選択、ダブルクリック・Enter で中へ、右クリック・Backspace で上へ。中へ入る動きは CRT の
    切り替え（既存の 100 ms の拍）だけで、ズームのアニメーションはしない（§6）。
- **右の列**: 選んだもの（無ければいまの根）のカード: 名前、大きさ、親（根なら使用量）に対する %、もう一方の
  大きさ、ファイル数・フォルダー数、最後の更新、前回からの増減、OPEN / SHOW IN EXPLORER / COPY PATH / RESCAN HERE。
  その下に LARGEST FILES（いまの根の中で）、BY TYPE（積み上げの帯と上位）、GREW SINCE、USUALLY SAFE TO CLEAR。
  一覧の行を押すとマップでそこを選ぶ。列は縦に入り切らなければスクロールする。
- **下の帯**: ボリューム全体。走査した上位フォルダー、見えない分、空き。権限の無かったフォルダーの数。
  走査中はその上に、数えたファイル数とバイト数、いま読んでいるフォルダー（右を残して左を切る）、PAUSE / STOP、
  細い進み具合の線。

### 5.2 狭いとき・小さいとき

- 狭い（26rem 前後）: マップを上に、右の列を下に 2 列で。色と大きさの切り替えはツールバーから落とす（ペイン状態は
  そのまま）。
- 小さい（`minSize` に近い）: マップを描かず、いまの根の上位 5 つを棒の一覧で（ncdu・dust の形）。見出しに根と大きさ、
  右に空き（走査中は %）。下の帯は残す。
  - ツールバーが無いので、**一覧の代わりに出す状態**（まだ走査していない、根が読めない、根が消えた、走査に失敗して
    前回も無い）では、その知らせと押すボタン（SCAN、根の選び直し、RETRY）を一覧の場所に出す。マップの上に重ねる
    知らせをマップと一緒に隠さない（モックで、小さいと未走査のまま SCAN が押せなかった）。
  - 走査中の PAUSE / STOP は下の帯と一緒に残す。
  - 見出しの右に、その状態で押すボタンを 1 つ（SCAN / RESCAN / RETRY）。ツールバーが無くても走査し直せる
    （前回の結果を見ているときの失敗も、小さいままで RETRY できる）。
- ペインの大きさが変わったら描き直すだけ（`ResizeObserver`）。木は聞き直さない。

### 5.3 状態

- **まだ走査していない**: マップの中央に `NOT SCANNED YET`、SCAN ボタン。右の列は出さない。
  - 根がドライブなら、使用量と、だいたいの所要時間（使用量 ÷ 3 GB/s。§2 の実測で 205 GB が 72 s）と `ONE CPU CORE`。
    下の帯は使用量と空きだけ。
  - 根がフォルダーなら、走査するまで大きさが分からないので時間の目安は出さない。下の帯はそのフォルダーのある
    ボリュームの使用量と空き。
- **走査中**: 上位フォルダーが終わるたびにマップに入る（diskonaut・SpaceSniffer のように、走査中も見られる）。
  まだのところは点線の枠と暗い名前。前回の結果があれば、まだのところは前回の大きさで点線に描く。
- **前回の結果**: そのまま全部使える。見出しに日付と何日前か。7 日を超えたら RESCAN を強調する（色だけ）。
- **権限で根が読めない・根が消えた**: 中央に理由（`ACCESS DENIED`、`FOLDER NOT FOUND`）と根の選び直し。
- **worker が落ちた**: 前回の結果があればマップはそのまま、見出しに `SCAN FAILED` と RETRY（「最後の良いデータ」）。
  前回が無ければ中央に `SCAN FAILED` と RETRY。
- **ほかのペインが別の根を走査中**: SCAN を押せず、`SCANNING C:\ IN ANOTHER PANE` を添える（§3.1）。
- **中へ入っていたフォルダーが、走査し直したら無い**（消した後の RESCAN など）: 名前の並びの残っている一番深い
  祖先に戻り、`FOLDER NO LONGER THERE` を見出しに数秒出す。
- どの状態も、広い・狭い・小さいのすべてで知らせと押すボタンが見えること（§5.2）。

### 5.4 文字と色

- 文字の大きさはトークン（`--step-*`）から。キャンバスの文字は根の文字サイズに比例させ、文字サイズの設定に従う。
- 色は tokens.css の accent と状態の色相から作る。種類の色相は 9 つ、彩度は抑える。危険色は使わない
  （大きいことは危険ではない）。GROWTH は warn。

## 6. 描画と負荷（ページ側）

- 2D キャンバス 1 枚（WebGL を使わない。GPU の予算に触れない）。
- 描き直すのは、`view` が届いたとき、大きさが変わったとき、色・大きさ・テーマが変わったとき、ホバーと選択が
  変わったときだけ。フレームループに乗せない（動き続けるものが無い）。
- 走査中の進み具合の線は CSS の幅（250 ms ごとの通知で変えるだけ）。流れるアニメーションはしない。
- squarify はページの純粋な関数（`shared/diskmap/treemap.ts`）。千数百の枠で 1 ms 未満を見込む（§11 で測る）。
- ツールチップのヒットテストは枠の配列を後ろから見るだけ。

## 7. 疎結合の境界

既存の実装に触れるのは、組み込みのペインが必ず通る「登録口」だけにする。走査・キャッシュ・表示の中身は
すべて新しいフォルダーに閉じる。

| 新しく作るもの | 中身 |
|---|---|
| `src/shared/diskmap/` | 型（`DiskNode`、`DiskView`、`ScanProgress`、`ScanResult`）、zod スキーマ、`treemap.ts`（squarify）、`types.ts`（拡張子の分類）、`hints.ts`、`growth.ts`（差分）、`format.ts`。どれも純粋 |
| `src/services/diskmap.worker.ts` と `src/services/diskmap/` | 走査（`scan.ts`）、木（`tree.ts`）、`view` の答え、進み具合。Electron に依らない Node のコードで、単体テストで直接回せる |
| `src/main/diskmap/` | worker の起動・停止・優先度、根の id（`roots.ts`、`diskmap-roots.json`）、キャッシュ（`cache.ts`）、`PageSubscribers` で進み具合を配る、`watching()` |
| `src/main/ipc/diskmap.ts` | `registerTable` の 1 表（§8） |
| `src/renderer/widgets/diskmap/` | `DiskMapWidget.svelte`、`TreemapCanvas.svelte`、`SideCards.svelte`、`VolumeStrip.svelte`、`store.svelte.ts`（`refCounted`） |

| 既存に足すもの（登録口だけ） | 中身 |
|---|---|
| `src/shared/api.ts`、`src/preload/index.ts` | `window.elecdex.diskmap` の名前空間（§8） |
| `src/shared/channels.ts`（チャンネル名の表） | `diskmap.*` |
| `src/main/index.ts`（IPC の登録） | `registerDiskMapIpc` の 1 行 |
| `src/renderer/widgets/builtins.ts` | `registerBuiltin` の 1 件（§10） |
| `electron.vite.config.ts` | `main.build.rolldownOptions.input` に `'diskmap.worker'`（metrics・console-list の worker と同じく、main の出力の横に別のエントリとして出す） |
| `tests/e2e/support.ts` の `STUB_ENV` | `ELECDEX_DISKMAP_STUB`（§11） |
| `tests/e2e/contracts/panes.ts` | lifecycle の 1 行 |

- **既存の fs（`main/fs/`）と filesystem ペインは変えない**。`validatePath` と `isNetworkPath`、`listDrives` を import
  して使うだけ（関数を使うだけで、向こうの状態に触れない）。
- **DISK ペイン・metrics の collector とは何も共有しない**。`disk.volumes` を購読しない（使用量は走査の終わりと
  ペインを開いたときの `statfs` 1 回ずつで足りる）。collector にソースを足さない。走査は collector の周期とも
  スケジューラーとも無関係。
- filesystem ペインから「ここを DISK MAP で」の連携は v1 では作らない（§12）。作るときもアクションパレットの
  1 項目として、ペインどうしが直接呼び合わない形にする。
- プラグインには出さない（v1）。パスの一覧はプラグインに渡すには重い情報。

## 8. IPC

すべて main が検証する（zod）。パスを取るメソッドは無い。

| メソッド | 引数 | 答え |
|---|---|---|
| `diskmap.roots()` | なし | ドライブと、選んだフォルダーの一覧 `{ id, label, kind: 'drive' \| 'folder', total?, free? }` |
| `diskmap.pickFolder()` | なし | 選んだフォルダーの根 `{ id, label }` か null（`dialog.showOpenDialog`） |
| `diskmap.scan(rootId, at?)` | 根、RESCAN HERE ならそのフォルダーの名前の並び | `ok`、`busy`（ほかの根を走査中。その根の id を添える）、`not-found`。進み具合は購読で届く |
| `diskmap.pause(rootId)` / `resume` / `stop` | 根 | なし |
| `diskmap.view(rootId, at, depth)` | 根、名前の並び（§3.6）、深さ（1〜6） | `DiskView`（§3.4）か `not-found`。worker が無ければキャッシュから |
| `diskmap.subscribe(rootId)` | 根 | 進み具合 `ScanProgress` の配信（`PageSubscribers`、`whenPageGoes` で外れる） |
| `diskmap.reveal(rootId, at)` | 根、名前の並び | `shell.showItemInFolder`（main が木でたどれたものだけパスにする。§3.6） |
| `diskmap.copyPath(rootId, at)` | 根、名前の並び | main がクリップボードに書く（ページにパスの文字列を渡さなくて済む） |
| `diskmap.forget(rootId)` | 根 | キャッシュと根を消す |

- `view` の答えにはノードの名前が入る（表示に要る）。フルパスはツールチップでパンくずから組み立てる。
- `watching()` は走査中の根の id と、購読しているページ数を `string[]` で。

## 9. 類似アプリの調査（2026-12）と取り入れたもの

| アプリ | 見せ方 | 走査 | 取り入れたもの / 取り入れないもの |
|---|---|---|---|
| WizTree 4.34 | ツリーマップ、種類別、ズームのアニメーション | 管理者で MFT を直接読む | 種類別の内訳、割り当てサイズ、ハードリンク 1 回、**RESCAN HERE**。MFT 直読みは昇格が要るので取らない |
| WinDirStat 2.x | クッションツリーマップ＋サンバースト＋フレームグラフ、論理／物理の切り替え | フォルダーごとに並列、昇格で MFT、CPU と I/O の優先度を設定できる（2.8） | **ON DISK / APPARENT**、`<Unknown>` に当たる「見えない分」、PAUSE / STOP、低い優先度。スナップショットは JSON 保存だけで差分は無い |
| TreeSize | フォルダーの木と % の棒、ツリーマップ | 有償版で保存・定期走査・比較 | 「時間での比較」を有償版だけが持つ → **GROWTH を標準で** |
| SpaceSniffer | ツリーマップ、クリックで中を見る、ダブルクリックでズーム | — | ダブルクリックで中へ |
| DaisyDisk / Filelight / Baobab | リング（サンバースト） | — | リングは中心ほど面積が小さく、横長のペインに合わない。v1 はツリーマップだけ（§12） |
| GrandPerspective | ツリーマップ、種類・更新日で色分け | — | **AGE の色**。走査し直して前後を比べる使い方 |
| ncdu / gdu / dust / dua | 棒の一覧 | ncdu は 1 スレッド既定、gdu・dua は並列、`-x` で 1 ボリューム | 小さいペインの**棒の一覧**、1 ボリューム、`CACHEDIR.TAG`、エラーの印 |
| diskonaut | ターミナルのツリーマップ | 走査中も見られる | **走査中に上位フォルダーから埋まっていく**マップ |
| Windows の設定 > ストレージ | 分類の棒、クリーンアップの推奨 | — | **HINTS**（Temp、ごみ箱、古いダウンロード）。ただし消すのは OS とエクスプローラーに任せる |

**傾向と、それへの答え**

- 速さの競争（MFT 直読み、並列）→ elecdex は**速さより静かさ**を取る。押したときだけ、1 並列、低い優先度、
  1 分かかっても進み具合と途中の結果が見えればよい。前回の結果があるので毎回走査しない。
- 走査の比較は**ほとんどのアプリに無い**（TreeSize の有償版だけ）→ GROWTH を中心の機能にする。
- クラウドのプレースホルダーへの配慮は弱い → 既定をディスク上のサイズにし、見かけとの差が大きいフォルダーを斜線で示す。
- 掃除の機能（削除、重複）は多くのアプリにある → 消すことは elecdex の外（エクスプローラー、OS のクリーンアップ）に
  任せ、**何が消せそうか**を開発者の目で示すところまで（HINTS）。

調査の出典: diskanalyzer.com（WizTree）、windirstat の CHANGELOG、jam-software.com（TreeSize）、uderzo.it（SpaceSniffer）、
daisydiskapp.com、grandperspectiv.sourceforge.net、apps.kde.org/filelight、dev.yorhel.nl/ncdu、github.com/dundee/gdu、
github.com/Byron/dua-cli、github.com/bootandy/dust、github.com/imsnif/diskonaut、support.microsoft.com（Storage Sense、
クリーンアップの推奨）、learn.microsoft.com（ファイル属性、SetPriorityClass）。

## 10. ウィジェット登録

```ts
registerBuiltin({
  id: 'diskmap',
  title: 'disk map',
  description: 'What takes the space on a drive or folder: a treemap, what grew since the last scan.',
  component: DiskMapWidget,
  metrics: sources(),          // no metric source: the scan is its own process, on a press
  minSize: { w: 200, h: 120 },
  zoom: 'full',
  popup: true,
})
```

ペイン状態: `{ rootId?: string, at?: string[], color: 'type' | 'age' | 'growth', size: 'disk' | 'apparent' }`
（zod、既定 `type`・`disk`。`at` の各要素は §3.6 と同じ検証）。`at` は根からの名前の並びなので、走査し直しても
再起動しても同じフォルダーを指す。木に無ければ残っている一番深い祖先に戻す（§5.3）。

## 11. テストと、実装前に測るもの

**スタブ**: `ELECDEX_DISKMAP_STUB`（`STUB_ENV` の既定は `1`）。`1` は作り物の木（モックと同じ形）を worker の代わりに
main が返し、**この PC のディスクを決して走査しない**。`slow` は走査の進み具合を時間をかけて流す、`denied` は根が
読めない、`crash` は worker が落ちる。走査そのものの単体テストは一時フォルダーに作った木を走査する。

- **単体**:
  - `scan`: 一時フォルダーに作った木で、ディスク上と見かけの合計、ハードリンク（`fs.link`）を 1 度だけ、
    シンボリックリンク・ジャンクションをたどらない、別ボリュームに入らない（スタブの `dev`）、権限エラーの印と続行、
    走査中に消えたファイル、STOP で結果を残さない、進み具合が 250 ms に 1 回まで。
    - 1 つのフォルダーに数千件を置き、その途中で STOP・PAUSE が効く（256 件以内に止まる）。
    - `blocks` が `undefined` の `lstat`（スタブ）で `size` を使い、合計が `NaN` にならない。`blocks` が 0 はそのまま 0。
    - ハードリンクのキー: 下位 53 ビットが同じで上位が違う 2 つの `ino`（スタブ）を別のファイルとして数える。
    - ファイルのノード: 10 MB 以上は全部ノードになる、フォルダーごとの 8 件の上限、「ほかのファイル」との合計が
      フォルダーの合計に一致する。
    - RESCAN HERE: 部分を差し替えると祖先の合計・種類の内訳・LARGEST FILES が正しく変わる（消した大きいファイルが
      一覧から消え、次のものが繰り上がる）。重複除けがその部分の中だけになる。STOP で部分が元のまま残る。
    - RESCAN HERE をキャッシュだけの状態（worker が無い、または別の根の木を持っている）から: worker は部分木だけを
      走査して返し、main がキャッシュの `current` に差し替えて祖先を付け直し、書き直す。`previous` は変わらない。
      部分のためだけに起こした worker が返した後に終わる。worker が同じ根の木を持っているときは worker の木で
      差し替わり、main のキャッシュと食い違わない。
  - `treemap`: 面積が値に比例する、縦横比、`+N small` のまとめ、0 の項目。
  - `growth`: 新しいフォルダー、消えたフォルダー、祖先を並べない一覧。しきい値が根の大きさに合う（C: で 300 MB、
    3 GB のフォルダーで 30 MB、小さい根で 1 MB）。RESCAN HERE の後も基準が前回の全体の走査のまま。
  - キャッシュ: 5 万ノードで切る、親の無い子を入れない、落としたものが親の「ほかの…」に足されて合計が変わらない。
    全体の走査で `current` が `previous` に回り、RESCAN HERE では `previous` が変わらない。
  - `hints`: 表の各行が合う／合わない（`node_modules` の名前のファイル、深い `Temp`）。
  - `view`: 深さと、`at` の 0.2% 未満を `+N small` にまとめること、キャッシュから同じ形で答える。
  - IPC: パスを取るメソッドが無い、不正な id を断る、UNC の根を断る。名前の並びの検証（`..`、`.`、区切り文字、`\0`、
    空、長すぎ、深すぎ）を断る。木に無い並びは `not-found`。reveal・copyPath が根の外のパスを作らない。
    別の根を走査中の `scan` を `busy` で断り、同じ根のペイン 2 つが 1 つの走査を共有する。
  - 根の一覧: Windows で `realpath.native` が UNC を返すドライブ（スタブ）を除く、`subst` を 2 度並べない。Linux で
    `cifs`・`nfs`・`fuse.sshfs` の `fstype` を除く。
- **コンポーネント**: マップの描き直しの条件（ホバーで木を聞き直さない）、狭い・小さいときの形。§5.3 の各状態を
  広い・狭い・小さいの 3 つの大きさで描き、どれでも知らせと押すボタンが見えること（表で回す）。
- **e2e**: tests/e2e/panes/diskmap.spec.ts: 開く、まだ走査していない、SCAN、走査中にタブの裏へ回して戻る、
  中へ入る・上へ、GROWTH、RESCAN HERE、根が読めない、worker が落ちる。lifecycle 契約の表に 1 行（見えている間は
  進み具合の購読、見えていなくても走査は続く、閉じたら worker が終わる）。
- **測るもの**（decisions.md に書く）:
  - utilityProcess・`PRIORITY_LOW` での C: 全体の時間、CPU、メモリ（木を持ったまま）。
  - 走査中のほかの操作（シェルの入力、ブラウザーのスクロール）が重くならないか。重ければ I/O の優先度の手を考える。
  - キャッシュの大きさ（C: で 5 万ノード）と書く時間。木のメモリ（フォルダーごとの種類の内訳とファイルのノードを含む）。
  - 割り当てたネットワークドライブで `realpath.native` が UNC を返すか（ドライブを割り当てた PC で）。
  - squarify と描画の時間（千数百の枠、1920×1080 の 7 割）。
  - `@perf` の idle 予算: 走査していない DISK MAP は何も動かないので足さない見込み。測って決める。

## 12. 未決（利用者に確認したいこと）

1〜3（走査中に見えなくなったら続ける、プリセットに入れない、ショートカットを割り当てない）は決まった（§0）。

1. v2 の候補: サンバースト表示、filesystem ペインからの「ここを DISK MAP で」、走査の履歴を複数残して増え方の推移、
   重複ファイル（大きさが同じものだけ中を読む）、macOS のネットワークボリュームを根の一覧から除く手。
2. macOS・Linux: `blocks` と `dev` の扱いは単体テスト（CI の 3 つの OS）で v1 から確かめる。APFS のクローンは
   ディスク上のサイズを 2 度数えうる（ハードリンクではないので `nlink` で分からない）と注記する。
3. HINTS の表は §4 で始める（macOS・Linux のキャッシュも足した）。

## 13. 書き足す文書（実装と同じコミット、3 言語）

- docs/guide/panes-system.md（.ja、.zh-CN）: DISK MAP の H2、早見表、本文、`pane-diskmap.jpg`。
- README（3 言語）の panes 表に 1 行。
- docs/guide/data-sources.md: ネットワークを使わないこと、キャッシュに何を書くか。
- architecture.md に §5.30、decisions.md に §0 の決定と §11 の実測。
- .claude/rules/diskmap.md と CLAUDE.md の表の行。

## 14. 実装で設計から変えたところ（2026-12-13）

- **木の純粋な操作は `src/shared/diskmap/tree.ts`**（§7 では services の中）。main も RESCAN HERE の部分をキャッシュに
  差し込み（`spliceAt`）、5 万ノードに切る（`trimTree`）ので、worker と main で同じものを使う。worker との約束
  （メッセージの型）も `src/shared/diskmap/protocol.ts` に置いた。
- **`hold` と `release` を足した**（§8 は `subscribe` だけ）。「ペインが開いている」（走査を続ける）と「見えている」
  （板を送る）を分けるため。preload がページごとに数え、main は最初と最後だけ聞く。
- **`watching()` は `seen <id>` と `scan <id>`**（ページ数ではなく、どの根を何のために）。
- **`view` は `DiskView`、`'not-found'`、`null`（まだ走査していない）を返す**。GROWTH の値（`grew`）と GREW SINCE
  は main が `previous` から付ける。worker は前回の木を持たない。
- **LARGEST FILES と USUALLY SAFE TO CLEAR は、ディスク上と見かけのそれぞれの上位の和集合**で送る。ページが ON DISK
  と APPARENT を切り替えても聞き直さずに並べ替えられる。
- **スタブの木（`src/services/diskmap/stub.ts`）は main も読む**（スタブのドライブの一覧と空きを答えるため）。
- **view の深さは 6、マップの入れ子は 7**。6 段より下を持つフォルダー（`more`）は、マップで中を描けないとき
  「DOUBLE-CLICK TO OPEN」と添える（スクリーンショットで、中が空に見えたため）。
- **小さいときの見出し**は空き（走査中は %、未走査などは知らせの題）だけ。根と大きさはペインの中の行にある
  （スクリーンショットで、長い見出しがペインの題に重なったため）。
- **単色のテーマ**（green・black に当たるもの）はテーマの id ではなく、端末の色を accent に寄せる強さ
  （`terminal.ansiPull` が 0.8 以上）で見分ける。テーマはデータで、id を名指ししないため。
- **RESCAN HERE は main の木にあるフォルダーだけ**（`DiskMapService.start`）。根での RESCAN HERE は全体の走査。
  worker は下りる途中のフォルダーを 1 つずつ `lstat` し、リンクやジャンクション、別のボリュームを通る道なら走査しない。
  走査中の「いま読んでいる場所」も根からの名前で送る（パスを送らない）。
- **一覧の読み取りが途中で切れたフォルダー**（ドライブを抜いた、I/O エラー）は、読めた分を数えて読めなかった印を付け、
  走査は続ける。それでも投げられたものは、その走査だけを SCAN FAILED にし、worker は前の木を持ったまま。
- **全体の走査中のビュー**は、まだ届いていないフォルダーを前の全体の木から答える（not-found にしない）。
- **worker を終えるのは**、走査がなく、持っている木の根のペインがもう無いとき（止めた・拒否された走査の後も）。
- **キャッシュ**は全体の走査で current のファイルを previous に名前を付け替え、書くのは新しい木 1 つ。
- **STOP・PAUSE は 1 エントリーごとに確かめる**（§3.2 の「256 件か 250 ms ごと」より細かい。確かめるのは
  フラグ 1 つで、止まるまでが短くなる。走査の速さへの影響はまだ測っていない）。
- **ボリュームの空きは走査の始めと終わりに読む**。始めは 100% の基準（一度も走査していないドライブ）、終わりは
  FREE と NOT SEEN BY THE SCAN のため。
- **地図の名前と大きさは `--step--1`（0.75 rem）**。読む文字なので、ラベルの `--step--2` より小さくしない。
- **フォルダーの根には FORGET** を出す（§8 の `forget`）。根の一覧とキャッシュから消す。ドライブには出さない。
- まだ測っていないもの: アプリの中で C: 全体を走査したときの時間・CPU・メモリー、走査中のほかの操作の重さ、
  割り当てたネットワークドライブでの `realpath.native`。測ったものは decisions.md の DISK MAP の行。
