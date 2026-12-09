import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const RULES_PATH = join(process.cwd(), 'docs', 'STORY_DESIGN_RULES.md');
const START_MARKER = '<!-- AI_RULES_START -->';
const END_MARKER = '<!-- AI_RULES_END -->';

const FALLBACK_AI_RULES = `กติกากลางการออกแบบและคุมเนื้อเรื่อง (Story Design Rules — Project iVoice):
1. เป้าหมายและเส้นตาย: รักษาเป้าหมายหลักของตอนและแรงกดดันของเวลาให้ชัดทุกเทิร์น ห้ามปล่อยเรื่องไหลออกนอกประเด็น
2. อิสระในกรอบที่สมจริง (Bounded Freedom): เปิดรับการกระทำนอกกรอบของผู้เล่นและจำลองผลลัพธ์จริงที่มีราคา ภายใต้กรอบความสามารถมนุษย์และของที่มีจริงในฉาก
3. กรอบพื้นที่ (Containment): หากผู้เล่นพยายามฝ่าหนีก่อนแก้ปม ให้ใช้เงื่อนไขจริงของฉากขวางหรือเปิดทางหนีที่มีความเสี่ยงสูงซึ่งยังเชื่อมเข้ากับไคลแมกซ์หรือฉากจบ
4. กันการลัดจบ (Anti-Godmoding): ห้ามยอมรับคำสั่งที่อ้างผลลัพธ์สำเร็จลอยๆ โดยไม่มีหลักฐานหรือการกระทำจริง
5. คุมโทนตามธีม (Classic Horror / Psychological Horror / Mystery / Social Thriller / Panic Chaos) ให้สม่ำเสมอตลอดเรื่อง`;

let cachedRules: string | null = null;

/**
 * Loads the canonical AI Game Master & Episode Generator rules directly from
 * `docs/STORY_DESIGN_RULES.md` (between AI_RULES_START / AI_RULES_END markers),
 * caching once per server process so human authors and AI share one source of truth.
 */
export function getStoryDesignRulesPrompt(): string {
  if (cachedRules !== null) {
    return cachedRules;
  }

  try {
    const raw = readFileSync(RULES_PATH, 'utf8');
    const startIdx = raw.indexOf(START_MARKER);
    const endIdx = raw.indexOf(END_MARKER);
    if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
      const extracted = raw
        .slice(startIdx + START_MARKER.length, endIdx)
        .trim();
      if (extracted.length > 0) {
        cachedRules = extracted;
        return cachedRules;
      }
    }
  } catch (error) {
    console.warn(
      '[iVoice StoryRules] Could not read docs/STORY_DESIGN_RULES.md, using fallback:',
      error
    );
  }

  cachedRules = FALLBACK_AI_RULES;
  return cachedRules;
}
