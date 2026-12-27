/** node scripts/test-ime-dictionary.mjs: the user dictionaries of Japanese input methods, read and written (lib/slashtype/ime-dictionary.ts). */
import assert from "node:assert/strict";
import test from "node:test";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";

const { asSnippets, googleClass, isPhrase, latin, merged, misfit, readDictionary, writeDictionary, overMac, pieces } = await import("./dist/ime-dictionary.js");

const utf16 = (text, mark = true) => { const b = Buffer.from((mark ? "\ufeff" : "") + text, "utf16le"); return new Uint8Array(b); };
const lines = (file) => (file.bytes[0] === 0xff ? Buffer.from(file.bytes).toString("utf16le") : strFromU8(file.bytes)).replace(/^\ufeff/, "").split(/\r?\n/).filter(Boolean);
const short = (read) => ("error" in read ? read : [read.from, read.skipped, ...read.words.map((w) => [w.reading, w.word, w.pos, w.comment].join("|"))]);

test("each program's own file", () => {
  assert.deepEqual(short(readDictionary(utf16("!Microsoft IME Dictionary Tool\r\n!Version:\r\n!Format:WORDLIST\r\n\r\nおせ\tお世話になっております。\t短縮よみ\t\r\nたなか\t田中\t姓\t営業\r\n"))), ["msime", 0, "おせ|お世話になっております。|短縮よみ|", "たなか|田中|姓|営業"]);
  assert.deepEqual(short(readDictionary(strToU8("おせ\tお世話になっております。\t短縮よみ\t\nしぶや\t渋谷\t地名\tメモ\n"))), ["google", 0, "おせ|お世話になっております。|短縮よみ|", "しぶや|渋谷|地名|メモ"]);
  assert.deepEqual(short(readDictionary(utf16("!!ATOK_TANGO_TEXT_HEADER_1\r\nるみ\t留美\t固有人名$\r\n"))), ["atok", 0, "るみ|留美|固有人名$|"]);
  assert.deepEqual(short(readDictionary(strToU8("# Gboard Dictionary version:1\nもちょ\t(o・∇・o)\tja-JP\n"))), ["gboard", 0, "もちょ|(o・∇・o)||"]);
  assert.deepEqual(short(readDictionary(zipSync({ "dictionary.txt": strToU8("# Gboard Dictionary version:1\nもちょ\tもちょ！\tja-JP\n") }))), ["gboard", 0, "もちょ|もちょ！||"]);
  assert.deepEqual(short(readDictionary(strToU8('<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "x">\n<plist version="1.0"><array><dict><key>phrase</key><string>A &amp; B\n二行目</string><key>shortcut</key><string>おせ</string></dict><dict><key>phrase</key><string>空</string></dict></array></plist>'))), ["mac", 1, "おせ|A & B\n二行目||"]);
  assert.deepEqual(short(readDictionary(strToU8('でんき,電気,普通名詞\nこんま,",",無品詞\nだぶる,"""",無品詞,,メモ\n'))), ["macextra", 0, "でんき|電気|普通名詞|", "こんま|,|無品詞|", 'だぶる|"|無品詞|']);
});

test("Shift_JIS, UTF-16 without its mark, and lists people keep", () => {
  // "おせ<tab>御社<tab>名詞" in Shift_JIS
  assert.deepEqual(short(readDictionary(new Uint8Array([0x82, 0xa8, 0x82, 0xb9, 9, 0x8c, 0xe4, 0x8e, 0xd0, 9, 0x96, 0xbc, 0x8e, 0x8c, 13, 10]))), ["msime", 0, "おせ|御社|名詞|"]);
  assert.deepEqual(short(readDictionary(utf16("おせ\t御社\t名詞\r\n", false))), ["msime", 0, "おせ|御社|名詞|"]);
  assert.deepEqual(short(readDictionary(strToU8("単語,読み,備考\n御社,おんしゃ,営業\n貴社,きしゃ,\n,から,\n"))), ["list", 1, "おんしゃ|御社||営業", "きしゃ|貴社||"]);
  assert.deepEqual(short(readDictionary(strToU8("御社\tおんしゃ\n貴社\tきしゃ\n"))), ["list", 0, "おんしゃ|御社||", "きしゃ|貴社||"], "the word first, no heads");
  assert.deepEqual(short(readDictionary(strToU8('おせ\t"お世話に""なって""おります。\n田中です。"\n'))), ["list", 0, 'おせ|お世話に"なって"おります。\n田中です。||'], "copied out of Excel");
});

test("an Excel workbook, without the furigana Excel keeps beside a text", () => {
  const sheet = '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row><row r="2"/><row r="3"><c r="A3" t="s"><v>2</v></c><c r="B3" t="s"><v>3</v></c></row><row r="4"><c r="A4" t="inlineStr"><is><t>ばん</t></is></c><c r="B4"><v>120</v></c></row></sheetData></worksheet>';
  const file = zipSync({
    "xl/workbook.xml": strToU8('<workbook><sheets><sheet name="a" sheetId="7" r:id="rId3"/></sheets></workbook>'),
    "xl/_rels/workbook.xml.rels": strToU8('<Relationships><Relationship Id="rId1" Target="theme/theme1.xml"/><Relationship Id="rId3" Type="x" Target="worksheets/sheet7.xml"/></Relationships>'),
    "xl/sharedStrings.xml": strToU8('<sst><si><t>よみ</t></si><si><t>単語</t></si><si><r><t>たな</t></r><r><t>か</t></r></si><si><t>田中</t><rPh sb="0" eb="2"><t>タナカ</t></rPh><phoneticPr fontId="1"/></si></sst>'),
    "xl/worksheets/sheet7.xml": strToU8(sheet),
  });
  assert.deepEqual(short(readDictionary(file)), ["excel", 0, "たなか|田中||", "ばん|120||"]);
});

test("files that are something else", () => {
  assert.deepEqual(readDictionary(new Uint8Array()), { error: "empty" });
  assert.deepEqual(readDictionary(strToU8("bplist00\u0001\u0002")), { error: "binary" });
  assert.deepEqual(readDictionary(strToU8("ただの文章です")), { error: "unknown" });
  assert.deepEqual(readDictionary(zipSync({ "word/document.xml": strToU8("<a/>") })), { error: "unknown" });
  assert.equal(readDictionary(Uint8Array.from({ length: 4096 }, (_, i) => (i * 7919) % 256)).error, "native");
  let seed = 7;
  for (let i = 0; i < 1500; i++) { // damaged files end in an answer, never in an exception
    const whole = [utf16("!Microsoft IME Dictionary Tool\r\nおせ\tお世話\t名詞\r\n"), writeDictionary("excel", [{ reading: "おせ", word: "お世話", pos: "", comment: "" }]).bytes, writeDictionary("mac", [{ reading: "おせ", word: "お世話", pos: "", comment: "" }]).bytes][i % 3].slice();
    for (let n = 0; n < 6; n++) { seed = (seed * 1103515245 + 12345) & 0x7fffffff; whole[seed % whole.length] = (seed >> 8) & 255; }
    const read = readDictionary(i % 5 ? whole : whole.subarray(0, seed % whole.length));
    assert.ok("error" in read || read.words.length);
  }
});

const words = [
  { reading: "おせ", word: "お世話になっております。", pos: "短縮よみ", comment: "" },
  { reading: "タナカ", word: "田中", pos: "姓", comment: "営業" },
  { reading: "ms", word: "Microsoft", pos: "固有名詞", comment: "" },
  { reading: "かく", word: "書く", pos: "か行五段", comment: "" },
  { reading: "しぶや", word: "渋谷", pos: "地名その他", comment: "" },
];

test("what each program's import takes", () => {
  assert.deepEqual(lines(writeDictionary("msime", words)), ["おせ\tお世話になっております。\t短縮よみ\t", "たなか\t田中\t姓\t営業", "ｍｓ\tMicrosoft\t固有名詞\t", "かく\t書く\tか行五段\t", "しぶや\t渋谷\t地名その他\t"]);
  assert.deepEqual([...writeDictionary("msime", words).bytes.subarray(0, 4)], [0xff, 0xfe, 0x4a, 0x30], "UTF-16LE with its mark");
  assert.deepEqual(lines(writeDictionary("google", [...words, { reading: "#a", word: "b", pos: "", comment: "" }])), ["おせ\tお世話になっております。\t短縮よみ\t", "たなか\t田中\t姓\t営業", "ms\tMicrosoft\t固有名詞\t", "かく\t書く\t動詞カ行五段\t", "しぶや\t渋谷\t地名\t", "＃a\tb\t名詞\t"]);
  assert.deepEqual(lines(writeDictionary("atok", words)), ["!!ATOK_TANGO_TEXT_HEADER_1", "おせ\tお世話になっております。\t名詞", "たなか\t田中\t固有人姓", "ms\tMicrosoft\t固有一般", "かく\t書く\tカ行五段", "しぶや\t渋谷\t固有地名"]);
  assert.deepEqual(lines(writeDictionary("macextra", words)), ["おせ,お世話になっております。,無品詞", "たなか,田中,姓", "かく,書く,カ行五段", "しぶや,渋谷,地名"], "its readings are hiragana only");
  assert.equal(strFromU8(unzipSync(writeDictionary("gboard", words.slice(0, 1)).bytes)["dictionary.txt"]), "# Gboard Dictionary version:1\nおせ\tお世話になっております。\tja-JP\n");
  for (const target of ["msime", "google", "atok", "mac", "macextra", "gboard", "excel"]) { // each file is read again as what it is
    const read = readDictionary(writeDictionary(target, words).bytes);
    assert.equal(read.from, target);
    assert.deepEqual(read.words.map((w) => w.word), words.filter((w) => !misfit(target, w)).map((w) => w.word));
  }
});

test("what does not fit", () => {
  const word = (text, reading = "おせ") => ({ reading, word: text, pos: "", comment: "" });
  assert.deepEqual(["msime", "google", "atok", "macextra", "mac", "excel", "gboard"].map((t) => misfit(t, word("一行目\n二行目"))), ["newline", "newline", "newline", "newline", null, null, "newline"]);
  assert.deepEqual([60, 61].map((n) => misfit("msime", word("あ".repeat(n)))), [null, "long"]);
  assert.deepEqual([100, 101].map((n) => misfit("google", word("あ".repeat(n)))), [null, "long"]);
  assert.deepEqual([300, 301].map((n) => misfit("google", word("a".repeat(n)))), [null, "long"]);
  assert.deepEqual([64, 65].map((n) => misfit("macextra", word("あ".repeat(n)))), [null, "long"]);
  assert.equal(misfit("macextra", word("Microsoft", "ms")), "reading");
  assert.equal(lines(writeDictionary("msime", [word("一\n二"), word("三")])).length, 1);
});

test("a long text in pieces, and what the Mac's guide gives less room", () => {
  const text = "いつもお世話になっております。\nご連絡いただき、ありがとうございます。\n内容を確認のうえ、明日中にあらためてご連絡いたします。";
  assert.deepEqual(pieces(text, 60), ["いつもお世話になっております。★ご連絡いただき、ありがとうございます。★", "内容を確認のうえ、明日中にあらためてご連絡いたします。"]);
  assert.equal(pieces("あ".repeat(130), 60).map((p) => p.length).join(), "60,60,10");
  assert.equal(pieces(`${"あ".repeat(40)}、${"い".repeat(40)}`, 60)[0].length, 41);
  for (let n = 1; n < 200; n += 7) { const long = "漢字、かな。\n😀".repeat(n); assert.equal(pieces(long, 60).join(""), long.trim().replace(/\n/g, "★")); assert.ok(pieces(long, 60).every((p) => p && [...p].length <= 60)); }
  assert.deepEqual([["お", "あ".repeat(64)], ["お", "あ".repeat(65)], ["あ".repeat(33), "い"], ["お", "一\n二"]].map(([reading, word]) => overMac({ reading, word, pos: "", comment: "" })), [false, true, true, true]);
  assert.equal(misfit("msime", { reading: "お世話", word: "あ", pos: "", comment: "" }), "reading", "a reading holds no kanji");
});

test("readings as keywords, and one of each", () => {
  assert.deepEqual(["おせわ", "しょうち", "きゃっか", "ちゃくちゃく", "じゅうしょ", "まっちゃ", "メール", "ふぁいる", "てぃあら", "おんしゃ", "いｐ12", "ヴァイオリン", "ぁ", "れんらく"].map(latin), ["osewa", "shouchi", "kyakka", "chakuchaku", "juusho", "maccha", "meru", "fairu", "tiara", "onsha", "ip12", "vaiorin", "a", "renraku"]);
  assert.deepEqual(asSnippets([{ reading: "おせ", word: "お世話\n田中", pos: "", comment: "" }, { reading: "オセ", word: "b", pos: "", comment: "挨拶" }, { reading: ";ad", word: "c", pos: "", comment: "" }, { reading: "・", word: "d", pos: "", comment: "" }]).map((s) => [s.keyword, s.name]), [["/ose", "お世話"], ["/ose2", "挨拶"], [";ad", "c"], ["/bun", "d"]]);
  assert.equal(merged([words, [{ ...words[1], reading: "たなか" }]]).length, 5);
  assert.deepEqual([isPhrase(words[0]), isPhrase({ word: "一\n二" }), isPhrase({ word: "あ".repeat(20) })], [false, true, true]);
  assert.deepEqual(["名詞", "さ変名詞", "あわ行五段", "形容詞ｶﾞﾙ", "名詞:en", "固有人名*", "謎"].map(googleClass), ["名詞", "名詞サ変", "動詞ワ行五段", "形容詞", "名詞", "名", "名詞"]);
});
