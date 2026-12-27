#!/usr/bin/env node
// ime-dictionary <msime|google|atok|mac|macextra|gboard|excel> <file...> [-o output]
import { readFileSync, writeFileSync } from "node:fs";
import { WORD_LIMIT, merged, misfit, overMac, readDictionary, writeDictionary } from "./dist/ime-dictionary.js";

const TARGETS = ["msime", "google", "atok", "mac", "macextra", "gboard", "excel"];
const WHY = { newline: "改行があります", long: "長すぎます", reading: "読みに使えない文字があるか、読みが長すぎます" };
const PROBLEM = { empty: "読みと単語の組がありません", native: "日本語入力が内部で使う辞書ファイルです。辞書ツールでテキストに書き出してください", binary: "バイナリ形式のplistです。plutil -convert xml1 で変換してください", unknown: "読み取れない形式です" };
const args = process.argv.slice(2), out = args.indexOf("-o"), to = out >= 0 ? args.splice(out, 2)[1] : null;
const [target, ...files] = args;
if (!TARGETS.includes(target) || !files.length || (out >= 0 && !to)) {
  console.error(`使い方: ime-dictionary <${TARGETS.join("|")}> <ファイル...> [-o 出力ファイル]`);
  process.exit(2);
}
const lists = [];
for (const file of files) {
  const read = readDictionary(new Uint8Array(readFileSync(file)));
  if ("error" in read) { console.error(`${file}: ${PROBLEM[read.error]}`); process.exitCode = 1; continue; }
  console.error(`${file}: ${read.from}、${read.words.length}語`);
  lists.push(read.words);
}
const words = merged(lists), left = words.map((word) => [word, misfit(target, word)]).filter(([, why]) => why);
if (words.length > left.length) {
  const file = writeDictionary(target, words), name = to ?? file.fileName;
  // Never over a file that is there, unless it is named.
  try {
    writeFileSync(name, file.bytes, to ? undefined : { flag: "wx" });
    console.error(`${name}: ${words.length - left.length}語を保存しました`);
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
    console.error(`${name} はすでにあります。上書きするときは -o ${name} を付けてください`);
    process.exit(1);
  }
}
for (const [word, why] of left) console.error(`入りません（${WHY[why]}${why === "long" && WORD_LIMIT[target] ? `。${WORD_LIMIT[target]}文字まで` : ""}）: ${word.reading}\t${word.word.replace(/\n/g, "⏎").slice(0, 40)}`);
if (target === "mac") { const over = words.filter(overMac).length; if (over) console.error(`${over}語は、Appleのガイドにある長さを超えるか、改行を含みます。変換候補に出ないことがあります`); }
