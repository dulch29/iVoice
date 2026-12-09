import { Compiler } from 'inkjs/full';
import { Story } from 'inkjs/engine/Story';
import { CLUBROOM_404_INK_SOURCE } from '@/stories/clubroom-404.ink';
import type { StoryChoice } from '@/stories/types';

let compiledJsonCache: string | null = null;

function getCompiledStoryJson(): string {
  if (!compiledJsonCache) {
    const compiler = new Compiler(CLUBROOM_404_INK_SOURCE);
    const story = compiler.Compile();
    const json = story.ToJson();
    if (!json) {
      throw new Error('Failed to compile Ink story to JSON');
    }
    compiledJsonCache = json;
  }
  return compiledJsonCache;
}

function createStoryInstance(inkStateJson?: string): Story {
  const story = new Story(getCompiledStoryJson());
  if (inkStateJson) {
    story.state.LoadJson(inkStateJson);
  } else {
    // Advance through opening beat so choices for Beat 1 are active
    while (story.canContinue) {
      story.Continue();
    }
  }
  return story;
}

export interface InkAdvanceResult {
  inkStateJson: string;
  beat: number;
  clockTime: string;
  tension: number;
  trust: {
    mint: number;
    knight: number;
  };
  newClues: string[];
  canonSummary: string;
  choices: StoryChoice[];
  ended: boolean;
  endingId?: string;
  endingTitle?: string;
  endingSummary?: string;
}

function matchChoiceIndexFromText(
  choices: { text: string; index: number }[],
  playerInput: string
): number {
  if (choices.length === 0) return 0;
  const normalized = playerInput.trim().toLowerCase();
  if (!normalized) return 0;

  const exact = choices.findIndex(
    (c) => c.text.trim().toLowerCase() === normalized
  );
  if (exact >= 0) return exact;

  // Dynamic match: score each choice by shared domain keywords present in both playerInput and choice.text
  const domainTokens = [
    'ประตู',
    'ลูกบิด',
    'หยุด',
    'ปิด',
    'เครื่องอัด',
    'เทป',
    'ไนท์',
    'จี้ถาม',
    'ถาม',
    'ลิ้นชัก',
    'ค้น',
    'รปภ',
    'โทร',
    'มือถือ',
    'ไฟฉาย',
    'มิ้นต์',
    'หลบ',
    'ตู้',
    'กรอ',
    'ย้อน',
    'อัดเสียง',
    'ป้ายชื่อ',
    'ขอโทษ',
    'กระชาก',
    'หนี',
    'ท้ายม้วน',
  ];

  let bestIdx = -1;
  let bestScore = 0;
  for (let i = 0; i < choices.length; i++) {
    const choiceText = choices[i].text.toLowerCase();
    let score = 0;
    for (const token of domainTokens) {
      if (normalized.includes(token) && choiceText.includes(token)) {
        score += token.length;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }
  if (bestIdx >= 0) return bestIdx;

  // Fallback keyword groups (no shadowed keywords across rows)
  const keywordGroups: string[][] = [
    ['ประตู', 'ลูกบิด', 'หน้าต่าง', 'ป้าย', 'ขอโทษ', 'ไฟฉาย'],
    ['หยุด', 'ปิด', 'ค้น', 'ลิ้นชัก', 'หลบ', 'ตู้', 'มิ้นต์', 'หนี'],
    ['ไนท์', 'ถาม', 'จี้', 'โทร', 'รปภ', 'กรอ', 'ย้อน', 'อัด'],
  ];

  for (let i = 0; i < choices.length && i < keywordGroups.length; i++) {
    if (keywordGroups[i].some((kw) => normalized.includes(kw))) {
      return i;
    }
  }

  return 0;
}

export function getCurrentInkChoices(inkStateJson?: string): string[] {
  const story = createStoryInstance(inkStateJson);
  return story.currentChoices.map((c) => c.text);
}

export function advanceInkStory(
  inkStateJson: string | undefined,
  playerInput: string,
  explicitChoiceIndex?: number
): InkAdvanceResult {
  const story = createStoryInstance(inkStateJson);

  const currentChoices = story.currentChoices;
  if (currentChoices.length > 0) {
    const idx =
      typeof explicitChoiceIndex === 'number' &&
      explicitChoiceIndex >= 0 &&
      explicitChoiceIndex < currentChoices.length
        ? explicitChoiceIndex
        : matchChoiceIndexFromText(currentChoices, playerInput);
    story.ChooseChoiceIndex(idx);
  }

  const tags: string[] = [];
  while (story.canContinue) {
    story.Continue();
    if (story.currentTags && story.currentTags.length > 0) {
      tags.push(...story.currentTags);
    }
  }

  let beat = Number(story.variablesState['beat'] ?? 1);
  let clockTime = String(story.variablesState['clock'] ?? '23:45');
  const tension = Number(story.variablesState['tension'] ?? 25);
  const trustMint = Number(story.variablesState['trust_mint'] ?? 50);
  const trustKnight = Number(story.variablesState['trust_knight'] ?? 50);

  const newClues: string[] = [];
  let canonSummary = '';
  let endingId: string | undefined;
  let endingTitle: string | undefined;
  let endingSummary: string | undefined;

  for (const rawTag of tags) {
    const tag = rawTag.trim();
    if (tag.startsWith('beat:')) {
      beat = Number(tag.slice(5)) || beat;
    } else if (tag.startsWith('clock:')) {
      clockTime = tag.slice(6).trim() || clockTime;
    } else if (tag.startsWith('clue:')) {
      const clue = tag.slice(5).trim();
      if (clue) newClues.push(clue);
    } else if (tag.startsWith('canon:')) {
      canonSummary = tag.slice(6).trim();
    } else if (tag.startsWith('ending_id:')) {
      endingId = tag.slice(10).trim();
    } else if (tag.startsWith('ending_title:')) {
      endingTitle = tag.slice(13).trim();
    } else if (tag.startsWith('ending_summary:')) {
      endingSummary = tag.slice(15).trim();
    }
  }

  const nextChoices: StoryChoice[] = story.currentChoices.map((c, index) => ({
    id: `ink_choice_${beat}_${index}`,
    label: c.text,
  }));

  const ended = nextChoices.length === 0 || Boolean(endingId);

  return {
    inkStateJson: story.state.ToJson(),
    beat,
    clockTime,
    tension,
    trust: {
      mint: trustMint,
      knight: trustKnight,
    },
    newClues,
    canonSummary,
    choices: nextChoices,
    ended,
    endingId,
    endingTitle,
    endingSummary,
  };
}
