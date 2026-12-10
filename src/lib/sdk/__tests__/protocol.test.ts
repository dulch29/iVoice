import { describe, expect, it } from 'vitest';
import {
  applyHostContextToState,
  extractSdkGameEvents,
  formatHostContextPromptPrefix,
  parseCartridgeJson,
  serializeCartridgeJson,
} from '@/lib/sdk/protocol';
import { createGameState } from '@/stories/state';
import { VAULT_B2_BLUEPRINT } from '@/stories/vault-b2';

describe('SDK protocol helpers', () => {
  it('injects hostContext items & notes without losing the pinned goal', () => {
    const base = createGameState(VAULT_B2_BLUEPRINT);
    const updated = applyHostContextToState(base, {
      playerName: 'Alex',
      items: ['คีย์การ์ดลับ'],
      flags: { hp: 85, hasKey: true },
      note: 'เพิ่งหนีมาจากโถงชั้น B1',
    });

    expect(updated.worldState.inventory).toContain('คีย์การ์ดลับ');
    expect(updated.worldState.activeThreads[0]).toBe(
      base.worldState.activeThreads[0]
    );
    expect(updated.worldState.activeThreads.join(' ')).toContain('Alex');
    expect(
      formatHostContextPromptPrefix({
        playerName: 'Alex',
        items: ['คีย์การ์ดลับ'],
      })
    ).toContain('Alex');
  });

  it('extracts structured game events (clues, items, trust, world, ending)', () => {
    const prev = createGameState(VAULT_B2_BLUEPRINT);
    const next = {
      ...prev,
      cluesFound: ['เสียงไฟเลี้ยวในคลิปแจ้งตำรวจตรงกับวิทยุพี่คิง'],
      trust: { mint: prev.trust.mint + 12, knight: prev.trust.knight - 15 },
      worldState: {
        ...prev.worldState,
        lightsOn: false,
        inventory: [...prev.worldState.inventory.slice(1), 'รหัสปลดล็อก 4819'],
      },
      ended: true,
      endingId: 'ending_clean_cut',
      endingTitle: 'หักเหลี่ยมคนวางแผน (True Ending)',
    };

    const events = extractSdkGameEvents(
      prev,
      next,
      {
        ...VAULT_B2_BLUEPRINT.openingTurn,
        ended: true,
        endingId: 'ending_clean_cut',
        endingTitle: 'หักเหลี่ยมคนวางแผน (True Ending)',
      },
      VAULT_B2_BLUEPRINT,
      80
    );

    const types = events.map((e) => e.type);
    expect(types).toContain('CLUE_FOUND');
    expect(types).toContain('ITEM_ADDED');
    expect(types).toContain('ITEM_REMOVED');
    expect(types).toContain('TRUST_CHANGED');
    expect(types).toContain('WORLD_CHANGED');
    expect(types).toContain('ENDED');
    const ended = events.find((e) => e.type === 'ENDED');
    expect(ended && ended.type === 'ENDED' ? ended.endingTier : '').toBe('true');
  });

  it('serializes and parses Story Cartridges safely while avoiding built-in ID collisions', () => {
    const raw = serializeCartridgeJson(VAULT_B2_BLUEPRINT);
    const parsed = parseCartridgeJson(raw);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.blueprint.title).toBe(VAULT_B2_BLUEPRINT.title);
      expect(parsed.blueprint.id).not.toBe('vault-b2');
      expect(parsed.blueprint.id.startsWith('custom-')).toBe(true);
    }

    expect(parseCartridgeJson('not-json').ok).toBe(false);
    expect(parseCartridgeJson('{"format":"ivoice-cartridge","version":1}').ok).toBe(
      false
    );
  });
});
