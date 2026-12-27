# ime-dictionary

日本語入力の**ユーザー辞書（単語登録）を相互に変換**するツールです。Microsoft IME、Google 日本語入力、ATOK、macOS・iPhone、Gboard（Android）、Excelの一覧に対応しています。

インストールせずに使うなら、ブラウザー版があります。ファイルを選ぶだけで変換でき、内容はどこにも送信されません。
**<https://slashtype.co/ja/user-jisho-henkan>**

*Converts user dictionaries of Japanese input methods (Microsoft IME, Google Japanese Input, ATOK, macOS, Gboard, Excel) into each other. English summary at the end.*

## 使い方

Node.js 18以降で動きます。

```sh
npx github:founden-bot/ime-dictionary google microsoft-ime.txt
npx github:founden-bot/ime-dictionary msime words.xlsx atok.txt -o merged.txt
```

1つ目は移行先です。元の形式は自動で判別します。ファイルをいくつも渡すと1つにまとめ、読みと単語が同じものは1つにします。移行先に入らない語は、理由と一緒に表示します。

| 移行先 | 保存するファイル |
|---|---|
| `msime` | Microsoft IMEの「テキスト ファイルからの登録」用 |
| `google` | Google 日本語入力（Mozc）の「インポート」用 |
| `atok` | ATOKの「ファイルから登録・削除」用 |
| `mac` | macOSの「ユーザ辞書」用の `ユーザ辞書.plist`（iPhone・iPadにも同期） |
| `macextra` | macOSの「追加辞書」用（品詞つき） |
| `gboard` | Gboardの「インポート」用のZIP |
| `excel` | `.xlsx` |

コードからも使えます。

```js
import { readDictionary, writeDictionary, misfit } from "ime-dictionary";

const read = readDictionary(bytes); // Uint8Array
if (!("error" in read)) {
  console.log(read.from, read.words); // "msime", [{ reading, word, pos, comment }, ...]
  const file = writeDictionary("google", read.words); // { fileName, type, bytes }
  const left = read.words.filter((w) => misfit("google", w)); // 入らない語
}
```

## ファイル形式のまとめ

| | 文字コード | 区切り | 先頭行 | 列 | 1語の長さ |
|---|---|---|---|---|---|
| Microsoft IME | UTF-16LE（BOMあり）かShift_JIS。UTF-8は不可 | タブ | 書き出すと `!Microsoft IME Dictionary Tool` で始まる。取り込みには不要 | 読み、単語、品詞、コメント | 60文字、改行不可 |
| Google 日本語入力 | UTF-8 | タブ | なし。`#` で始まる行はコメント | 読み、単語、品詞、コメント | UTF-8で300バイト（かな漢字100文字）、改行不可 |
| ATOK | UTF-16LE | タブ | `!!ATOK_TANGO_TEXT_HEADER_1` が必要 | 読み、単語、品詞 | 100文字 |
| macOS ユーザ辞書 | UTF-8のplist | | | `shortcut`（読み）と `phrase`（単語）の辞書の配列 | 読み32文字、単語64文字 |
| macOS 追加辞書 | UTF-8 | カンマ | なし | 読み（ひらがな）、単語、品詞 | 読み32文字、単語64文字、1行127文字 |
| Gboard | UTF-8のテキストをZIPに | タブ | `# Gboard Dictionary version:1` | 読み、単語、`ja-JP` | 不明 |

つまずきやすいところ:

- 品詞の名前は製品ごとに違います。たとえば「姓」は、Microsoft IMEとGoogle 日本語入力とmacOSでは `姓`、ATOKでは `固有人姓` です。五段動詞は `か行五段`、`動詞カ行五段`、`カ行五段` と分かれます。移行先にない品詞は、最も近いものに置き換えます。
- Excelの `.xlsx` には、セルの文字とは別にふりがな（`<rPh>`）が入っています。XMLから文字をそのまま集めると、単語に読みが混ざります。
- Excelからコピーした表では、改行のあるセルが `"` で囲まれます。
- Google 日本語入力では、読みが `#` で始まる行はコメントとして無視されます。書き出すときは全角の `＃` にしています。

## 確認できていないこと

- 形式は公開されている資料とソースコードに合わせています。Microsoft IME、ATOK、Gboardの実機での取り込みは、まだ試していません。うまく取り込めないファイルがあれば、個人情報を除いた数行を添えてIssueでお知らせください。
- ATOKとmacOSの辞書が改行をどう扱うかは、資料に書かれていませんでした。ATOKには書き出さず、macOSの `ユーザ辞書.plist` には書き出して、その件数を表示します。

## 参考にした資料

2026年12月27日に確認しました。

- Google 日本語入力: [google/mozc](https://github.com/google/mozc) の `dictionary/user_dictionary_util.cc`、`user_dictionary_importer.cc`、`third_party_pos_map.def`
- Microsoft IME: ＠IT Tech TIPS「【Windows 10】Microsoft IMEに単語を一括登録する」、マイナビニュース TECH+「日本語入力高速化」第3回（2025年8月7日）
- macOS: Apple「日本語入力プログラムユーザガイド」の「Macの日本語ユーザ辞書を編集する/使用する」「Macの追加辞書に読み込むためのテキストファイルを作成する」「Macの追加辞書に読み込むことのできる品詞」
- Gboard: ＠IT Tech TIPS「「Google日本語入力」を統合する「Gboard」で単語をユーザー登録する方法」
- ATOK: Qiita「Google 日本語入力のユーザー辞書を ATOK に移行する」（peaceirisさん）

## In English

`npx github:founden-bot/ime-dictionary <target> <files...>` reads user dictionaries exported from Microsoft IME, Google Japanese Input (Mozc), ATOK, macOS, Gboard or kept in Excel/CSV, merges them, and writes the file the target's own import takes: encoding, first line and word classes included. It lists the words the target has no room for. The table above gives each format's encoding, separator, first line, columns and limits. The formats follow published documentation and source code; importing into real Microsoft IME, ATOK and Gboard has not been tried yet. In the browser: <https://slashtype.co/ja/user-jisho-henkan>.

---

[Slashtype](https://slashtype.co/ja)（定型文アプリ）を作っているO-mega Enterprise, Inc.が公開しています。MITライセンスです。
