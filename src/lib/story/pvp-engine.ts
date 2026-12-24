/**
 * PvP clash and NPC rules (Task 1.5, docs/IVOICE_TECHNICAL_DESIGN.md §1.4, §2, §3 Layer 2).
 *
 * The engine decides every result before the director narrates it. Players
 * only state intent; this module checks range and inventory, settles the
 * 3-way counter-play, caps the impact, and returns facts for the narration.
 */
import { defaultStanceFor } from '@/lib/story/action-normalizer';
import { rollPartyOutcomes } from '@/lib/story/game-mechanics';
import type {
  BotArchetype,
  PartySkill,
  PvpClashState,
  PvpPenalty,
  PvpStance,
  PvpVerdict,
  SceneMapTrap,
  StoryNpc,
} from '@/stories/types';

export const PVP_CLASH_SECONDS = 15;

/** rush beats stealth, stealth beats trap, trap beats rush. */
const BEATS: Record<PvpStance, PvpStance> = { rush: 'stealth', stealth: 'trap', trap: 'rush' };

const STANCE_TH: Record<PvpStance, string> = { rush: 'บุกทะลวง', stealth: 'ลอบอ้อม', trap: 'วางกับดัก' };

export function stanceBeats(a: PvpStance, b: PvpStance): boolean {
  return BEATS[a] === b;
}

function same(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

// ---------------------------------------------------------------------------
// Layer 2: facts before judgement
// ---------------------------------------------------------------------------

export type PvpActionCheck = 'ok' | 'out_of_range' | 'missing_item';

/** Range and inventory check for one action against a target. */
export function checkPvpAction(params: {
  actorNodeId?: string;
  targetNodeId?: string;
  inventory: string[];
  usedItem?: string;
}): PvpActionCheck {
  const { actorNodeId, targetNodeId, inventory, usedItem } = params;
  if (!actorNodeId || !targetNodeId || actorNodeId !== targetNodeId) return 'out_of_range';
  if (usedItem && !inventory.some((item) => same(item, usedItem))) return 'missing_item';
  return 'ok';
}

// ---------------------------------------------------------------------------
// Clash
// ---------------------------------------------------------------------------

export interface ResolvePvpInput {
  clash: PvpClashState;
  /** castId → nodeId */
  positions: Record<string, string>;
  /** castId → items carried */
  inventories: Record<string, string[]>;
  skills?: Record<string, PartySkill>;
  archetypes?: Record<string, BotArchetype>;
  names?: Record<string, string>;
  traps?: SceneMapTrap[];
  /** Submissions after the deadline are ignored (the default stance is used). */
  now?: number;
  rng?: () => number;
}

interface Fighter {
  castId: string;
  stance: PvpStance;
  actionText: string;
  usedItem?: string;
  timedOut: boolean;
  score: number;
}

const WIN_PENALTY: Record<PvpStance, PvpPenalty> = {
  rush: 'pushed_back',
  stealth: 'drop_1_item',
  trap: 'stun_1_turn',
};
const TRAP_PENALTY: Record<SceneMapTrap['kind'], PvpPenalty> = {
  snare: 'stun_1_turn',
  alarm: 'noise_spike',
  decoy: 'pushed_back',
};
const PENALTY_TH: Record<PvpPenalty, string> = {
  stun_1_turn: 'ชะงักไป 1 เทิร์น',
  drop_1_item: 'ทำของหล่น 1 ชิ้น',
  noise_spike: 'ส่งเสียงดังจนทุกคนรู้ตำแหน่ง',
  pushed_back: 'ถูกดันถอยไปโซนข้างเคียง',
};

/**
 * Settles a clash with the 3-way counter-play matrix. Characters not in the
 * clash zone are left out (out_of_range). Items not carried are ignored
 * (missing_item). Equal stances go to a tie-breaker: party skill +2, counter
 * item +3 (any other carried item +1), plus a d20 roll. The loser receives
 * exactly one capped penalty; nobody is knocked out or moved across the map.
 */
export function resolvePvpClash(input: ResolvePvpInput): PvpVerdict {
  const { clash, positions, inventories, now, rng } = input;
  const facts: string[] = [];
  const name = (id: string) => input.names?.[id] ?? id;
  const traps = (input.traps ?? []).filter((t) => t.armed && t.nodeId === clash.nodeId);

  const fighters: Fighter[] = [];
  for (const castId of clash.participants) {
    if (positions[castId] !== clash.nodeId) {
      facts.push(`${name(castId)}อยู่คนละโซน ไม่ได้เข้าร่วมการปะทะ`);
      continue;
    }
    const sub = clash.submissions[castId];
    const late = !sub || (now !== undefined && sub.submittedAt > clash.deadlineAt);
    const stance = late ? defaultStanceFor(input.archetypes?.[castId]) : sub.stance;
    if (late) facts.push(`${name(castId)}ตัดสินใจไม่ทัน เลยเลือก${STANCE_TH[stance]}ตามสัญชาตญาณ`);
    let usedItem = late ? undefined : sub.usedItem?.trim() || undefined;
    if (usedItem && !(inventories[castId] ?? []).some((item) => same(item, usedItem!))) {
      facts.push(`${name(castId)}อ้างถึง${usedItem} แต่ไม่ได้พกมา`);
      usedItem = undefined;
    }
    fighters.push({ castId, stance, actionText: late ? '' : sub.actionText, usedItem, timedOut: late, score: 0 });
  }

  if (fighters.length < 2) {
    return {
      clashId: clash.clashId,
      nodeId: clash.nodeId,
      winnerCastId: fighters[0]?.castId ?? 'draw',
      facts: [...facts, 'การปะทะไม่เกิดขึ้นเพราะคู่กรณีไม่ได้อยู่ตรงนั้น'],
    };
  }

  // Tie-break scores for everyone (only used between equal stances)
  const rolls = rollPartyOutcomes({
    actions: fighters.map((f) => ({ playerName: f.castId, text: f.actionText })),
    playerSkills: input.skills,
    rng,
  });
  for (const f of fighters) {
    const roll = rolls.find((r) => r.playerName === f.castId);
    const opponentTraps = traps.filter((t) => t.ownerCastId !== f.castId);
    const counter = f.usedItem && opponentTraps.some((t) => t.counterItem && same(t.counterItem, f.usedItem!));
    f.score = (roll?.roll ?? 0) + (roll?.bonus ?? 0) + (counter ? 3 : f.usedItem ? 1 : 0);
  }

  // Counter-play wins count first, tie-break score second
  const wins = (f: Fighter) => fighters.filter((o) => o !== f && stanceBeats(f.stance, o.stance)).length;
  const losses = (f: Fighter) => fighters.filter((o) => o !== f && stanceBeats(o.stance, f.stance)).length;
  const ranked = [...fighters].sort(
    (a, b) => wins(b) - losses(b) - (wins(a) - losses(a)) || b.score - a.score
  );
  const winner = ranked[0];
  const loser = ranked[ranked.length - 1];
  const tied =
    wins(winner) - losses(winner) === wins(loser) - losses(loser) && winner.score === loser.score;

  const itemConsumed = fighters.flatMap((f) => (f.usedItem ? [f.usedItem] : []));
  for (const f of fighters) {
    facts.push(`${name(f.castId)}เลือก${STANCE_TH[f.stance]}${f.usedItem ? ` โดยใช้${f.usedItem}` : ''}`);
  }

  if (tied) {
    facts.push('ทั้งสองฝ่ายสูสีกันจนไม่มีใครได้เปรียบ เสียงปะทะดังลั่น');
    return { clashId: clash.clashId, nodeId: clash.nodeId, winnerCastId: 'draw', itemConsumed, facts };
  }

  // The winner's trap in this zone decides a trap-stance penalty
  const winnerTrap = winner.stance === 'trap' ? traps.find((t) => t.ownerCastId === winner.castId) : undefined;
  let penalty: PvpPenalty = winnerTrap ? TRAP_PENALTY[winnerTrap.kind] : WIN_PENALTY[winner.stance];
  if (penalty === 'drop_1_item' && (inventories[loser.castId] ?? []).length === 0) penalty = 'pushed_back';

  facts.push(
    stanceBeats(winner.stance, loser.stance)
      ? `${STANCE_TH[winner.stance]}ของ${name(winner.castId)}แก้ทาง${STANCE_TH[loser.stance]}ของ${name(loser.castId)}`
      : `ท่าเหมือนกัน แต่${name(winner.castId)}จังหวะดีกว่า`
  );
  facts.push(`${name(loser.castId)}${PENALTY_TH[penalty]}`);

  return {
    clashId: clash.clashId,
    nodeId: clash.nodeId,
    winnerCastId: winner.castId,
    loserCastId: loser.castId,
    loserPenalty: penalty,
    itemConsumed,
    ...(winnerTrap ? { triggeredTrapId: winnerTrap.id } : {}),
    facts,
  };
}

/** A clash starts when two characters meet in a zone or one steps on a rival trap. */
export function shouldStartClash(params: {
  nodeId: string;
  castIds: string[];
  rivals: ReadonlySet<string>;
  steppedOnTrap?: SceneMapTrap;
}): boolean {
  if (params.steppedOnTrap?.armed) return true;
  return params.castIds.filter((id) => params.rivals.has(id)).length >= 2;
}

export function createClash(nodeId: string, participants: string[], now: number): PvpClashState {
  return {
    clashId: `clash_${nodeId}_${now}`,
    nodeId,
    participants: [...participants],
    submissions: {},
    deadlineAt: now + PVP_CLASH_SECONDS * 1000,
  };
}

// ---------------------------------------------------------------------------
// NPC encounters (turn cap + locked stock and clues)
// ---------------------------------------------------------------------------

export type NpcRefusal = 'turn_cap' | 'out_of_range' | 'not_in_stock' | 'needs_trade' | 'nothing_left';

export interface NpcInteractionResult {
  allowed: boolean;
  reason?: NpcRefusal;
  turnsUsed: number;
  /** The encounter is over after this turn (cap reached or refused for good). */
  ended: boolean;
  giveItem?: string;
  takeItem?: string;
  clue?: string;
  trapEffect?: StoryNpc['trapEffect'];
  /** Items left in the trader's stock after this turn. */
  stockLeft?: string[];
  facts: string[];
}

/**
 * One talk turn with an NPC. Counts toward maxTurns, never hands out items or
 * clues that are not written into the NPC, and applies a trickster's trap.
 */
export function evaluateNpcInteraction(params: {
  npc: StoryNpc;
  turnsUsed: number;
  playerNodeId: string;
  text: string;
  inventory: string[];
  /** Stock already traded away in earlier turns; defaults to the full stock. */
  stock?: string[];
}): NpcInteractionResult {
  const { npc, text, inventory } = params;
  const stock = params.stock ?? npc.stockItems ?? [];
  const turnsUsed = params.turnsUsed;
  const refuse = (reason: NpcRefusal, fact: string, ended = false): NpcInteractionResult => ({
    allowed: false,
    reason,
    turnsUsed,
    ended,
    stockLeft: stock,
    facts: [fact],
  });

  if (params.playerNodeId !== npc.nodeId) return refuse('out_of_range', `${npc.name}ไม่ได้อยู่ตรงนี้`);
  if (turnsUsed >= npc.maxTurns) {
    return refuse('turn_cap', `${npc.name}ตัดบท แล้วหันไปทำธุระของตัวเองต่อ`, true);
  }
  const used = turnsUsed + 1;
  const last = used >= npc.maxTurns;

  if (npc.archetype === 'trader') {
    const wanted = stock.find((item) => text.includes(item));
    if (!wanted) {
      const mentionedElsewhere = (npc.stockItems ?? []).find((item) => text.includes(item));
      return {
        ...refuse(
          mentionedElsewhere ? 'nothing_left' : 'not_in_stock',
          mentionedElsewhere
            ? `${npc.name}บอกว่า${mentionedElsewhere}หมดแล้ว`
            : `${npc.name}ส่ายหน้า ของที่ขอไม่มีในร้าน มีแค่ ${stock.join(', ') || 'ไม่มีอะไรเหลือ'}`
        ),
        turnsUsed: used,
        ended: last,
      };
    }
    const offer = inventory.find((item) => text.includes(item)) ?? inventory[0];
    if (!offer) {
      return { ...refuse('needs_trade', `${npc.name}ขอของแลกก่อน แต่แกไม่มีอะไรติดตัว`), turnsUsed: used, ended: last };
    }
    return {
      allowed: true,
      turnsUsed: used,
      ended: last,
      giveItem: wanted,
      takeItem: offer,
      stockLeft: stock.filter((item) => item !== wanted),
      facts: [`${npc.name}ยอมแลก${wanted}กับ${offer}`],
    };
  }

  if (npc.archetype === 'informant') {
    const clue = npc.knownClues?.[turnsUsed] ?? npc.knownClues?.[0];
    if (!clue) return { ...refuse('nothing_left', `${npc.name}ไม่รู้อะไรมากกว่านี้แล้ว`), turnsUsed: used, ended: true };
    return { allowed: true, turnsUsed: used, ended: last, clue, facts: [`${npc.name}กระซิบบอกว่า ${clue}`] };
  }

  // Trickster: friendly on the surface, the trap springs on the first talk
  const effect = npc.trapEffect ?? 'snare';
  const takeItem = effect === 'steal_1_item' ? inventory[0] : undefined;
  const clue = npc.knownClues?.[0];
  return {
    allowed: true,
    turnsUsed: used,
    ended: true,
    trapEffect: effect,
    ...(takeItem ? { takeItem } : {}),
    ...(clue ? { clue } : {}),
    facts: [
      effect === 'steal_1_item'
        ? takeItem
          ? `${npc.name}ทำทีเป็นช่วย แต่ฉก${takeItem}ไปแล้วหายลับ`
          : `${npc.name}คลำหาของจะฉก แต่แกไม่มีอะไรติดตัว`
        : effect === 'alarm'
          ? `${npc.name}ส่งเสียงเรียกพวกมาล้อม ทุกคนในโซนได้ยิน`
          : `${npc.name}พาเดินไปเหยียบบ่วงจนติดอยู่ 1 เทิร์น`,
    ],
  };
}
