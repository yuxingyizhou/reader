export type LyricLine = { ms: number; text: string; translation?: string };

function parse(value: unknown) {
  const lines = new Map<number, string>();
  if (typeof value !== 'string') return lines;
  const offset = Number(value.match(/^\[offset:([+-]?\d{1,7})\]/im)?.[1] ?? 0);
  for (const row of value.slice(0, 160000).split(/\r?\n/)) {
    if (lines.size >= 3000) break;
    const tags = /\[(\d{1,3}):([0-5]\d)(?:[.:](\d{1,3}))?\]/g;
    const text = row.replace(tags, '').trim().slice(0, 400);
    if (!text) continue;
    if (/^(?:纯音乐|此歌曲为纯音乐|此歌曲为没有填词的纯音乐|instrumental$)/i.test(text)) return new Map<number,string>();
    for (const match of row.matchAll(tags)) {
      const ms =
        (Number(match[1]) * 60 + Number(match[2])) * 1000 + Number((match[3] || '').padEnd(3, '0')) - offset;
      lines.set(Math.max(0, ms), text);
    }
  }
  return lines;
}

export function lyricLines(original: unknown): LyricLine[] {
  return Array.from(parse(original), ([ms,text])=>({ms,text})).sort((a,b)=>a.ms-b.ms);
}

export function currentLyric(lines: LyricLine[], seconds: number) {
  let start = 0,
    end = lines.length;
  while (start < end) {
    const mid = (start + end) >>> 1;
    if (lines[mid].ms <= seconds * 1000) start = mid + 1;
    else end = mid;
  }
  return lines[start - 1] as LyricLine | undefined;
}
