/**
 * Normalizes Thai dialogue for TTS engines (Edge Neural, Google Translate TTS,
 * Gemini TTS, ElevenLabs, and Browser SpeechSynthesis) so punctuation/abbreviations
 * never trigger letter-by-letter Thai spelling (e.g. "นอก..." -> "นอ-ออ-กอ").
 */

const THAI_DIGITS = [
  'ศูนย์',
  'หนึ่ง',
  'สอง',
  'สาม',
  'สี่',
  'ห้า',
  'หก',
  'เจ็ด',
  'แปด',
  'เก้า',
];

const EARLY_HOURS_THAI: Record<number, string> = {
  1: 'ตีหนึ่ง',
  2: 'ตีสอง',
  3: 'ตีสาม',
  4: 'ตีสี่',
  5: 'ตีห้า',
};

const NIGHT_HOURS_THAI: Record<number, string> = {
  19: 'หนึ่งทุ่ม',
  20: 'สองทุ่ม',
  21: 'สามทุ่ม',
  22: 'สี่ทุ่ม',
  23: 'ห้าทุ่ม',
};

export const ALLOWED_ELEVENLABS_TAGS = new Set([
  'whispers',
  'nervous',
  'gasps',
  'sighs',
  'pauses',
  'scared',
  'quietly',
  'breathes',
  'trembling',
  'laughs',
  'panicked',
  'excited',
  'giggles',
  'chuckles',
  'shouts',
  'gulps',
  'panting',
  'sobs',
  'hesitates',
  'exhales',
]);

const THAI_FINAL_PARTICLES = new Set([
  'นะ',
  'ครับ',
  'ค่ะ',
  'คะ',
  'ป่ะ',
  'วะ',
  'สิ',
  'เหรอ',
  'อ่ะ',
  'เนอะ',
  'ดิ',
  'จ้ะ',
  'ไหม',
  'มั้ย',
]);

function numberToThaiWords(n: number): string {
  if (!Number.isFinite(n) || n < 0 || !Number.isInteger(n)) {
    return String(n);
  }
  if (n < 10) return THAI_DIGITS[n];
  if (n >= 10000) return String(n);

  let out = '';
  let rem = n;

  if (rem >= 1000) {
    const thousands = Math.floor(rem / 1000);
    out += `${THAI_DIGITS[thousands]}พัน`;
    rem %= 1000;
  }
  if (rem >= 100) {
    const hundreds = Math.floor(rem / 100);
    out += `${THAI_DIGITS[hundreds]}ร้อย`;
    rem %= 100;
  }
  if (rem >= 10) {
    const tens = Math.floor(rem / 10);
    if (tens === 1) {
      out += 'สิบ';
    } else if (tens === 2) {
      out += 'ยี่สิบ';
    } else {
      out += `${THAI_DIGITS[tens]}สิบ`;
    }
    rem %= 10;
  }
  if (rem > 0) {
    if (rem === 1 && n > 10) {
      out += 'เอ็ด';
    } else {
      out += THAI_DIGITS[rem];
    }
  }
  return out;
}

function digitsToThaiSequence(digits: string): string {
  return digits
    .split('')
    .map((d) => THAI_DIGITS[Number.parseInt(d, 10)] ?? d)
    .join('');
}

function formatThaiClock(hoursRaw: string, minsRaw: string): string {
  const hours = Number.parseInt(hoursRaw, 10);
  const mins = Number.parseInt(minsRaw, 10);
  if (Number.isNaN(hours) || Number.isNaN(mins) || hours > 23 || mins > 59) {
    return `${hoursRaw} นาฬิกา ${minsRaw} นาที`;
  }

  const minsWord = mins > 0 ? numberToThaiWords(mins) : '';

  if (hours === 0) {
    return mins === 0 ? 'เที่ยงคืน' : `เที่ยงคืน${minsWord}นาที`;
  }
  if (EARLY_HOURS_THAI[hours]) {
    return mins === 0
      ? EARLY_HOURS_THAI[hours]
      : `${EARLY_HOURS_THAI[hours]}${minsWord}นาที`;
  }
  if (hours === 12) {
    return mins === 0 ? 'เที่ยงตรง' : `เที่ยง${minsWord}นาที`;
  }
  if (NIGHT_HOURS_THAI[hours]) {
    return mins === 0
      ? NIGHT_HOURS_THAI[hours]
      : `${NIGHT_HOURS_THAI[hours]}${minsWord}`;
  }

  const hoursWord = numberToThaiWords(hours);
  return mins === 0
    ? `${hoursWord} นาฬิกา`
    : `${hoursWord} นาฬิกา ${minsWord} นาที`;
}

export interface NormalizeThaiOptions {
  keepAudioTags?: boolean;
  keepEllipsis?: boolean;
}

export function normalizeThaiForTts(
  raw: string,
  options?: NormalizeThaiOptions
): string {
  const keepAudioTags = Boolean(options?.keepAudioTags);
  const preserveEllipsis = Boolean(options?.keepAudioTags || options?.keepEllipsis);

  let text = raw
    // Strip invisible zero-width / BOM chars that break Thai tokenization
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    // Strip markdown wrappers
    .replace(/\*\*/g, '')
    .replace(/__/g, '')
    .replace(/[`*]/g, '');

  // Handle bracketed tags: allowlist ElevenLabs acting tags when keepAudioTags is true; strip all others
  if (keepAudioTags) {
    text = text.replace(/\[([^\]]+)\]/g, (_, inner: string) => {
      const normalized = inner.trim().toLowerCase();
      return ALLOWED_ELEVENLABS_TAGS.has(normalized) ? ` [${normalized}] ` : ' ';
    });
  } else {
    text = text.replace(/\[[^\]]+\]/g, ' ');
  }

  // 1. Expand Thai clock times before touching colons or periods
  text = text.replace(
    /\b(\d{1,2}):(\d{2})\s*น\.?/g,
    (_, h: string, m: string) => formatThaiClock(h, m)
  );
  text = text.replace(/\b(\d{1,2}):(\d{2})\b/g, (_, h: string, m: string) =>
    formatThaiClock(h, m)
  );

  // 2. Expand common Thai abbreviations (compound units BEFORE single-letter ones!)
  text = text
    .replace(/รปภ\./g, 'รอปอพอ')
    .replace(/ตร\.ม\.\s*/g, 'ตารางเมตร ')
    .replace(/ซม\.\s*/g, 'เซนติเมตร ')
    .replace(/ชม\.\s*/g, 'ชั่วโมง ')
    .replace(/กม\.?\s*(\d+)/g, 'กิโลเมตรที่ $1')
    .replace(/กม\./g, 'กิโลเมตร')
    .replace(/(\d+)\s*น\.(?!\S*[\u0E00-\u0E7F])/g, '$1 นาฬิกา')
    .replace(/(\d+)\s*น\./g, '$1 นาฬิกา')
    .replace(/พ\.ศ\.?/g, 'พุทธศักราช ')
    .replace(/ร\.ร\.?/g, 'โรงเรียน')
    .replace(/รพ\./g, 'โรงพยาบาล')
    .replace(/ตร\./g, 'ตำรวจ')
    .replace(/(?<![\u0E00-\u0E7F.])ซ\.\s*/g, 'ซอย ')
    .replace(/(?<![\u0E00-\u0E7F.])ถ\.\s*/g, 'ถนน ')
    .replace(/(?<![\u0E00-\u0E7F.])ม\.(\d+)/g, 'มัธยม $1');

  // 3. Expand episode numerals, ranges, decimals, percentages, and general small numbers
  text = text
    .replace(/\b904\b/g, 'เก้าศูนย์สี่')
    .replace(/\b404\b/g, 'สี่ศูนย์สี่')
    .replace(/(\d+)\s*-\s*(\d+)/g, (_, a: string, b: string) => {
      const na = Number.parseInt(a, 10);
      const nb = Number.parseInt(b, 10);
      const wa = na <= 999 ? numberToThaiWords(na) : a;
      const wb = nb <= 999 ? numberToThaiWords(nb) : b;
      return `${wa} ถึง ${wb}`;
    })
    .replace(/(\d+)\.(\d+)/g, (_, intPart: string, fracPart: string) => {
      const n = Number.parseInt(intPart, 10);
      const intWord = n <= 999 ? numberToThaiWords(n) : intPart;
      const fracWord = digitsToThaiSequence(fracPart);
      return `${intWord}จุด${fracWord}`;
    })
    .replace(/(\d+)\s*%/g, (_, num: string) => {
      const n = Number.parseInt(num, 10);
      return `${n <= 999 ? numberToThaiWords(n) : num} เปอร์เซ็นต์`;
    })
    .replace(/\b(\d{1,3})\b/g, (_, num: string) => {
      const n = Number.parseInt(num, 10);
      return numberToThaiWords(n);
    });

  // 4. Expand English acronyms with padded spaces so Thai voices read them cleanly
  text = text
    .replace(/\bGPS\b/gi, ' จีพีเอส ')
    .replace(/\bLINE\b/gi, ' ไลน์ ')
    .replace(/\bLED\b/gi, ' แอลอีดี ')
    .replace(/\bCCTV\b/gi, ' กล้องวงจรปิด ')
    .replace(/\bVHS\b/gi, ' วีเอชเอส ')
    .replace(/\bFM\b/gi, ' เอฟเอ็ม ')
    .replace(/\bAM\b/gi, ' เอเอ็ม ')
    .replace(/\bSMS\b/gi, ' เอสเอ็มเอส ')
    .replace(/\bSOS\b/gi, ' เอสโอเอส ')
    .replace(/\bWi-?Fi\b/gi, ' ไวไฟ ')
    .replace(/\bAI\b/g, ' เอไอ ');

  // 5. Prevent Thai abbreviation letter-spelling ("นอก." -> "นอ-ออ-กอ") while preserving ... when requested
  const ELLIPSIS_TOKEN = '\uE000';
  if (preserveEllipsis) {
    text = text.replace(/\.{2,}|…+/g, ELLIPSIS_TOKEN);
    // Strip stray single periods after Thai letters (leaving ELLIPSIS_TOKEN intact!)
    text = text.replace(/([\u0E00-\u0E7F])\./g, '$1 ');
    text = text.replace(new RegExp(ELLIPSIS_TOKEN, 'g'), '...');
  } else {
    text = text.replace(/\.{2,}|…+/g, ', ');
    text = text.replace(/([\u0E00-\u0E7F])\.+/g, '$1 ');
  }

  // 6. Replace glued punctuation/quotes/dashes that break Thai word segmentation
  text = text
    .replace(/[—–]/g, ', ')
    .replace(/[“”‘’"'()\[\]{}<>&/\\•·]/g, (ch) =>
      keepAudioTags && (ch === '[' || ch === ']') ? ch : ' '
    )
    // Ensure a space after Thai repetition mark ๆ when glued to a following Thai character
    .replace(/ๆ(?=[\u0E00-\u0E7F])/g, 'ๆ ')
    // Collapse repeated commas and spaces
    .replace(/\s*,\s*(?:,\s*)+/g, ', ')
    .replace(/\s+/g, ' ')
    .replace(/^[,\s]+|[,\s]+$/g, '')
    .trim();

  return text;
}

function segmentThaiWords(text: string): string[] {
  if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
    const segmenter = new Intl.Segmenter('th', { granularity: 'word' });
    return Array.from(segmenter.segment(text), (item) => item.segment);
  }
  return text.split(/(\s+)/).filter(Boolean);
}

function isTinyOrphanChunk(chunk: string): boolean {
  const trimmed = chunk.trim();
  if (!trimmed) return true;
  if (THAI_FINAL_PARTICLES.has(trimmed)) return true;
  return trimmed.length <= 4;
}

/**
 * Splits normalized Thai text for Google Translate TTS (<=160 chars per request)
 * strictly on clause or true Thai word boundaries — never mid-syllable, never
 * leaving a dangling "." on a Thai word, and never orphaning final particles.
 */
export function splitThaiForGtts(raw: string, maxLen = 160): string[] {
  const cleaned = normalizeThaiForTts(raw);
  if (!cleaned) return [];
  if (cleaned.length <= maxLen) return [cleaned];

  const clauses = cleaned.split(/(?<=[,!?])\s+/).filter(Boolean);
  const chunks: string[] = [];
  let current = '';

  const flush = () => {
    const trimmed = current.replace(/^[,\s]+|[,\s]+$/g, '').trim();
    if (trimmed) chunks.push(trimmed);
    current = '';
  };

  for (const clause of clauses) {
    const candidate = current ? `${current} ${clause}` : clause;
    if (candidate.length <= maxLen) {
      current = candidate;
      continue;
    }

    flush();

    if (clause.length <= maxLen) {
      current = clause;
      continue;
    }

    // Split long unspaced Thai clause strictly on Thai word boundaries
    const words = segmentThaiWords(clause);
    let wordBuf = '';
    for (const word of words) {
      if ((wordBuf + word).length > maxLen && wordBuf.trim()) {
        chunks.push(wordBuf.trim());
        wordBuf = word.trimStart();
      } else {
        wordBuf += word;
      }
    }
    if (wordBuf.trim()) {
      current = wordBuf.trim();
    }
  }

  flush();

  // Rebalance tiny orphaned chunks (e.g. trailing final particles like "นะ", "ครับ", "ค่ะ")
  for (let i = chunks.length - 1; i > 0; i--) {
    if (!isTinyOrphanChunk(chunks[i])) continue;
    const prev = chunks[i - 1];
    const curr = chunks[i];
    const combined = `${prev} ${curr}`;
    if (combined.length <= maxLen) {
      chunks[i - 1] = combined;
      chunks.splice(i, 1);
    } else {
      // Shift the last word(s) from prev into curr so curr is a meaningful phrase
      const prevWords = segmentThaiWords(prev);
      if (prevWords.length > 1) {
        let moved = '';
        while (prevWords.length > 1 && (moved.trim().length < 6 || isTinyOrphanChunk(`${moved}${curr}`))) {
          moved = `${prevWords.pop() ?? ''}${moved}`;
        }
        const nextPrev = prevWords.join('').trim();
        const nextCurr = `${moved.trim()} ${curr}`.trim();
        if (nextPrev && nextCurr.length <= maxLen) {
          chunks[i - 1] = nextPrev;
          chunks[i] = nextCurr;
        }
      }
    }
  }

  return chunks;
}
