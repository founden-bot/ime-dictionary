/**
 * The user dictionaries of Japanese input methods, read and written in the browser alone: Microsoft IME, Google Japanese
 * Input, ATOK, the Mac (its user dictionary, which iCloud brings to the iPhone, and its additional dictionaries), Gboard
 * on Android, and a list in Excel. A word is its reading, what it becomes, and a word class (品詞).
 *
 * The formats, read on 27 Dec 2026:
 *   - Microsoft IME: tab-separated reading, word, class; UTF-16LE or Shift_JIS, never UTF-8 (atmarkit.itmedia.co.jp,
 *     Tech TIPS 1911/15). Its own export starts with "!Microsoft IME Dictionary Tool". A word holds 60 characters and no
 *     line break; what is longer is cut off (news.mynavi.jp/techplus, JPInput Speedup 3, 7 Aug 2025).
 *   - Google Japanese Input: the same columns in UTF-8, "#" starts a comment. A reading or word holds 300 bytes, which is
 *     100 Japanese characters (github.com/google/mozc, dictionary/user_dictionary_util.cc; its importer also names the
 *     first line of every other format and which class means which).
 *   - ATOK: the same columns under "!!ATOK_TANGO_TEXT_HEADER_1", in UTF-16 (qiita.com/peaceiris); 100 characters (Mynavi).
 *   - The Mac: "ユーザ辞書.plist", a list of { phrase, shortcut }; or for an additional dictionary one line of
 *     reading,word,class with a reading of 32 characters in hiragana, a word of 64 and a line of 127 (Apple's Japanese
 *     Input Method guide, jpim10226 and jpim10228).
 *   - Gboard: a zip of dictionary.txt, "# Gboard Dictionary version:1", then reading, word, ja-JP between tabs.
 */
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";

export type Word = { reading: string; word: string; pos: string; comment: string };
export type DictionaryKind = "msime" | "google" | "atok" | "mac" | "macextra" | "gboard" | "excel" | "list";
export type DictionaryTarget = Exclude<DictionaryKind, "list">;
export type DictionaryRead = { from: DictionaryKind; words: Word[]; skipped: number };
/** Why a file is not read: nothing in it, the input method's own dictionary file, a property list in binary form, or none of these. */
export type DictionaryProblem = "empty" | "native" | "binary" | "unknown";

export const DICTIONARY_MAX_BYTES = 10_000_000;

/* ---------- word classes: every name becomes Google's, and from there the target's ---------- */

const ROWS: Record<string, string> = { あ: "ワ", わ: "ワ", か: "カ", が: "ガ", さ: "サ", た: "タ", な: "ナ", ば: "バ", ま: "マ", ら: "ラ" };
const hiragana = (text: string) => text.replace(/[\u30a1-\u30f6]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
const table = (lines: string) => new Map(lines.trim().split(/\s+/).map((pair) => pair.split("=") as [string, string]));

const TO_GOOGLE = table(`
  普通名詞=名詞 副詞的名詞=名詞 代名詞=名詞 単漢字=名詞 短縮語=名詞 その他=名詞 その他自立語=名詞
  さ変名詞=名詞サ変 ざ変名詞=名詞サ変 サ変名詞=名詞サ変 名詞ザ変=名詞サ変 形容動詞=名詞形動 形動名詞=名詞形動 さ変形動名詞=名詞形動 名サ形動=名詞形動 形動タリ=名詞形動
  固有人姓=姓 固有人名=名 固有人他=人名 その他の人名=人名 固有地名=地名 地名その他=地名 単純地名=地名 接尾語付き地名=地名 駅=地名
  固有組織=組織 組織名=組織 社名=組織 固有商品=固有名詞 固有一般=固有名詞 その他の固有名詞=固有名詞 物品=固有名詞
  数詞=数 冠数詞=接頭語 接尾語=接尾一般 組織名接尾語=接尾一般 姓名接尾語=接尾人名 人名接尾語=接尾人名 地名接尾語=接尾地名 数字列接尾語=助数詞
  姓名接頭語=接頭語 地名接頭語=接頭語 数字列接頭語=接頭語 慣用句=独立語 成句=独立語 無品詞=独立語 顔=顔文字 英字=アルファベット 短縮読み=短縮よみ
  一段動詞=動詞一段 カ変動詞=動詞カ変 サ変動詞=動詞サ変 ザ変動詞=動詞ザ変 五段動詞=動詞ラ行五段
`);
const GOOGLE = new Set("名詞 短縮よみ サジェストのみ 固有名詞 人名 姓 名 組織 地名 名詞サ変 名詞形動 数 アルファベット 記号 顔文字 副詞 連体詞 接続詞 感動詞 接頭語 助数詞 接尾一般 接尾人名 接尾地名 動詞ワ行五段 動詞カ行五段 動詞サ行五段 動詞タ行五段 動詞ナ行五段 動詞マ行五段 動詞ラ行五段 動詞ガ行五段 動詞バ行五段 動詞ハ行四段 動詞一段 動詞カ変 動詞サ変 動詞ザ変 動詞ラ変 形容詞 終助詞 句読点 独立語 抑制単語".split(" "));

/** Google's name of a word class any of these programs writes; a word without one is a noun. */
export function googleClass(name: string): string {
  const pos = name.normalize("NFKC").trim().replace(/:.*$/, "").replace(/[$*]$/, "");
  if (GOOGLE.has(pos)) return pos;
  const row = hiragana(pos).match(/^(?:動詞)?(?:あわ|([あかがさたなばまらわ]))行/);
  if (row) return `動詞${row[1] ? ROWS[row[1]] : "ワ"}行五段`;
  return TO_GOOGLE.get(pos) ?? (/^形容詞/.test(pos) ? "形容詞" : /^副詞/.test(pos) ? "副詞" : "名詞");
}

const FROM_GOOGLE: Record<"msime" | "atok" | "macextra", Map<string, string>> = {
  msime: table(`名詞サ変=さ変名詞 名詞形動=形容動詞 地名=地名その他 組織=固有名詞 接尾一般=接尾語 接尾人名=姓名接尾語 接尾地名=地名接尾語 動詞一段=一段動詞
    人名=人名 姓=姓 名=名 固有名詞=固有名詞 短縮よみ=短縮よみ 顔文字=顔文字 副詞=副詞 連体詞=連体詞 接続詞=接続詞 感動詞=感動詞 接頭語=接頭語 助数詞=助数詞 形容詞=形容詞 独立語=独立語`),
  atok: table(`人名=固有人他 姓=固有人姓 名=固有人名 地名=固有地名 組織=固有組織 固有名詞=固有一般 名詞サ変=名詞サ変 名詞形動=名詞形動 数=数詞 接尾一般=接尾語 接尾人名=接尾語 接尾地名=接尾語
    動詞一段=一段動詞 動詞カ変=カ変動詞 動詞サ変=サ変動詞 動詞ザ変=ザ変動詞 顔文字=顔文字 副詞=副詞 連体詞=連体詞 接続詞=接続詞 感動詞=感動詞 接頭語=接頭語 助数詞=助数詞 形容詞=形容詞 独立語=独立語`),
  macextra: table(`名詞=普通名詞 人名=人名 姓=姓 名=名 地名=地名 組織=組織名 固有名詞=その他の固有名詞 名詞サ変=サ変名詞 名詞形動=形容動詞 接尾一般=接尾語 接尾人名=人名接尾語 接尾地名=地名接尾語 助数詞=数字列接尾語
    動詞一段=一段動詞 動詞サ変=サ変動詞 動詞ザ変=ザ変動詞 副詞=副詞 連体詞=連体詞 接続詞=接続詞 感動詞=感動詞 形容詞=形容詞`),
};
function classFor(target: "msime" | "atok" | "macextra", pos: string): string {
  const google = googleClass(pos), known = FROM_GOOGLE[target].get(google);
  if (known) return known;
  const row = google.match(/^動詞(.)行五段$/)?.[1];
  if (row) return target !== "msime" ? `${row}行五段` : row === "ワ" ? "あわ行五段" : `${hiragana(row)}行五段`;
  return target === "macextra" ? "無品詞" : "名詞";
}

/* ---------- reading a file ---------- */

function isUtf8(bytes: Uint8Array): boolean {
  if (bytes.subarray(0, 4000).includes(0)) return false;
  try { new TextDecoder("utf-8", { fatal: true }).decode(bytes); return true; } catch { return false; }
}
function decoded(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  // UTF-16 without its mark: half of what a tab, a digit or a line end takes is zero.
  const zeros = bytes.subarray(0, 4000).reduce((sum, b, i) => { if (!b) sum[i % 2]++; return sum; }, [0, 0]);
  if (zeros[0] + zeros[1] > 0) return new TextDecoder(zeros[1] >= zeros[0] ? "utf-16le" : "utf-16be").decode(bytes);
  return new TextDecoder(isUtf8(bytes) ? "utf-8" : "shift_jis").decode(bytes);
}

const unescaped = (xml: string) => xml.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_, s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;"))
  .replace(/&(?:#x([0-9a-f]+)|#(\d+)|(lt|gt|quot|apos|amp));/gi, (_, hex, dec, named) => hex ? String.fromCodePoint(Math.min(parseInt(hex, 16), 0x10ffff)) : dec ? String.fromCodePoint(Math.min(Number(dec), 0x10ffff)) : ({ lt: "<", gt: ">", quot: '"', apos: "'", amp: "&" } as Record<string, string>)[named.toLowerCase()]);
const escaped = (text: string) => text.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Comma- or tab-separated lines as cells; a quoted cell may hold the separator, a line break and doubled quotes. */
function cells(text: string, between: string): string[][] {
  const rows: string[][] = [[]];
  let cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') { cell += c; i++; }
      else quoted = false;
    } else if (c === '"' && !cell) quoted = true;
    else if (c === between) { rows.at(-1)!.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      rows.at(-1)!.push(cell); cell = ""; rows.push([]);
    } else cell += c;
  }
  rows.at(-1)!.push(cell);
  return rows.filter((row) => row.some((value) => value.trim()));
}

const HEADS: [keyof Word, RegExp][] = [
  ["reading", /^(?:読み?|よみ|ヨミ|ふりがな|フリガナ|入力|入力[/・]読み|短縮よみ|キーワード|略語|reading|shortcut|key|keyword|abbreviation)$/i],
  ["word", /^(?:単語|語句|変換|変換[/・]語句|変換後|変換後の単語|登録語|表記|定型文|文章|本文|word|phrase|value|text|snippet)$/i],
  ["pos", /^(?:品詞|pos|part of speech)$/i],
  ["comment", /^(?:コメント|ユーザーコメント|メモ|備考|説明|comment|note)$/i],
];
const isReading = (text: string) => /^[\u3041-\u309f\u30a0-\u30ff\uff66-\uff9f\u0021-\u007e\uff01-\uff5e\u3001\u3002\u300c-\u300f\u301c]+$/.test(text);

/** A table with or without a line of column names: the reading first, or found by its kana when the word comes first. */
function fromTable(rows: string[][]): Omit<DictionaryRead, "from"> {
  const at: Partial<Record<keyof Word, number>> = {};
  const heads = rows[0]?.map((value) => value.normalize("NFKC").trim().replace(/^[#!]\s*/, "")) ?? [];
  for (const [field, names] of HEADS) { const i = heads.findIndex((head, n) => names.test(head) && !Object.values(at).includes(n)); if (i >= 0) at[field] = i; }
  const headed = at.reading !== undefined && at.word !== undefined;
  const body = headed ? rows.slice(1) : rows;
  let [reading, word, pos, comment] = headed ? [at.reading!, at.word!, at.pos ?? -1, at.comment ?? -1] : [0, 1, 2, 3];
  if (!headed) {
    const kana = (column: number) => body.filter((row) => isReading((row[column] ?? "").trim())).length;
    if (kana(1) > kana(0)) [reading, word] = [1, 0];
    // A third column that names no word class is a comment.
    if (!body.some((row) => /詞|語$|よみ|文字|人名|地名|^[姓名]$|五段|組織|記号/.test(row[2] ?? ""))) [pos, comment] = [-1, 2];
  }
  const words: Word[] = [];
  let skipped = 0;
  for (const row of body) {
    const entry = { reading: (row[reading] ?? "").trim(), word: (row[word] ?? "").replace(/\r\n?/g, "\n").trim(), pos: (row[pos] ?? "").trim(), comment: (row[comment] ?? "").trim() };
    if (entry.reading && entry.word) words.push(entry); else skipped++;
  }
  return { words, skipped };
}

function fromPlist(xml: string): Omit<DictionaryRead, "from"> {
  const words: Word[] = [];
  let skipped = 0;
  for (const [, body] of xml.matchAll(/<dict>([\s\S]*?)<\/dict>/g)) {
    const values = Object.fromEntries([...body.matchAll(/<key>([^<]*)<\/key>\s*<string>([\s\S]*?)<\/string>/g)].map(([, key, value]) => [key, unescaped(value)]));
    if (values.shortcut?.trim() && values.phrase) words.push({ reading: values.shortcut.trim(), word: values.phrase.replace(/\r\n?/g, "\n"), pos: "", comment: "" }); else skipped++;
  }
  return { words, skipped };
}

/** The first sheet of an Excel workbook as cells. The furigana Excel keeps beside a text (<rPh>) is no part of it. */
function fromWorkbook(files: Record<string, Uint8Array>): string[][] {
  const text = (xml: string) => [...xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, "").matchAll(/<t\b[^>]*?(?:\/>|>([\s\S]*?)<\/t>)/g)].map(([, t]) => unescaped(t ?? "")).join("");
  const shared = files["xl/sharedStrings.xml"] ? [...strFromU8(files["xl/sharedStrings.xml"]).matchAll(/<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g)].map(([, si]) => text(si ?? "")) : [];
  const first = strFromU8(files["xl/workbook.xml"] ?? new Uint8Array()).match(/<sheet\b[^>]*r:id="([^"]+)"/)?.[1];
  const target = first && strFromU8(files["xl/_rels/workbook.xml.rels"] ?? new Uint8Array()).match(new RegExp(`<Relationship\\b(?=[^>]*\\bId="${first}")[^>]*\\bTarget="/?(?:xl/)?([^"]+)"`))?.[1];
  const sheet = files[`xl/${target ?? "worksheets/sheet1.xml"}`] ?? files["xl/worksheets/sheet1.xml"];
  if (!sheet) return [];
  return [...strFromU8(sheet).matchAll(/<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)].map(([, row]) => {
    const out: string[] = [];
    for (const [, attributes, body] of (row ?? "").matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const letters = attributes.match(/\br="([A-Z]+)/)?.[1];
      const column = letters ? [...letters].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1 : out.length;
      if (column > 60) continue;
      const value = unescaped((body ?? "").match(/<v>([\s\S]*?)<\/v>/)?.[1] ?? "");
      out[column] = /\bt="s"/.test(attributes) ? shared[Number(value)] ?? "" : /\bt="inlineStr"/.test(attributes) ? text(body ?? "") : value;
    }
    return Array.from(out, (value) => value ?? "");
  }).filter((row) => row.some((value) => value.trim()));
}

/** Reads a dictionary someone chose or pasted, whichever program wrote it. */
export function readDictionary(bytes: Uint8Array): DictionaryRead | { error: DictionaryProblem } {
  const found = (from: DictionaryKind, read: Omit<DictionaryRead, "from">) => (read.words.length ? { from, ...read } : { error: "empty" as const });
  if (!bytes.length) return { error: "empty" };
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    let files: Record<string, Uint8Array>;
    try { files = unzipSync(bytes, { filter: (f) => /\.(txt|xml|rels|csv|tsv|plist)$/i.test(f.name) && !f.name.startsWith("__MACOSX/") && f.originalSize < 40_000_000 }); } catch { return { error: "unknown" }; }
    if (files["xl/workbook.xml"]) return found("excel", fromTable(fromWorkbook(files)));
    const inside = Object.entries(files).find(([name]) => !/^xl\/|^word\/|\.(xml|rels)$/i.test(name));
    return inside ? readDictionary(inside[1]) : { error: "unknown" };
  }
  if (strFromU8(bytes.subarray(0, 6), true) === "bplist") return { error: "binary" };
  const text = decoded(bytes).replace(/^\ufeff/, "");
  // A dictionary in the input method's own form (imjp15cu.dic, ATOK's .DIC) is no text.
  if ((text.slice(0, 2000).match(/[\x00-\x08\x0e-\x1f\ufffd]/g) ?? []).length > 3) return { error: "native" };
  if (!text.trim()) return { error: "empty" };
  if (/<plist\b/.test(text.slice(0, 600))) return found("mac", fromPlist(text));
  const first = text.trimStart().split(/[\r\n]/, 1)[0].toLowerCase();
  const lines = (mark: RegExp) => text.split(/\r\n?|\n/).filter((line) => line.trim() && !mark.test(line)).map((line) => line.split("\t"));
  if (first.startsWith("!microsoft ime")) return found("msime", fromTable(lines(/^!/)));
  if (first.startsWith("!!")) return found("atok", fromTable(first.startsWith("!!atok") || text.includes("\t") ? lines(/^!!/) : cells(text.replace(/^!!.*$/gm, ""), ",")));
  if (first.startsWith("# gboard")) return found("gboard", { ...fromGboard(lines(/^#/)), skipped: 0 });
  if (text.includes("\t")) {
    const quotes = /(?:^|\t)"/m.test(text); // copied out of Excel, a text with a line break stands in quotes
    const rows = quotes ? cells(text.replace(/^#.*$/gm, ""), "\t") : lines(/^#/);
    // Three columns of which the last names its language is Gboard's list without its first line.
    if (rows.every((row) => /^[a-z]{2}(-[A-Z]{2})?$/.test(row[2] ?? ""))) return found("gboard", { ...fromGboard(rows), skipped: 0 });
    // Without a first line of its own, Google's file is UTF-8 and Microsoft's never is.
    const classed = rows.some((row) => /詞|よみ|顔文字|人名|地名/.test(row[2] ?? "")) && !/^(読み?|よみ)\t/.test(text);
    return found(!classed ? "list" : isUtf8(bytes) ? "google" : "msime", fromTable(rows));
  }
  if (!text.includes(",")) return { error: "unknown" };
  const rows = cells(text.replace(/^\/\/.*$/gm, ""), ",");
  return found(rows.some((row) => /普通名詞|サ変名詞|無品詞|固有名詞/.test(row[2] ?? "")) ? "macextra" : "list", fromTable(rows));
}
const fromGboard = (rows: string[][]) => ({ words: rows.map(([reading = "", word = ""]) => ({ reading: reading.trim(), word: word.trim(), pos: "", comment: "" })).filter((w) => w.reading && w.word) });

/** Several dictionaries as one: the same reading and word stand once. */
export function merged(lists: readonly Word[][]): Word[] {
  const seen = new Set<string>();
  return lists.flat().filter(({ reading, word }) => { const key = `${plainReading(reading)}\t${word}`; return !seen.has(key) && seen.add(key); });
}

/* ---------- what a target holds ---------- */

const length = (text: string) => [...text].length;
/** The reading as an input method compares it: hiragana, and letters and digits of the plain width. */
export const plainReading = (reading: string) => hiragana(reading.normalize("NFKC"));
const wide = (text: string) => text.replace(/[!-~]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0xfee0));

/** The most characters of Japanese text a word may have there; none is known for Gboard, and Excel takes any. */
export const WORD_LIMIT = { msime: 60, google: 100, atok: 100, mac: 64, macextra: 64 } as const;
const READING_LIMIT = 32;
export type Misfit = "newline" | "long" | "reading";
/** Why a word cannot go into that dictionary, or null when it can. */
export function misfit(target: DictionaryTarget, { reading, word }: Word): Misfit | null {
  if (target === "excel" || target === "mac") return null;
  if (/\n/.test(word)) return "newline";
  if (target === "gboard") return null;
  if (target === "google" ? strToU8(word).length > 300 : length(word) > WORD_LIMIT[target]) return "long";
  if (target === "macextra" ? !new RegExp(`^[\\u3041-\\u3096ー]{1,${READING_LIMIT}}$`).test(plainReading(reading)) : !isReading(reading) || (target === "google" && strToU8(plainReading(reading)).length > 300)) return "reading";
  if (target === "macextra" && length(`${plainReading(reading)},${word},${"その他の固有名詞"}`) > 127) return "long";
  return null;
}

/** A word the Mac's file holds although Apple's guide gives its dictionary less room: it may not come up there. */
export const overMac = ({ reading, word }: Word) => /\n/.test(word) || length(word) > WORD_LIMIT.mac || length(reading) > READING_LIMIT;

/** A long text in the pieces a dictionary has room for, its line breaks as a sign that is easy to replace afterwards. */
export function pieces(text: string, limit: number, sign = "★"): string[] {
  const all = [...text.trim().replace(/\r\n?|\n/g, sign)], out: string[] = [];
  while (all.length) {
    let end = Math.min(limit, all.length);
    // A piece ends where a sentence or a line does in its second half, or else at a comma.
    for (const marks of end < all.length ? [`。！？!?${sign}`, "、,"] : []) {
      let i = end;
      while (i > limit / 2 && !marks.includes(all[i - 1])) i--;
      if (i > limit / 2) { end = i; break; }
    }
    out.push(all.splice(0, end).join(""));
  }
  return out;
}

/* ---------- writing a file ---------- */

const utf16 = (text: string) => { const out = new Uint8Array(2 + text.length * 2); out.set([0xff, 0xfe]); for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); out[2 + i * 2] = c & 255; out[3 + i * 2] = c >> 8; } return out; };
const cell = (text: string) => text.replace(/[\t\r\n]+/g, " ");
const quoted = (text: string) => (/[,\s"]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text);

function workbook(rows: string[][]): Uint8Array {
  const name = (i: number) => String.fromCharCode(65 + i);
  const sheet = rows.map((row, r) => `<row r="${r + 1}">${row.map((value, c) => (value ? `<c r="${name(c)}${r + 1}" t="inlineStr"><is><t xml:space="preserve">${escaped(value)}</t></is></c>` : "")).join("")}</row>`).join("");
  const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>', office = "http://schemas.openxmlformats.org";
  return zipSync(Object.fromEntries(Object.entries({
    "[Content_Types].xml": `${head}<Types xmlns="${office}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`,
    "_rels/.rels": `${head}<Relationships xmlns="${office}/package/2006/relationships"><Relationship Id="rId1" Type="${office}/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    "xl/workbook.xml": `${head}<workbook xmlns="${office}/spreadsheetml/2006/main" xmlns:r="${office}/officeDocument/2006/relationships"><sheets><sheet name="ユーザー辞書" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `${head}<Relationships xmlns="${office}/package/2006/relationships"><Relationship Id="rId1" Type="${office}/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
    "xl/worksheets/sheet1.xml": `${head}<worksheet xmlns="${office}/spreadsheetml/2006/main"><cols><col min="1" max="1" width="18" customWidth="1"/><col min="2" max="2" width="60" customWidth="1"/><col min="3" max="4" width="16" customWidth="1"/></cols><sheetData>${sheet}</sheetData></worksheet>`,
  }).map(([path, xml]) => [path, strToU8(xml)])));
}

export type DictionaryFile = { fileName: string; type: string; bytes: Uint8Array };
/** The words that fit, as the file the target's own import takes. */
export function writeDictionary(target: DictionaryTarget, all: readonly Word[]): DictionaryFile {
  const words = all.filter((w) => !misfit(target, w));
  const text = "text/plain";
  if (target === "msime") return { fileName: "microsoft-ime.txt", type: text, bytes: utf16(words.map((w) => `${wide(plainReading(w.reading))}\t${cell(w.word)}\t${classFor(target, w.pos)}\t${cell(w.comment)}\r\n`).join("")) };
  if (target === "atok") return { fileName: "atok.txt", type: text, bytes: utf16(`!!ATOK_TANGO_TEXT_HEADER_1\r\n${words.map((w) => `${plainReading(w.reading)}\t${cell(w.word)}\t${classFor(target, w.pos)}\r\n`).join("")}`) };
  // A line that starts with "#" is a comment there; the wide sign is read as the plain one.
  if (target === "google") return { fileName: "google-nihongo-nyuryoku.txt", type: text, bytes: strToU8(words.map((w) => `${plainReading(w.reading).replace(/^#/, "＃")}\t${cell(w.word)}\t${googleClass(w.pos)}\t${cell(w.comment)}\n`).join("")) };
  if (target === "macextra") return { fileName: "mac-tsuika-jisho.txt", type: text, bytes: strToU8(words.map((w) => `${plainReading(w.reading)},${quoted(w.word)},${classFor(target, w.pos)}\n`).join("")) };
  if (target === "gboard") return { fileName: "gboard-dictionary.zip", type: "application/zip", bytes: zipSync({ "dictionary.txt": strToU8(`# Gboard Dictionary version:1\n${words.map((w) => `${plainReading(w.reading)}\t${cell(w.word)}\tja-JP\n`).join("")}`) }) };
  if (target === "excel") return { fileName: "user-jisho.xlsx", type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", bytes: workbook([["読み", "単語", "品詞", "コメント"], ...words.map((w) => [w.reading, w.word, w.pos, w.comment])]) };
  return { fileName: "ユーザ辞書.plist", type: "application/xml", bytes: strToU8(`<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0">\n<array>\n${words.map((w) => `\t<dict>\n\t\t<key>phrase</key>\n\t\t<string>${escaped(w.word)}</string>\n\t\t<key>shortcut</key>\n\t\t<string>${escaped(plainReading(w.reading))}</string>\n\t</dict>\n`).join("")}</array>\n</plist>\n`) };
}

/* ---------- as snippets ---------- */

const KANA = table(`あ=a い=i う=u え=e お=o か=ka き=ki く=ku け=ke こ=ko が=ga ぎ=gi ぐ=gu げ=ge ご=go さ=sa し=shi す=su せ=se そ=so ざ=za じ=ji ず=zu ぜ=ze ぞ=zo
  た=ta ち=chi つ=tsu て=te と=to だ=da ぢ=ji づ=zu で=de ど=do な=na に=ni ぬ=nu ね=ne の=no は=ha ひ=hi ふ=fu へ=he ほ=ho ば=ba び=bi ぶ=bu べ=be ぼ=bo ぱ=pa ぴ=pi ぷ=pu ぺ=pe ぽ=po
  ま=ma み=mi む=mu め=me も=mo や=ya ゆ=yu よ=yo ら=ra り=ri る=ru れ=re ろ=ro わ=wa ゐ=i ゑ=e を=o ん=n ゔ=vu ぁ=a ぃ=i ぅ=u ぇ=e ぉ=o ゃ=ya ゅ=yu ょ=yo`);
/** A reading in the letters of a keyboard, since a keyword is typed with Japanese input off: おせわ is osewa. */
export function latin(reading: string): string {
  let out = "", double = false;
  for (const c of plainReading(reading)) {
    if (c === "っ") { double = true; continue; }
    let sound = KANA.get(c) ?? (/[a-z0-9]/i.test(c) ? c.toLowerCase() : "");
    if (/[ゃゅょ]/.test(c) && /[^aeou]i$/.test(out)) { const soft = /(?:sh|ch|j)i$/.test(out); out = out.slice(0, -1); sound = soft ? sound.slice(1) : sound; }
    else if (/[ぁぃぅぇぉ]/.test(c) && /(?:[fv]|ts)u$|[td]e$/.test(out)) out = out.slice(0, -1);
    out += (double && /^[^aeioun\d]/.test(sound) ? sound[0] : "") + sound;
    double = false;
  }
  return out;
}

/** A text long enough that typing a keyword for it pays, or that a dictionary has no room for. */
export const isPhrase = ({ word }: Word) => /\n/.test(word) || length(word) >= 20;

/** The words as snippets with keywords of their own; a reading made of signs, such as ";ad", stays as it is. */
export function asSnippets(words: readonly Word[]): { keyword: string; name: string; text: string }[] {
  const taken = new Set<string>();
  return words.map(({ reading, word, comment }) => {
    const plain = reading.normalize("NFKC");
    const base = /^[!-/:-@[-`{-~][!-~]+$/.test(plain) ? plain.slice(0, 40) : `/${latin(plain).slice(0, 40) || "bun"}`;
    let keyword = base;
    for (let i = 2; taken.has(keyword); i++) keyword = `${base}${i}`;
    taken.add(keyword);
    return { keyword, name: (comment || word.split("\n", 1)[0]).slice(0, 60), text: word };
  });
}
