/** The text of a reply as it should sound: no formatting signs, addresses or tables. */
export function speakable(text: string): string {
  const lines = text
    .replace(/```[\s\S]*?(```|$)/g, '')
    .split('\n')
    .filter((line) => !/^\s*\|/.test(line))
    .map((line) =>
      line
        .replace(/^\s*(#{1,6}|>|[-*+]|\d+[.)])\s+/, '')
        .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
        .replace(/https?:\/\/\S+/g, '')
        .replace(/(\*\*|__|~~|`)/g, '')
        .replace(/(^|\W)[*_](\S[^*_]*\S|\S)[*_](?=\W|$)/g, '$1$2')
        // Pictures have no sound.
        .replace(/\p{Extended_Pictographic}\uFE0F?\s?/gu, '')
        .trim(),
    )
    .filter((line) => line !== '' && !/^[-*_]{3,}$/.test(line));
  return lines.map((line) => (/[.!?:;,]$/.test(line) ? line : `${line}.`)).join(' ');
}
