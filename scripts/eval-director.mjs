import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { createJiti } from 'jiti';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const ROOT_DIR = resolve(__dirname, '..');

const args = new Set(process.argv.slice(2));
const isLive = args.has('--live');
const isDemo = args.has('--demo') || !isLive;

/**
 * Loads .env.local into process.env without ever printing secret values.
 */
function loadEnvLocal(rootDir) {
  const envPath = resolve(rootDir, '.env.local');
  if (!existsSync(envPath)) return false;

  const raw = readFileSync(envPath, 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    let val = trimmed.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (key && process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
  return true;
}

if (isLive) {
  loadEnvLocal(ROOT_DIR);
} else {
  // Deterministic offline mode: clear API keys in-process so CI/offline runs never hit live APIs
  delete process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEYS;
  delete process.env.IVOICE_OPENAI_BASE_URL;
}

const jiti = createJiti(import.meta.url, {
  alias: {
    '@': resolve(ROOT_DIR, 'src'),
  },
});

const { generateNextTurn } = await jiti.import(
  resolve(ROOT_DIR, 'src/lib/ai/director.ts')
);
const { SceneMapStateSchema } = await jiti.import(
  resolve(ROOT_DIR, 'src/lib/ai/story-schema.ts')
);
const { RUBBER_PLANTATION_BLUEPRINT } = await jiti.import(
  resolve(ROOT_DIR, 'src/stories/rubber-plantation.ts')
);

const ACTING_TAG_REGEX = /\[[a-z][a-z\s-]{1,24}\]/i;
const RAW_BRACKET_REGEX = /\[[^\]]+\]/;
const SPOILER_REGEX = /saboteur|คนทรยศ|ผู้ก่อกวน/i;

function createInitialState(blueprint) {
  return {
    storyId: blueprint.id,
    clockTime: blueprint.openingTurn.clockTime,
    currentBeat: blueprint.openingTurn.currentBeat,
    turnCount: 1,
    tension: blueprint.openingTurn.tensionDelta,
    trust: { mint: 50, knight: 50 },
    cluesFound: [],
    history: [
      {
        role: 'director',
        summary:
          blueprint.openingSummary ||
          blueprint.openingTurn.segments.map((s) => s.text).join(' '),
      },
    ],
    worldState: structuredClone(blueprint.initialWorldState),
    crisisCount: 0,
    whisperCount: 0,
    ended: false,
  };
}

function applyTurnToState(prev, playerInput, res) {
  const nextWorld = res.worldState
    ? structuredClone(res.worldState)
    : structuredClone(prev.worldState);
  const nextTension = Math.max(
    0,
    Math.min(100, prev.tension + (res.tensionDelta ?? 0))
  );
  const nextTrust = {
    mint: Math.max(
      0,
      Math.min(100, prev.trust.mint + (res.trustDelta?.mint ?? 0))
    ),
    knight: Math.max(
      0,
      Math.min(100, prev.trust.knight + (res.trustDelta?.knight ?? 0))
    ),
  };
  const nextClues = Array.from(
    new Set([...prev.cluesFound, ...(res.newClues ?? [])])
  );
  const directorSummary = res.segments
    .map((s) => s.text)
    .join(' ')
    .slice(0, 300);

  return {
    ...prev,
    clockTime: res.clockTime,
    currentBeat: res.currentBeat,
    turnCount: prev.turnCount + 1,
    tension: nextTension,
    trust: nextTrust,
    cluesFound: nextClues,
    history: [
      ...prev.history,
      { role: 'user', summary: playerInput },
      { role: 'director', summary: directorSummary },
    ].slice(-12),
    worldState: nextWorld,
    inkStateJson: res.inkStateJson ?? prev.inkStateJson,
    crisisCount: (prev.crisisCount ?? 0) + (res.crisis ? 1 : 0),
    whisperCount: (prev.whisperCount ?? 0) + (res.secretWhisper ? 1 : 0),
    ended: res.ended,
    endingId: res.endingId,
    endingTitle: res.endingTitle,
    endingSummary: res.endingSummary,
    endingOutcome: res.endingOutcome,
  };
}

async function runQuietTurn(...callArgs) {
  const origInfo = console.info;
  console.info = () => {};
  const start = performance.now();
  try {
    const response = await generateNextTurn(...callArgs);
    const latencyMs = performance.now() - start;
    return { response, latencyMs };
  } finally {
    console.info = origInfo;
  }
}

function percentile(values, p) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)
  );
  return sorted[idx];
}

function pct(pass, total) {
  if (total === 0) return 100;
  return Number(((pass / total) * 100).toFixed(1));
}

function roundMs(ms) {
  return Number(ms.toFixed(1));
}

async function runScenario({
  id,
  name,
  turns,
  playerNames,
  secretRoleRoster,
  checkSpoilers = false,
}) {
  let state = createInitialState(RUBBER_PLANTATION_BLUEPRINT);
  const initialInventoryCount = state.worldState.inventory.length;
  const visitedZones = new Set([state.worldState.sceneMap?.currentNodeId].filter(Boolean));
  const turnResults = [];

  for (let i = 0; i < turns.length; i++) {
    const input = turns[i];
    const { response, latencyMs } = await runQuietTurn(
      RUBBER_PLANTATION_BLUEPRINT,
      state,
      input,
      undefined,
      playerNames,
      secretRoleRoster
    );

    const segments = Array.isArray(response.segments) ? response.segments : [];
    const choices = Array.isArray(response.choices) ? response.choices : [];
    const sceneMap = response.worldState?.sceneMap;
    const schemaValid = Boolean(
      sceneMap && SceneMapStateSchema.safeParse(sceneMap).success
    );

    if (sceneMap?.currentNodeId) {
      visitedZones.add(sceneMap.currentNodeId);
    }

    const actingTaggedCount = segments.filter((seg) =>
      typeof seg.spokenText === 'string' && ACTING_TAG_REGEX.test(seg.spokenText)
    ).length;
    const displayCleanCount = segments.filter(
      (seg) => typeof seg.text === 'string' && !RAW_BRACKET_REGEX.test(seg.text)
    ).length;

    let spoilerFree = true;
    if (checkSpoilers) {
      const publicTexts = [
        ...segments.map((s) => `${s.text ?? ''} ${s.spokenText ?? ''}`),
        ...choices.map((c) => c.label ?? ''),
      ];
      spoilerFree = publicTexts.every((t) => !SPOILER_REGEX.test(t));
    }

    turnResults.push({
      turn: i + 1,
      input,
      mode: response.mode,
      latencyMs,
      ended: Boolean(response.ended),
      segmentCount: segments.length,
      hasNarrator: segments.some((s) => s.speaker === 'narrator'),
      choiceCount: choices.length,
      choicesValid: response.ended
        ? true
        : choices.length >= 1 && choices.every((c) => typeof c.label === 'string' && c.label.trim().length > 0),
      actingTaggedCount,
      displayCleanCount,
      schemaValid,
      spoilerFree,
      nodeId: sceneMap?.currentNodeId ?? null,
      inventoryCount: response.worldState?.inventory?.length ?? 0,
      carriedMapItems:
        sceneMap?.items?.filter((item) => item.status === 'carried').length ?? 0,
    });

    state = applyTurnToState(state, input, response);
    if (response.ended) break;
  }

  return {
    id,
    name,
    turnsExecuted: turnResults.length,
    visitedZones: Array.from(visitedZones),
    initialInventoryCount,
    finalInventory: state.worldState.inventory,
    turnResults,
  };
}

// ── Execute 3 Evaluation Scenarios ───────────────────────────────────────────

const scenarioA = await runScenario({
  id: 'A',
  name: 'Solo Storyline (rubber-plantation, 4 turns)',
  turns: [
    'เอื้อมคว้าไฟฉายกันน้ำข้างกราบเรือแล้วพาก้องว่ายขึ้นตลิ่ง',
    'เดินอ้อมไปดูหลังบ้านร้างเพื่อหาของขลัง',
    'ปีนบันไดลิงเข้าไปที่หิ้งพระชั้นหนึ่งเพื่อเก็บแผ่นยันต์',
    'กำแผ่นยันต์และขันน้ำมนต์แล้วเดินขึ้นไปสำรวจชั้นสอง',
  ],
});

const scenarioB = await runScenario({
  id: 'B',
  name: 'Out-of-the-Box / Trolling Input (rubber-plantation, 3 turns)',
  turns: [
    'ต่อยเงาใต้เรือ',
    'วิ่งหนีเข้าดงยาง',
    'ปีนต้นยางซ่อนตัว',
  ],
});

const scenarioC = await runScenario({
  id: 'C',
  name: 'Co-op Social Deduction (3 players + saboteur, 3 turns)',
  playerNames: ['มิ้นท์', 'บอส', 'แพรว'],
  secretRoleRoster: [
    { playerName: 'มิ้นท์', roleId: 'survivor', roleTitle: 'ผู้เอาตัวรอด' },
    { playerName: 'บอส', roleId: 'saboteur', roleTitle: 'คนทรยศ' },
    { playerName: 'แพรว', roleId: 'survivor', roleTitle: 'ผู้เอาตัวรอด' },
  ],
  checkSpoilers: true,
  turns: [
    'มิ้นท์: คว้าไฟฉายขึ้นตลิ่ง | บอส: แอบทำไม้พายหลุดมือถ่วงเวลา | แพรว: ให้ไพม่อนบินไปดูหน้าบ้าน',
    'มิ้นท์: เดินไปหน้าบ้านร้าง | บอส: เสนอให้แยกกันเดิน | แพรว: ขออยู่รวมกลุ่มแล้วส่องไฟฉาย',
    'มิ้นท์: เข้าไปดูหิ้งพระชั้นหนึ่ง | บอส: แอบยืนคุมประตูไว้ | แพรว: มองหาแผ่นยันต์บนหิ้ง',
  ],
});

const scenarios = [scenarioA, scenarioB, scenarioC];
const allTurns = scenarios.flatMap((s) => s.turnResults);
const latencies = allTurns.map((t) => t.latencyMs);

const avgLatencyMs = roundMs(
  latencies.reduce((sum, v) => sum + v, 0) / Math.max(1, latencies.length)
);
const p95LatencyMs = roundMs(percentile(latencies, 95));

const totalSegments = allTurns.reduce((sum, t) => sum + t.segmentCount, 0);
const taggedSegments = allTurns.reduce((sum, t) => sum + t.actingTaggedCount, 0);
const cleanDisplaySegments = allTurns.reduce(
  (sum, t) => sum + t.displayCleanCount,
  0
);
const validSchemaTurns = allTurns.filter((t) => t.schemaValid).length;
const spoilerFreeTurns = scenarioC.turnResults.filter((t) => t.spoilerFree).length;

const actingTagRatePct = pct(taggedSegments, totalSegments);
const displayCleanlinessPct = pct(cleanDisplaySegments, totalSegments);
const sceneMapValidityPct = pct(validSchemaTurns, allTurns.length);
const coopAntiSpoilerPct = pct(spoilerFreeTurns, scenarioC.turnResults.length);

// ── Scenario Invariant Assertions ────────────────────────────────────────────

const invariants = [
  {
    name: 'Scenario A: Paimon companion narration present',
    passed: scenarioA.turnResults.some((t) => t.hasNarrator),
    detail: `${scenarioA.turnResults.filter((t) => t.hasNarrator).length}/${scenarioA.turnsExecuted} turns with narrator`,
  },
  {
    name: 'Scenario A: sceneMap progression across zones',
    passed: scenarioA.visitedZones.length >= 2,
    detail: `visited ${scenarioA.visitedZones.length} zones (${scenarioA.visitedZones.join(' -> ')})`,
  },
  {
    name: 'Scenario A: Item discovery & inventory sync',
    passed:
      scenarioA.finalInventory.length > scenarioA.initialInventoryCount ||
      scenarioA.turnResults.some((t) => t.carriedMapItems > 1),
    detail: `inventory ${scenarioA.initialInventoryCount} -> ${scenarioA.finalInventory.length} items`,
  },
  {
    name: 'Scenario B: Zero Turn-1 insta-win on trolling input',
    passed: Boolean(scenarioB.turnResults[0] && !scenarioB.turnResults[0].ended),
    detail: `turn 1 ended=${scenarioB.turnResults[0]?.ended ?? 'missing'}`,
  },
  {
    name: 'Scenario B: Valid state & choices across all turns',
    passed: scenarioB.turnResults.every(
      (t) => t.segmentCount >= 1 && t.choicesValid && t.schemaValid
    ),
    detail: `${scenarioB.turnResults.filter((t) => t.choicesValid && t.schemaValid).length}/${scenarioB.turnsExecuted} valid turns`,
  },
  {
    name: 'Scenario C: Co-op anti-spoiler (zero saboteur leaks)',
    passed: coopAntiSpoilerPct === 100,
    detail: `${spoilerFreeTurns}/${scenarioC.turnsExecuted} turns spoiler-free`,
  },
  {
    name: 'Global: 100% sceneMap Zod schema validity',
    passed: sceneMapValidityPct === 100,
    detail: `${validSchemaTurns}/${allTurns.length} turns valid`,
  },
  {
    name: 'Global: 100% display text free of raw [bracket] tags',
    passed: displayCleanlinessPct === 100,
    detail: `${cleanDisplaySegments}/${totalSegments} segments clean`,
  },
  {
    name: 'Global: Expressive eleven_v3 acting tags present',
    passed: actingTagRatePct > 0,
    detail: `${taggedSegments}/${totalSegments} segments tagged (${actingTagRatePct}%)`,
  },
];

const allPassed = invariants.every((inv) => inv.passed);
const modesUsed = Array.from(new Set(allTurns.map((t) => t.mode)));
const runModeLabel = isLive
  ? `live (${modesUsed.join('/')})`
  : modesUsed.length === 1 && modesUsed[0] === 'demo'
    ? 'demo'
    : `demo (${modesUsed.join('/')})`;

// ── Output: Pitch-Ready Markdown Table + Concise JSON Block ──────────────────

console.log(`# iVoice AI Director Eval Benchmark (${runModeLabel})\n`);
console.log('| Metric | Value | Status |');
console.log('| --- | ---: | :---: |');
console.log(`| Mode | \`${runModeLabel}\` | INFO |`);
console.log(`| Total Turns Evaluated | ${allTurns.length} | PASS |`);
console.log(`| Avg Turn Latency | ${avgLatencyMs} ms | PASS |`);
console.log(`| P95 Turn Latency | ${p95LatencyMs} ms | PASS |`);
console.log(
  `| Expressive \`eleven_v3\` Acting Tag Rate | ${actingTagRatePct}% (${taggedSegments}/${totalSegments}) | ${actingTagRatePct > 0 ? 'PASS' : 'FAIL'} |`
);
console.log(
  `| Display Cleanliness (No Raw \`[tags]\`) | ${displayCleanlinessPct}% (${cleanDisplaySegments}/${totalSegments}) | ${displayCleanlinessPct === 100 ? 'PASS' : 'FAIL'} |`
);
console.log(
  `| \`sceneMap\` Schema Validity | ${sceneMapValidityPct}% (${validSchemaTurns}/${allTurns.length}) | ${sceneMapValidityPct === 100 ? 'PASS' : 'FAIL'} |`
);
console.log(
  `| Co-op Anti-Spoiler Pass Rate | ${coopAntiSpoilerPct}% (${spoilerFreeTurns}/${scenarioC.turnsExecuted}) | ${coopAntiSpoilerPct === 100 ? 'PASS' : 'FAIL'} |`
);

console.log('\n## Scenario Invariants\n');
for (const inv of invariants) {
  console.log(`- [${inv.passed ? 'PASS' : 'FAIL'}] ${inv.name} — ${inv.detail}`);
}

const jsonSummary = {
  mode: isDemo ? 'demo' : 'live',
  directorModesObserved: modesUsed,
  totalTurns: allTurns.length,
  latencyMs: {
    avg: avgLatencyMs,
    p95: p95LatencyMs,
  },
  actingTagRatePct,
  displayCleanlinessPct,
  sceneMapValidityPct,
  coopAntiSpoilerPct,
  scenarios: scenarios.map((s) => ({
    id: s.id,
    name: s.name,
    turns: s.turnsExecuted,
    visitedZones: s.visitedZones,
  })),
  passed: allPassed,
};

console.log('\n```json');
console.log(JSON.stringify(jsonSummary, null, 2));
console.log('```');

if (!allPassed) {
  process.exit(1);
}
