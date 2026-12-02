import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Compiler } from 'inkjs/full';

const inkTsPath = resolve(process.cwd(), 'src/stories/clubroom-404.ink.ts');
const fileContent = readFileSync(inkTsPath, 'utf8');
const match = fileContent.match(
  /export const CLUBROOM_404_INK_SOURCE = `([\s\S]*?)`;/
);

if (!match) {
  console.error('Could not extract CLUBROOM_404_INK_SOURCE');
  process.exit(1);
}

const inkSource = match[1];
const compiler = new Compiler(inkSource);
let compiledJson = '';
try {
  compiledJson = compiler.Compile().ToJson() || '';
} catch (err) {
  console.error('Ink compilation errors:', compiler.errors);
  console.error('Ink compilation warnings:', compiler.warnings);
  throw err;
}
if (!compiledJson) {
  console.error('Ink compilation returned empty JSON');
  process.exit(1);
}

async function runPath(label, choiceIndices, expectedEnding) {
  const { Story } = await import('inkjs/engine/Story');
  const story = new Story(compiledJson);

  while (story.canContinue) story.Continue();

  const allTags = [];
  for (const idx of choiceIndices) {
    if (story.currentChoices.length <= idx) {
      throw new Error(
        `[${label}] Choice index ${idx} out of bounds (${story.currentChoices.length})`
      );
    }
    story.ChooseChoiceIndex(idx);
    while (story.canContinue) {
      story.Continue();
      if (story.currentTags?.length) allTags.push(...story.currentTags);
    }
  }

  if (story.currentChoices.length !== 0) {
    throw new Error(`[${label}] Expected story to end, but choices remain`);
  }

  const endingId = String(story.variablesState['ending_id'] || '');
  const clock = String(story.variablesState['clock'] || '');
  if (endingId !== expectedEnding || clock !== '00:00') {
    throw new Error(
      `[${label}] Expected ${expectedEnding} at 00:00, got ${endingId} at ${clock}`
    );
  }
  console.log(`PASS ${label} -> ${endingId} (${clock})`);
}

await runPath('Release path', [1, 0, 0, 0], 'ending_release');
await runPath('Dark twist path', [0, 2, 1, 1], 'ending_no_shadow');
await runPath('Secret tape path', [1, 1, 2, 2], 'ending_same_tape');
