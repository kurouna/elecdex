[English](panes-games.md) | 日本語 | [简体中文](panes-games.zh-CN.md)

# ゲームのペイン: STEAM — elecdex

elecdex は SF 映画風のターミナルエミュレーター兼システムモニターで、eDEX-UI を Electron・Svelte・TypeScript で書き直したものです。このページはゲームのためのペイン **STEAM**（*unreleased*）を説明します。このコンピューターに入っている Steam のゲームをタイルで並べ、クリックで起動します。読むのはこのコンピューター上の Steam 自身のファイルだけで、そこへは何も書き込まず、ネットワークにも一切接続しません。ペインが何を、いつ読み、何を表示し、ゲームをどう起動するか、その設定を記します。elecdex は Windows・macOS・Linux で動きます。開発と日常の使用は Windows で、macOS と Linux は自動テストでのビルドと実行しかしておらず、十分に検証されていません。STEAM ペインの Linux の経路（Flatpak・snap・Debian の `steam`）は本物の Steam では試していません。

このページの内容:

- [STEAM](#steam)
- [探す場所](#探す場所)
- [一覧に出すもの](#一覧に出すもの)
- [ゲームの起動](#ゲームの起動)
- [診断](#診断)
- [設定](#設定)
- [設計文書](#設計文書)

## STEAM

| | |
| --- | --- |
| 場所 | ピッカー: *steam*。**Ctrl+Shift+J** で絞り込み欄へ（レイアウトに無ければポップアップで開く）。どのプリセットにも入っていない |
| 読むもの | このコンピューターだけ: Steam の `libraryfolders.vdf`、各ライブラリの `appmanifest_<appid>.acf`、Steam の `appcache/librarycache` にあるゲームの画像（Linux では Steam がデスクトップの `hicolor` のアイコンに置く `steam_icon_<appid>.png` も） |
| 更新 | ペインが見えている間だけ: 見えるようになったとき、その後はライブラリの `steamapps` フォルダーのマニフェストか `libraryfolders.vdf` が変わったとき（2 秒まとめる）。裏のタブや最小化中は何もしない |
| OS | Windows、macOS、Linux（ネイティブ・Flatpak・snap の Steam） |
| プライバシー | ネットワークへの要求なし。Steam のファイルには書き込まず、ディスクにも何も残さない: 一覧と画像はペインが見えている間メモリーに持つだけ |

<p align="center">
  <img src="../screenshots/pane-steam.jpg" alt="STEAM ペイン単体: RECENT と A–Z が並ぶ絞り込み欄の下に架空のゲームの格子。アイコンはテーマのアクセント色で描かれ、1 本に UPDATE の札。下に 1 library · 0 hidden と情報の印">
  <br><sub>STEAM · 架空のゲームとアイコン</sub>
</p>

- ゲームをタイルで、最後に遊んだ順（**RECENT**）か名前順（**A–Z**）に並べます。並び順はペインごとに残ります。遊んだことのないゲームは遊んだものの後に名前順で並びます。
- 打つと絞り込み、Enter で先頭を起動。Escape は絞り込みを消し、ショートカットで開いたポップアップを閉じます。
- 更新を待っているゲームには **UPDATE** の札。タイルにポインターを止めるか、キーボードで移ると、サイズ・最後に遊んだ日時・ライブラリ（ホームは `~`）・どの Steam にあるか（Flatpak・snap）・appid のカードが開きます。
- 画像はランチャーのアイコンと同じくテーマのアクセント色になり、ホバーで元の色を見せます（Business のテーマでは常に元の色）。画像はタイルが見えたとき（またはペインの半分先まで来たとき）にだけ求めます。画像の無いゲームは頭文字を出し、Steam が次に何かを変えたときにもう一度探します。
- ペインを開いている間にインストールしたゲームは、Steam が終えた時点で現れます。初回のダウンロード中のものはそれまで *hidden* に数えます。
- 下の行に、読んだライブラリの数と除いた件数を出します。その ⓘ で[診断](#診断)が開きます。

## 探す場所

| OS | 順に試す場所 |
| --- | --- |
| Windows | 設定 `steam.root`（あれば）。レジストリの `HKCU\Software\Valve\Steam\SteamPath`、次に `HKLM\SOFTWARE\WOW6432Node\Valve\Steam\InstallPath`（`reg.exe` で読む）。`%ProgramFiles(x86)%\Steam` |
| macOS | 設定 `steam.root`（あれば）。`~/Library/Application Support/Steam` |
| Linux | 設定 `steam.root`（あれば）。`~/.steam/steam`、`~/.steam/root`、`~/.steam/debian-installation`、`$XDG_DATA_HOME/Steam` と `~/.local/share/Steam`（同じなら 1 つ）。Flatpak の `~/.var/app/com.valvesoftware.Steam/.local/share/Steam` と `…/data/Steam`。snap の `~/snap/steam/common/.local/share/Steam` |

- すべての場所を試し、2 通りの道で着いた同じフォルダー（`~/.steam/steam` はデータフォルダーへのリンク）は 1 回だけ読みます。`steamapps/libraryfolders.vdf` か `config/libraryfolders.vdf` があるフォルダーを Steam とみなします。
- ライブラリは `libraryfolders.vdf` が名前を挙げるもので、今の形式と古い形式の両方を読みます。無いライブラリ（外したドライブ）は飛ばし、診断にそう書きます。
- 2 つの Steam（ネイティブと Flatpak など）にある同じゲームは 1 枚のタイルにします。最後に遊んだほう、同じなら先に見つかったほうです。
- macOS では別のドライブのライブラリで、OS が elecdex に読ませてよいか尋ねることがあります。断ると飛ばし、診断に許可の場所（プライバシーとセキュリティ → ファイルとフォルダ）を出します。

## 一覧に出すもの

| 除くもの | 理由 |
| --- | --- |
| 初回のダウンロード中のもの | マニフェストに「インストール済み」のフラグもデポもまだ無い。更新中のゲームは UPDATE の札を付けて残す |
| ツール | Proton、Steam Linux Runtime、Steamworks Common Redistributables など Steam が入れるツール。appid・名前・フォルダーの `toolmanifest.vdf` で見分ける |
| サウンドトラック | Steam はサウンドトラックを `common/` ではなく `steamapps/music/` に入れ、アプリとして一覧に載せます。起動するものが無いので出しません。`common/` にもフォルダーがあるものは出します。`toolmanifest.vdf` を持たないツールの SteamVR は出します |
| 壊れたマニフェスト | 読めない、名前が無い、ファイル名と違う appid を持つ |
| とても大きいマニフェスト | 1 MB を超えるものは読まない |
| 重複 | 2 つめの Steam にある同じゲーム |

読むのはライブラリ 64 個、マニフェスト 5,000 件までです。マニフェストは時刻か大きさが変わったときだけ読み直します。

## ゲームの起動

| OS | 方法 |
| --- | --- |
| Windows、macOS | `steam://rungameid/<appid>` を OS に渡し、OS が Steam に渡す。`steam://` を受けるアプリが登録されているときだけで、無ければペインがそう言う |
| Linux、ネイティブの Steam | `steam steam://rungameid/<appid>`。`PATH`（絶対パスの項目だけ）で探し、無ければ `/usr/games/steam` か `/usr/bin/steam` |
| Linux、Flatpak | `flatpak run com.valvesoftware.Steam steam://rungameid/<appid>` |
| Linux、snap | `snap run steam steam://rungameid/<appid>` |

- ページはゲームを appid だけで指します。main プロセスが自分の一覧で引き、アドレスを自分で組み立てるので、ページからパス・コマンド・ほかの `steam://` のアドレスを送ることはできません。
- 起動するとタイルが 0.6 秒点滅します。Steam が受け取ると状態行に `sent to Steam: <ゲーム>` と出ます（Steam 自体やゲームはまだ立ち上がる途中のことがあります）。起動の途中でも別のゲームは押せ、同じゲームを二度押しても起動は 1 回です。状態行に出す成功は最後に押したゲームのものだけで、失敗はどれも出します。1.5 秒以内に失敗したとき（コマンドが無い、エラーで終了）は状態行に赤で 4 秒出し、次に押したゲームの知らせでは上書きしません。ポップアップは最後に押したゲームの点滅が終わると閉じます。ただし、その押下の後に失敗が分かったときは閉じません。閉じるとき状態行に残っている失敗は、トーストにして知らせます。ペインが閉じた後、またはタブの裏や最小化の間に分かった失敗もトーストで知らせます。
- その先は Steam が決めます。先に更新を求めたり、Steam 自身を起動したりします。

## 診断

Steam が見つからないときはペインの代わりに出て、**LOOK AGAIN** で今すぐ探し直せます（見つからない間はどのフォルダーも監視しないので、その間に入れた Steam はこれで見つかります）。ペインのショートカットはキーボードをこのボタンに移します。見つかったときは下の行の ⓘ で一覧の上に開きます（もう一度 ⓘ か Escape で閉じる）。**COPY** で文章をクリップボードに入れ、issue に貼れます:

- elecdex の版、OS、elecdex の入れ方（Linux では .deb、AppImage）
- ゲームの起動に使うプログラムとその見つけ方、`steam://` に登録されたアプリ（Linux では `xdg-mime` を待つことがあるので、一覧の上に開いたときと COPY のときだけ聞きます）
- 試した場所ごとの結果（`ok`、`absent`、`no libraryfolders.vdf`、`unreadable`、`duplicate of …`）、ライブラリごとのゲームの数か読めなかった理由、監視しているフォルダー
- `libraryfolders.vdf` の形式（読めなかったものはその理由: 大きすぎる、壊れている、読めない）、読んだマニフェストと除いた件数とその理由、`librarycache` の画像の配置

ホームフォルダーは `~`、ユーザー名は `<user>` に置き換えます。ゲームの名前やアカウントの id は入れません。それ以外のパス（`/mnt/games/…`）はそのまま出て、ペインにもそう書いてあります。

## 設定

| キー | 既定 | |
| --- | --- | --- |
| `steam.root` | `""` | 最初に試す Steam のフォルダー。*設定 → steam* の **CHOOSE…** で OS 自身のフォルダー選択ダイアログから選び、Steam があるフォルダーのときだけ入ります。**CLEAR** で空に戻します。ページからはほかの方法で変えられません。`settings.json` は手で書き換えられます |
| `steam.look` | `"icon"` | タイルの画像: `icon`（ランチャーと同じ小さな正方形のアイコン）、`cover`（縦長のライブラリのカバー）、`logo`（ゲームのロゴ、無ければアイコン。ロゴは題名そのものなので、その下には名前を出しません）。言語ごとに置かれた画像（`logo_japanese.png`）はゲームの言語のものを先に使い、カバーは 2 つの名前（`library_600x900`、`library_capsule`）の両方で探します。すべての STEAM ペインに共通 |

## 設計文書

- [docs/steam.md](../steam.md): 設計の全体と、それぞれの判断の理由、レビューの記録。
- [docs/steam-mock](../steam-mock/index.html): ペインの元になったモック。
