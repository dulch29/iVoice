/**
 * Normalizes Thai dialogue for TTS engines (Edge Neural, Google Translate TTS,
 * Gemini TTS, ElevenLabs, and Browser SpeechSynthesis) so punctuation/abbreviations
 * never trigger letter-by-letter Thai spelling (e.g. "นอก..." -> "นอ-ออ-กอ").
 */

const EARLY_HOURS_THAI: Record<number, string> = {
  1: 'ตีหนึ่ง',
  2: 'ตีสอง',
  3: 'ตีสาม',
  4: 'ตีสี่',
  5: 'ตีห้า',
};

function formatThaiClock(hoursRaw: string, minsRaw: string): string {
  const hours = Number.parseInt(hoursRaw, 10);
  const mins = Number.parseInt(minsRaw, 10);
  if (Number.isNaN(hours) || Number.isNaN(mins) || hours > 23 || mins > 59) {
    return `${hoursRaw} นาฬิกา ${minsRaw} นาที`;
  }
  if (hours === 0 && mins === 0) return 'เที่ยงคืน';
  if (mins === 0 && EARLY_HOURS_THAI[hours]) {
    return EARLY_HOURS_THAI[hours];
  }
  if (mins === 0) {
    return `${hours} นาฬิกา`;
  }
  if (EARLY_HOURS_THAI[hours]) {
    return `${EARLY_HOURS_THAI[hours]} ${mins} นาที`;
  }
  return `${hours} นาฬิกา ${mins} นาที`;
}

export function normalizeThaiForTts(
  raw: string,
  options?: { keepAudioTags?: boolean }
): string {
  const keepAudioTags = Boolean(options?.keepAudioTags);

  let text = raw
    // Strip invisible zero-width / BOM chars that break Thai tokenization
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    // Strip markdown wrappers
    .replace(/\*\*/g, '')
    .replace(/__/g, '')
    .replace(/[`*]/g, '');

  if (!keepAudioTags) {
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

  // 2. Expand common Thai abbreviations & numbers
  text = text
    .replace(/กม\.?\s*(\d+)/g, 'กิโลเมตรที่ $1')
    .replace(/พ\.ศ\.?/g, 'พุทธศักราช ')
    .replace(/ร\.ร\.?/g, 'โรงเรียน')
    .replace(/รพ\./g, 'โรงพยาบาล')
    .replace(/ตร\./g, 'ตำรวจ')
    .replace(/ม\.(\d)/g, 'มัธยม $1')
    .replace(/(\d+)\.(\d+)/g, '$1 จุด $2')
    .replace(/(\d+)\s*%/g, '$1 เปอร์เซ็นต์')
    .replace(/\b404\b/g, 'สี่ศูนย์สี่');

  // 3. Expand English acronyms so Thai voices don't spell them in English or stutter
  text = text
    .replace(/\bGPS\b/gi, 'จีพีเอส')
    .replace(/\bFM\b/gi, 'เอฟเอ็ม')
    .replace(/\bAM\b/gi, 'เอเอ็ม')
    .replace(/\bSMS\b/gi, 'เอสเอ็มเอส')
    .replace(/\bSOS\b/gi, 'เอสโอเอส')
    .replace(/\bCCTV\b/gi, 'กล้องวงจรปิด')
    .replace(/\bWi-?Fi\b/gi, 'ไวไฟ')
    .replace(/\bAI\b/g, 'เอไอ');

  // 4. Prevent Thai abbreviation letter-spelling ("นอก..." / "นอก." -> "นอ-ออ-กอ")
  if (!keepAudioTags) {
    text = text.replace(/\.{2,}|…+/g, ', ');
  } else {
    text = text.replace(/…+/g, ' ... ');
  }

  // Thai never uses a period at the end of a normal word; a period after Thai text triggers acronym spelling
  text = text.replace(/([\u0E00-\u0E7F])\.+/g, '$1 ');

  // 5. Replace glued punctuation/quotes/dashes that break Thai word segmentation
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

/**
 * Splits normalized Thai text for Google Translate TTS (<=160 chars per request)
 * strictly on clause or true Thai word boundaries — never mid-syllable and never
 * leaving a dangling "." on a Thai word.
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
  return chunks;
}
