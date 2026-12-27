export type Word = {
    reading: string;
    word: string;
    pos: string;
    comment: string;
};
export type DictionaryKind = "msime" | "google" | "atok" | "mac" | "macextra" | "gboard" | "excel" | "list";
export type DictionaryTarget = Exclude<DictionaryKind, "list">;
export type DictionaryRead = {
    from: DictionaryKind;
    words: Word[];
    skipped: number;
};
/** Why a file is not read: nothing in it, the input method's own dictionary file, a property list in binary form, or none of these. */
export type DictionaryProblem = "empty" | "native" | "binary" | "unknown";
export declare const DICTIONARY_MAX_BYTES = 10000000;
/** Google's name of a word class any of these programs writes; a word without one is a noun. */
export declare function googleClass(name: string): string;
/** Reads a dictionary someone chose or pasted, whichever program wrote it. */
export declare function readDictionary(bytes: Uint8Array): DictionaryRead | {
    error: DictionaryProblem;
};
/** Several dictionaries as one: the same reading and word stand once. */
export declare function merged(lists: readonly Word[][]): Word[];
/** The reading as an input method compares it: hiragana, and letters and digits of the plain width. */
export declare const plainReading: (reading: string) => string;
/** The most characters of Japanese text a word may have there; none is known for Gboard, and Excel takes any. */
export declare const WORD_LIMIT: {
    readonly msime: 60;
    readonly google: 100;
    readonly atok: 100;
    readonly mac: 64;
    readonly macextra: 64;
};
export type Misfit = "newline" | "long" | "reading";
/** Why a word cannot go into that dictionary, or null when it can. */
export declare function misfit(target: DictionaryTarget, { reading, word }: Word): Misfit | null;
/** A word the Mac's file holds although Apple's guide gives its dictionary less room: it may not come up there. */
export declare const overMac: ({ reading, word }: Word) => boolean;
/** A long text in the pieces a dictionary has room for, its line breaks as a sign that is easy to replace afterwards. */
export declare function pieces(text: string, limit: number, sign?: string): string[];
export type DictionaryFile = {
    fileName: string;
    type: string;
    bytes: Uint8Array;
};
/** The words that fit, as the file the target's own import takes. */
export declare function writeDictionary(target: DictionaryTarget, all: readonly Word[]): DictionaryFile;
/** A reading in the letters of a keyboard, since a keyword is typed with Japanese input off: おせわ is osewa. */
export declare function latin(reading: string): string;
/** A text long enough that typing a keyword for it pays, or that a dictionary has no room for. */
export declare const isPhrase: ({ word }: Word) => boolean;
/** The words as snippets with keywords of their own; a reading made of signs, such as ";ad", stays as it is. */
export declare function asSnippets(words: readonly Word[]): {
    keyword: string;
    name: string;
    text: string;
}[];
