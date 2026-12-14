import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { z } from 'zod';
import { getGeminiKeyCount, runWithGeminiKeyFailover } from './gemini-keys';

const RECAP_TIMEOUT_MS = 15_000;

export const StoryRecapHighlightSchema = z.object({
  moment: z.string().min(1).max(240),
  actor: z.string().min(1).max(48).optional(),
});

export const StoryRecapSchema = z.object({
  headline: z.string().min(1).max(140),
  logline: z.string().min(1).max(280),
  narrativeRecap: z.string().min(1).max(1200),
  highlights: z.array(StoryRecapHighlightSchema).min(1).max(5),
  mvpTag: z.string().min(1).max(80),
  shareText: z.string().min(1).max(1800),
  mode: z.enum(['gemini', 'demo']),
});

export type StoryRecap = z.infer<typeof StoryRecapSchema>;

const GeminiRecapPayloadSchema = z.object({
  headline: z.string().min(1).max(140),
  logline: z.string().min(1).max(280),
  narrativeRecap: z.string().min(1).max(1200),
  highlights: z.array(StoryRecapHighlightSchema).min(1).max(5),
  mvpTag: z.string().min(1).max(80),
  shareText: z.string().min(1).max(1800).optional(),
});

const RECAP_RESPONSE_JSON_SCHEMA = z.toJSONSchema(GeminiRecapPayloadSchema);

export const StoryRecapInputSchema = z.object({
  storyId: z.string().max(80).optional(),
  storyTitle: z.string().min(1).max(140),
  clockTime: z.string().max(24).optional(),
  endingId: z.string().max(80).optional(),
  endingTitle: z.string().max(160).optional(),
  endingSummary: z.string().max(800).optional(),
  cluesCount: z.number().int().min(0).max(100).optional(),
  peakTension: z.number().min(0).max(100).optional(),
  players: z
    .array(
      z.object({
        name: z.string().min(1).max(40),
        isHost: z.boolean().optional(),
      })
    )
    .max(8)
    .optional(),
  revealedRoles: z
    .array(
      z.object({
        name: z.string().min(1).max(40),
        roleId: z.enum(['survivor', 'saboteur']),
        roleTitle: z.string().min(1).max(80),
      })
    )
    .max(8)
    .optional(),
  voteVerdict: z
    .object({
      caughtSaboteur: z.boolean(),
      summary: z.string().max(400),
    })
    .nullable()
    .optional(),
  actionTimeline: z
    .array(
      z.object({
        turnVersion: z.number().int().min(0),
        clockTime: z.string().max(24),
        actions: z
          .array(
            z.object({
              playerName: z.string().min(1).max(40),
              text: z.string().min(1).max(300),
            })
          )
          .max(8),
      })
    )
    .max(30)
    .optional(),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'director']),
        summary: z.string().min(1).max(600),
      })
    )
    .max(40)
    .optional(),
  locationLabels: z.array(z.string().min(1).max(100)).max(20).optional(),
});

export type StoryRecapInput = z.infer<typeof StoryRecapInputSchema>;

function stripMarkdownFences(rawText: string): string {
  const trimmed = rawText.trim();
  const fenced = /^```(?:json)?\s*\r?\n?([\s\S]*?)\r?\n?```$/i.exec(trimmed);
  if (fenced) return fenced[1].trim();
  const start = trimmed.indexOf('{');
  const end = trimmed.lastIndexOf('}');
  if (start >= 0 && end > start) {
    return trimmed.slice(start, end + 1);
  }
  return trimmed;
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`${label} timed out after ${ms}ms`));
    }, ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

function cleanSnippet(text: string, maxLen = 140): string {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (normalized.length <= maxLen) return normalized;
  return `${normalized.slice(0, maxLen - 1).trimEnd()}…`;
}

export function formatRecapShareText(
  recap: Pick<
    StoryRecap,
    'headline' | 'logline' | 'highlights' | 'mvpTag'
  >,
  input: StoryRecapInput
): string {
  const lines: string[] = [
    `🎬 ${recap.headline}`,
    `เรื่อง: ${input.storyTitle}${input.endingTitle ? ` — ${input.endingTitle}` : ''}`,
    recap.logline,
  ];

  if (recap.highlights.length > 0) {
    lines.push('');
    lines.push('ฉากพีครอบนี้:');
    for (const item of recap.highlights.slice(0, 3)) {
      lines.push(
        item.actor
          ? `• [${item.actor}] ${item.moment}`
          : `• ${item.moment}`
      );
    }
  }

  lines.push('');
  lines.push(`🏆 MVP: ${recap.mvpTag}`);

  const stats: string[] = [];
  if (input.clockTime) stats.push(`เวลาจบ ${input.clockTime} น.`);
  if (typeof input.cluesCount === 'number') stats.push(`เบาะแส ${input.cluesCount} ชิ้น`);
  if (typeof input.peakTension === 'number') {
    stats.push(`ความตึงเครียดสูงสุด ${Math.round(input.peakTension)}%`);
  }
  if (stats.length > 0) {
    lines.push(stats.join(' · '));
  }
  lines.push('#iVoice #HamsterHub');

  return lines.join('\n').slice(0, 1800);
}

function buildFallbackMvpTag(input: StoryRecapInput): string {
  const saboteur = input.revealedRoles?.find((r) => r.roleId === 'saboteur');
  if (saboteur && input.voteVerdict) {
    if (input.voteVerdict.caughtSaboteur) {
      const hero =
        input.revealedRoles?.find((r) => r.roleId !== 'saboteur')?.name ??
        input.players?.[0]?.name;
      return hero ? `${hero} · มือปราบหนอนบ่อนไส้` : 'ทีมสายสืบจับหนอนสำเร็จ';
    }
    return `${saboteur.name} · จอมบงการเงาที่ลอยนวล`;
  }

  if (input.actionTimeline && input.actionTimeline.length > 0) {
    const counts = new Map<string, number>();
    for (const entry of input.actionTimeline) {
      for (const act of entry.actions) {
        counts.set(act.playerName, (counts.get(act.playerName) ?? 0) + 1);
      }
    }
    let topName = '';
    let topCount = 0;
    for (const [name, count] of counts.entries()) {
      if (count > topCount) {
        topName = name;
        topCount = count;
      }
    }
    if (topName) {
      return `${topName} · ตัวเดินเรื่องประจำรอบ`;
    }
  }

  const clues = input.cluesCount ?? 0;
  const tension = input.peakTension ?? 0;
  if (clues >= 4) return 'นักสืบตาไว · เก็บเบาะแสไม่พลาด';
  if (tension >= 85) return 'หัวใจเหล็ก · รอดผ่านขีดแดง';
  if (input.players && input.players.length > 1) {
    return `แก๊ง ${input.players.length} คน · ร่วมชะตากรรมคืนเดือด`;
  }
  return 'ผู้รอดชีวิตสายลุย · ปิดเทปคืนนี้';
}

export function buildDemoStoryRecap(input: StoryRecapInput): StoryRecap {
  const endingLabel = input.endingTitle?.trim() || 'บทสรุปปริศนา';
  const clockLabel = input.clockTime?.trim() ? `ก่อน ${input.clockTime.trim()} น.` : 'กลางดึกคืนนั้น';
  const castLine =
    input.players && input.players.length > 1
      ? `ทีม ${input.players.map((p) => p.name).join(', ')}`
      : input.players?.[0]?.name
        ? `${input.players[0].name}`
        : 'คุณ';

  const headline = `${input.storyTitle}: ${cleanSnippet(endingLabel, 64)}`;
  const logline = input.endingSummary?.trim()
    ? cleanSnippet(input.endingSummary.trim(), 220)
    : `บันทึกเหตุการณ์ของ${castLine}ใน "${input.storyTitle}" ที่ปิดม่านลง${clockLabel}ด้วยฉากจบ ${endingLabel}`;

  const highlights: Array<{ moment: string; actor?: string }> = [];

  if (input.actionTimeline && input.actionTimeline.length > 0) {
    const sampled =
      input.actionTimeline.length <= 3
        ? input.actionTimeline
        : [
            input.actionTimeline[0],
            input.actionTimeline[Math.floor(input.actionTimeline.length / 2)],
            input.actionTimeline[input.actionTimeline.length - 1],
          ];
    for (const entry of sampled) {
      const firstAction = entry.actions[0];
      if (!firstAction) continue;
      highlights.push({
        actor: firstAction.playerName,
        moment: cleanSnippet(
          `(${entry.clockTime} น.) ตัดสินใจ "${firstAction.text}"`,
          200
        ),
      });
    }
  } else if (input.history && input.history.length > 0) {
    const userTurns = input.history.filter((h) => h.role === 'user');
    const directorTurns = input.history.filter((h) => h.role === 'director');
    if (userTurns[0]) {
      highlights.push({
        actor: input.players?.[0]?.name || 'ผู้เล่น',
        moment: cleanSnippet(`เปิดเกมด้วยการเลือก "${userTurns[0].summary}"`, 200),
      });
    }
    if (directorTurns.length > 1) {
      const mid = directorTurns[Math.floor(directorTurns.length / 2)];
      highlights.push({
        moment: cleanSnippet(mid.summary, 200),
      });
    }
    if (userTurns.length > 1) {
      const lastUser = userTurns[userTurns.length - 1];
      highlights.push({
        actor: input.players?.[0]?.name || 'ผู้เล่น',
        moment: cleanSnippet(`จังหวะชี้ชะตาท้ายเรื่อง: "${lastUser.summary}"`, 200),
      });
    }
  }

  if (input.locationLabels && input.locationLabels.length > 0 && highlights.length < 3) {
    const uniqueLocations = Array.from(new Set(input.locationLabels.map((l) => l.trim()).filter(Boolean)));
    if (uniqueLocations.length > 0) {
      highlights.push({
        moment: cleanSnippet(`เส้นทางสำรวจ: ${uniqueLocations.slice(0, 5).join(' → ')}`, 200),
      });
    }
  }

  if (input.voteVerdict && highlights.length < 4) {
    highlights.push({
      moment: cleanSnippet(
        `${input.voteVerdict.caughtSaboteur ? 'ผลโหวตจับหนอนสำเร็จ' : 'หนอนบ่อนไส้รอดการโหวต'}: ${input.voteVerdict.summary}`,
        200
      ),
    });
  }

  if (highlights.length === 0) {
    highlights.push({
      moment: cleanSnippet(
        input.endingSummary?.trim() ||
          `ปิดฉาก "${input.storyTitle}" ด้วยฉากจบ ${endingLabel}`,
        200
      ),
    });
  }

  const narrativeParts: string[] = [];
  narrativeParts.push(
    `คืนนั้นใน "${input.storyTitle}" ${castLine}ต้องฝ่าสถานการณ์ที่ความตึงเครียดพุ่งแตะ ${Math.round(input.peakTension ?? 65)}%` +
      (typeof input.cluesCount === 'number'
        ? ` พร้อมไล่เก็บเบาะแสได้ทั้งหมด ${input.cluesCount} ชิ้น`
        : '') +
      '.'
  );

  if (input.locationLabels && input.locationLabels.length > 0) {
    const uniqueLocations = Array.from(new Set(input.locationLabels.filter(Boolean))).slice(0, 4);
    narrativeParts.push(`เรื่องราวไล่เรียงผ่านจุดสำคัญตั้งแต่ ${uniqueLocations.join(', ')} ท่ามกลางแรงกดดันที่บีบเข้ามาทุกนาที.`);
  }

  const saboteur = input.revealedRoles?.find((r) => r.roleId === 'saboteur');
  if (saboteur) {
    narrativeParts.push(
      `เบื้องหลังความระแวงในกลุ่มคือ "${saboteur.name}" (${saboteur.roleTitle})` +
        (input.voteVerdict
          ? input.voteVerdict.caughtSaboteur
            ? ' แต่สุดท้ายก็ถูกเพื่อนๆ จับพิรุธได้ทันเวลา.'
            : ' ที่ปั่นสถานการณ์จนรอดพ้นสายตาเพื่อนไปได้.'
          : '.')
    );
  }

  narrativeParts.push(
    input.endingSummary?.trim()
      ? `ท้ายที่สุดเหตุการณ์ปิดม่าน${clockLabel}ด้วยฉากจบ "${endingLabel}" — ${cleanSnippet(input.endingSummary.trim(), 280)}`
      : `ท้ายที่สุดเทปม้วนนี้ปิดลง${clockLabel}ด้วยฉากจบ "${endingLabel}".`
  );

  const mvpTag = buildFallbackMvpTag(input);
  const core = {
    headline,
    logline,
    narrativeRecap: cleanSnippet(narrativeParts.join(' '), 1150),
    highlights: highlights.slice(0, 5),
    mvpTag,
  };

  return StoryRecapSchema.parse({
    ...core,
    shareText: formatRecapShareText(core, input),
    mode: 'demo',
  });
}

function buildRecapPrompt(input: StoryRecapInput): string {
  const lines: string[] = [
    `ชื่อตอน: ${input.storyTitle}`,
    `ฉากจบที่ได้: ${input.endingTitle || 'ไม่ระบุ'}${input.endingId ? ` (${input.endingId})` : ''}`,
  ];
  if (input.clockTime) lines.push(`เวลาจบ: ${input.clockTime} น.`);
  if (typeof input.cluesCount === 'number') lines.push(`จำนวนเบาะแสที่พบ: ${input.cluesCount} ชิ้น`);
  if (typeof input.peakTension === 'number') lines.push(`ความตึงเครียดสูงสุด: ${Math.round(input.peakTension)}%`);
  if (input.endingSummary) lines.push(`สรุปฉากจบ: ${input.endingSummary}`);
  if (input.players && input.players.length > 0) {
    lines.push(`ผู้เล่น: ${input.players.map((p) => p.name).join(', ')}`);
  }
  if (input.revealedRoles && input.revealedRoles.length > 0) {
    lines.push(
      `บทบาทลับที่เฉลย: ${input.revealedRoles.map((r) => `${r.name}=${r.roleTitle} (${r.roleId})`).join(', ')}`
    );
  }
  if (input.voteVerdict) {
    lines.push(
      `ผลโหวตจับหนอน: ${input.voteVerdict.caughtSaboteur ? 'จับได้' : 'หนอนรอด'} — ${input.voteVerdict.summary}`
    );
  }
  if (input.locationLabels && input.locationLabels.length > 0) {
    lines.push(`สถานที่ที่ไป: ${input.locationLabels.join(' -> ')}`);
  }
  if (input.actionTimeline && input.actionTimeline.length > 0) {
    const timelineStr = input.actionTimeline
      .slice(-10)
      .map(
        (t) =>
          `[${t.clockTime}] ${t.actions.map((a) => `${a.playerName}: ${a.text.slice(0, 90)}`).join(' | ')}`
      )
      .join('\n');
    lines.push(`ไทม์ไลน์การกระทำ:\n${timelineStr}`);
  } else if (input.history && input.history.length > 0) {
    const historyStr = input.history
      .slice(-12)
      .map((h) => `${h.role === 'user' ? 'ผู้เล่น' : 'ฉาก'}: ${h.summary.slice(0, 180)}`)
      .join('\n');
    lines.push(`บันทึกเหตุการณ์:\n${historyStr}`);
  }

  return lines.join('\n');
}

function buildRecapThinkingConfig(modelName: string) {
  if (/gemini-3/i.test(modelName)) {
    return { thinkingLevel: ThinkingLevel.MINIMAL };
  }
  if (/gemini-2\.5/i.test(modelName)) {
    return { thinkingBudget: 0 };
  }
  return undefined;
}

export async function generateStoryRecap(
  rawInput: StoryRecapInput
): Promise<StoryRecap> {
  const input = StoryRecapInputSchema.parse(rawInput);

  if (getGeminiKeyCount() === 0) {
    return buildDemoStoryRecap(input);
  }

  const systemInstruction = `คุณคือนักเขียนคำโปรยและบทสรุปหนังภาษาไทยสไตล์ Netflix / Podcast สยองขวัญ-สืบสวน-ปั่นประสาท ของเกม iVoice
หน้าที่: สรุปรอบการเล่นที่ผ่านมาให้กลายเป็น "บทหนัง / เรื่องย่อรอบนี้" ที่อ่านสนุก กระชับ ชวนแชร์ต่อให้เพื่อนใน Discord หรือ LINE
กติกา:
- เขียนภาษาไทยที่เป็นธรรมชาติ มีจังหวะเล่าเรื่องสนุก น่าติดตาม ห้ามแต่งเหตุการณ์หรือชื่อผู้เล่นที่ไม่ปรากฏในข้อมูล
- headline: ชื่อตอน/พาดหัวสไตล์หนัง (สั้น จำง่าย ไม่เกิน 80 ตัวอักษร)
- logline: คำโปรย 1–2 ประโยคที่ดึงความพีคของรอบนี้
- narrativeRecap: เรื่องย่อ 1 ย่อหน้ากระชับ (3–5 ประโยค) เล่าตั้งต้น → จุดพลิก → ฉากจบ
- highlights: 2–4 ฉากพีคหรือการตัดสินใจสุดปั่น/สุดเฉียบในรอบนี้ (ใส่ actor เป็นชื่อผู้เล่นถ้ามี)
- mvpTag: ฉายา MVP สั้นๆ สนุกๆ (เช่น "มินท์ · นักสืบตาไว" หรือ "ปอนด์ · หนอนหน้าตาย")
- shareText: ข้อความพร้อมก็อปวางลง Discord/LINE (ไม่เกิน 10 บรรทัด, ปิดท้ายด้วย #iVoice)
ตอบเป็น JSON ตาม schema เท่านั้น`;

  try {
    const parsed = await runWithGeminiKeyFailover(async (apiKey) => {
      const ai = new GoogleGenAI({ apiKey });
      const model =
        process.env.IVOICE_RECAP_MODEL?.trim() ||
        process.env.IVOICE_LLM_MODEL?.trim() ||
        'gemini-3.5-flash-lite';
      const thinkingConfig = buildRecapThinkingConfig(model);
      const response = await withTimeout(
        ai.models.generateContent({
          model,
          contents: buildRecapPrompt(input),
          config: {
            systemInstruction,
            responseMimeType: 'application/json',
            responseJsonSchema: RECAP_RESPONSE_JSON_SCHEMA,
            temperature: 0.75,
            maxOutputTokens: 1024,
            ...(thinkingConfig ? { thinkingConfig } : {}),
          },
        }),
        RECAP_TIMEOUT_MS,
        'Gemini Story Recap generateContent'
      );

      const rawText = response.text?.trim();
      if (!rawText) {
        throw new Error('Empty Story Recap response');
      }

      const json = JSON.parse(stripMarkdownFences(rawText));
      return GeminiRecapPayloadSchema.parse(json);
    });

    const shareText =
      parsed.shareText?.trim() ||
      formatRecapShareText(parsed, input);

    return StoryRecapSchema.parse({
      headline: parsed.headline.trim(),
      logline: parsed.logline.trim(),
      narrativeRecap: parsed.narrativeRecap.trim(),
      highlights: parsed.highlights.map((h) => ({
        moment: h.moment.trim(),
        ...(h.actor?.trim() ? { actor: h.actor.trim() } : {}),
      })),
      mvpTag: parsed.mvpTag.trim(),
      shareText,
      mode: 'gemini',
    });
  } catch (error) {
    console.warn('[iVoice Recap] Gemini recap failed, using deterministic fallback:', error);
    return buildDemoStoryRecap(input);
  }
}
