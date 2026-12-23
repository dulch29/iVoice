// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MinimalMinimap } from '@/components/stage/MinimalMinimap';
import { StageHeader } from '@/components/stage/StageHeader';
import { VisualModeToggle } from '@/components/stage/VisualModeToggle';
import { resolveEndingSfx } from '@/components/stage/useVoicePlayback';
import { getGameOptions, updateGameOptions } from '@/lib/storage/options';
import {
  DEFAULT_CUSTOM_BACKGROUND,
  getStoryBackgroundImage,
} from '@/stories/registry';
import type { SceneMapState } from '@/stories/types';

function makeSceneMap(overrides?: Partial<SceneMapState>): SceneMapState {
  return {
    currentNodeId: 'shack',
    nodes: [
      {
        id: 'entrance',
        label: 'ปากทางสวนยาง',
        kind: 'outdoor',
        status: 'visited',
        gridX: 0,
        gridY: 1,
      },
      {
        id: 'shack',
        label: 'กระท่อมรีดยาง',
        kind: 'room',
        status: 'visited',
        gridX: 0,
        gridY: 0,
      },
      {
        id: 'stream',
        label: 'ลำธารท้ายสวน',
        kind: 'outdoor',
        status: 'discovered',
        gridX: 1,
        gridY: 0,
      },
      {
        id: 'cave',
        label: 'ปากถ้ำร้าง',
        kind: 'danger',
        status: 'hinted',
        gridX: 1,
        gridY: -1,
      },
    ],
    edges: [
      { from: 'entrance', to: 'shack' },
      { from: 'shack', to: 'stream' },
      { from: 'stream', to: 'cave', blocked: true },
    ],
    items: [
      {
        id: 'item_torch',
        name: 'ไฟฉายเก่า',
        nodeId: 'shack',
        status: 'spotted',
        hint: 'วางอยู่บนลังไม้',
      },
      {
        id: 'item_knife',
        name: 'มีดกรีดยาง',
        nodeId: 'stream',
        status: 'spotted',
      },
    ],
    threatNodeId: 'cave',
    scoutNodeId: 'stream',
    scoutNote: 'ทางลำธารเงียบกว่า แต่มีรอยเท้าเปียกอยู่ใกล้หิน!',
    ...overrides,
  };
}

describe('MinimalMinimap, StageHeader visualMode toggle, and options persistence', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('renders current node label, visited/total counter, Paimon scoutNote, and spotted item chip', () => {
    const sceneMap = makeSceneMap();
    render(<MinimalMinimap sceneMap={sceneMap} defaultExpanded />);

    const headerBtn = screen.getByRole('button', {
      name: 'เปิดหรือปิดแผนที่ย่อ',
    });
    expect(headerBtn).toHaveTextContent('กระท่อมรีดยาง');
    expect(headerBtn).toHaveTextContent('2/4');
    expect(
      screen.getByText(
        'ไพม่อน: ทางลำธารเงียบกว่า แต่มีรอยเท้าเปียกอยู่ใกล้หิน!'
      )
    ).toBeInTheDocument();
    expect(
      screen.getByLabelText('คำอธิบายสัญลักษณ์แผนที่')
    ).toBeInTheDocument();
    expect(screen.getByText('ตำแหน่งคุณ')).toBeInTheDocument();
    expect(screen.getByText('ไพม่อน')).toBeInTheDocument();
    expect(screen.getByText('อันตราย')).toBeInTheDocument();
    expect(screen.getByText('ของที่พบ')).toBeInTheDocument();

    const itemChip = screen.getByTestId('minimap-item-item_torch');
    expect(itemChip).toHaveTextContent('เก็บ: ไฟฉายเก่า');
    // Item at another node should not show as a pickup chip at current node
    expect(
      screen.queryByTestId('minimap-item-item_knife')
    ).not.toBeInTheDocument();
  });

  it('calls onSelectNode(node) when clicking an adjacent node button', () => {
    const sceneMap = makeSceneMap();
    const onSelectNode = vi.fn();

    render(
      <MinimalMinimap
        sceneMap={sceneMap}
        onSelectNode={onSelectNode}
        defaultExpanded
      />
    );

    const moveStreamBtn = screen.getByTestId('minimap-move-stream');
    fireEvent.click(moveStreamBtn);

    expect(onSelectNode).toHaveBeenCalledTimes(1);
    expect(onSelectNode).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'stream',
        label: 'ลำธารท้ายสวน',
      })
    );
  });

  it('calls onSelectItem(item) when clicking a spotted item button', () => {
    const sceneMap = makeSceneMap();
    const onSelectItem = vi.fn();

    render(
      <MinimalMinimap
        sceneMap={sceneMap}
        onSelectItem={onSelectItem}
        defaultExpanded
      />
    );

    const itemBtn = screen.getByTestId('minimap-item-item_torch');
    fireEvent.click(itemBtn);

    expect(onSelectItem).toHaveBeenCalledTimes(1);
    expect(onSelectItem).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'item_torch',
        name: 'ไฟฉายเก่า',
      })
    );
  });

  it('toggles collapse/expand state, updates aria-expanded, and hides/shows the SVG map body', () => {
    const sceneMap = makeSceneMap();
    const { container } = render(
      <MinimalMinimap sceneMap={sceneMap} defaultExpanded />
    );

    const toggleBtn = screen.getByRole('button', {
      name: 'เปิดหรือปิดแผนที่ย่อ',
    });
    expect(toggleBtn).toHaveAttribute('aria-expanded', 'true');
    expect(container.querySelector('svg[data-testid="minimap-svg"]')).toBeInTheDocument();

    fireEvent.click(toggleBtn);
    expect(toggleBtn).toHaveAttribute('aria-expanded', 'false');
    expect(
      container.querySelector('svg[data-testid="minimap-svg"]')
    ).not.toBeInTheDocument();

    fireEvent.click(toggleBtn);
    expect(toggleBtn).toHaveAttribute('aria-expanded', 'true');
    expect(container.querySelector('svg[data-testid="minimap-svg"]')).toBeInTheDocument();
  });

  it('auto-collapses MinimalMinimap on mobile viewports (< 640px) when defaultExpanded is omitted', () => {
    const origMatchMedia = window.matchMedia;
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query === '(max-width: 639px)',
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));

    try {
      const sceneMap = makeSceneMap();
      const { container } = render(<MinimalMinimap sceneMap={sceneMap} />);
      const toggleBtn = screen.getByRole('button', {
        name: 'เปิดหรือปิดแผนที่ย่อ',
      });
      expect(toggleBtn).toHaveAttribute('aria-expanded', 'false');
      expect(
        container.querySelector('svg[data-testid="minimap-svg"]')
      ).not.toBeInTheDocument();
    } finally {
      window.matchMedia = origMatchMedia;
    }
  });

  it('renders Back on far left and combined Audio popover (slider + mute) on right in StageHeader, plus VisualModeToggle', () => {
    const onVolumeChange = vi.fn();
    const onToggleMute = vi.fn();

    render(
      <>
        <StageHeader
          episodeTitle="คืนในสวนยาง"
          clockTime="23:10"
          locationLabel="กระท่อมรีดยาง"
          isLiveIndicatorActive={false}
          cluesCount={0}
          clueFlash={false}
          showNotes={false}
          isMuted={false}
          onBack={vi.fn()}
          backLabel="เมนู"
          backAriaLabel="กลับเมนู"
          onToggleNotes={vi.fn()}
          onToggleMute={onToggleMute}
          masterVolume={0.8}
          onVolumeChange={onVolumeChange}
        />
        <VisualModeToggle />
      </>
    );

    // Header has Back on far left, Notes + Audio on right (no visualMode/drivingMode buttons)
    const header = screen.getByRole('banner');
    const headerButtons = header.querySelectorAll('button');
    expect(headerButtons).toHaveLength(3);
    expect(headerButtons[0]).toHaveAttribute('aria-label', 'กลับเมนู');

    const audioBtn = screen.getByRole('button', { name: 'ปรับระดับเสียง' });
    fireEvent.click(audioBtn);
    const dialog = screen.getByRole('dialog', { name: 'ปรับระดับเสียงหลัก' });
    expect(dialog).toBeInTheDocument();
    const muteInsidePopover = screen.getByRole('button', { name: 'ปิดเสียง' });
    fireEvent.click(muteInsidePopover);
    expect(onToggleMute).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(
      screen.queryByRole('dialog', { name: 'ปรับระดับเสียงหลัก' })
    ).not.toBeInTheDocument();

    // VisualModeToggle persists via updateGameOptions
    const audioOnlyBtn = screen.getByRole('button', { name: 'เสียงล้วน' });
    const visualBtn = screen.getByRole('button', { name: 'ภาพ + แผนที่' });
    expect(visualBtn).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(audioOnlyBtn);
    expect(getGameOptions().visualMode).toBe('audio-only');
    expect(audioOnlyBtn).toHaveAttribute('aria-pressed', 'true');
  });

  it('persists visualMode via updateGameOptions and reads it back via getGameOptions', () => {
    expect(getGameOptions().visualMode).toBe('visual-minimap');

    updateGameOptions({ visualMode: 'audio-only' });
    expect(getGameOptions().visualMode).toBe('audio-only');

    updateGameOptions({ visualMode: 'visual-minimap' });
    expect(getGameOptions().visualMode).toBe('visual-minimap');

    window.localStorage.setItem(
      'ivoice:options:v1',
      JSON.stringify({ visualMode: 'invalid-mode' })
    );
    expect(getGameOptions().visualMode).toBe('visual-minimap');
  });

  it('avoids nested interactive ARIA roles inside SVG, wraps scoutNote with title tooltip, and centers 1-column viewBox', () => {
    const onSelectNode = vi.fn();
    const oneColumnMap = makeSceneMap({
      currentNodeId: 'canal_boat',
      nodes: [
        {
          id: 'canal_boat',
          label: 'คลองมืดกลางป่ายาง',
          kind: 'outdoor',
          status: 'visited',
          gridX: 0,
          gridY: 0,
        },
        {
          id: 'riverbank',
          label: 'ริมตลิ่งป่ายาง',
          kind: 'outdoor',
          status: 'discovered',
          gridX: 0,
          gridY: -1,
        },
      ],
      edges: [{ from: 'canal_boat', to: 'riverbank' }],
      items: [],
      scoutNote: 'ไพม่อนเห็นแสงไฟริบหรี่จากบ้านร้างหลังแนวยางและมีรอยเท้าเปียกอยู่ริมตลิ่ง',
    });

    const { container } = render(
      <MinimalMinimap
        sceneMap={oneColumnMap}
        companionName="ไพม่อน"
        onSelectNode={onSelectNode}
        defaultExpanded
      />
    );

    const svg = container.querySelector('svg[data-testid="minimap-svg"]')!;
    expect(svg).toBeInTheDocument();

    // No nested role="button" or tabIndex inside <svg role="img">
    expect(svg.querySelectorAll('[role="button"]')).toHaveLength(0);
    expect(svg.querySelectorAll('[tabindex]')).toHaveLength(0);

    // Mouse/touch click on adjacent SVG <g> still works
    const groups = svg.querySelectorAll('g');
    fireEvent.click(groups[1]);
    expect(onSelectNode).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'riverbank' })
    );

    // 1-column (maxX === minX === 0) viewBox is horizontally centered around x = 0
    const [vbX, , vbWidth] = (svg.getAttribute('viewBox') ?? '')
      .split(/\s+/)
      .map(Number);
    expect(vbX + vbWidth / 2).toBeCloseTo(0, 5);

    // scoutNote uses line-clamp-2 + leading-relaxed + full title tooltip (not truncate)
    const expectedNote =
      'ไพม่อน: ไพม่อนเห็นแสงไฟริบหรี่จากบ้านร้างหลังแนวยางและมีรอยเท้าเปียกอยู่ริมตลิ่ง';
    const noteEl = screen.getByText(expectedNote);
    expect(noteEl).toHaveAttribute('title', expectedNote);
    expect(noteEl.className).toContain('line-clamp-2');
    expect(noteEl.className).toContain('leading-relaxed');
    expect(noteEl.className).not.toContain('truncate');
  });

  it('resolveEndingSfx returns ending_sting_relief for banish_widow_true even at high tension', () => {
    expect(resolveEndingSfx('banish_widow_true', 95)).toBe('ending_sting_relief');
    expect(resolveEndingSfx('widow_trapped_bad', 95)).toBe('ending_sting_dark');
  });

  it('renders numbered dynamic zone tiles (1, 2...), kind labels, and quest strip', () => {
    const { container } = render(
      <MinimalMinimap
        sceneMap={makeSceneMap()}
        theme="fantasy-isekai"
        questText="กู้ระเบิดเวลาในห้องแล็บภายใน 5 นาที"
        minutesLeft={5}
        defaultExpanded
      />
    );

    expect(screen.getByText('QUEST')).toBeInTheDocument();
    expect(
      screen.getByText('กู้ระเบิดเวลาในห้องแล็บภายใน 5 นาที')
    ).toBeInTheDocument();
    expect(screen.getByText('เหลือ 5 นาที')).toBeInTheDocument();

    expect(screen.getByTestId('minimap-zone-canvas')).toBeInTheDocument();
    expect(screen.queryByTestId('minimap-pixel-bg')).not.toBeInTheDocument();

    const svg = container.querySelector('svg[data-testid="minimap-svg"]')!;
    expect(svg.querySelectorAll('rect').length).toBeGreaterThanOrEqual(4);
    expect(svg.textContent).toContain('1');
    expect(svg.textContent).toContain('2');
    expect(svg.textContent).toContain('กลางแจ้ง');
    expect(svg.textContent).toContain('ห้อง');
    expect(svg.textContent).toContain('ปากทางสวนยาง');
    expect(svg.textContent).toContain('กระท่อมรีดยาง');
  });

  it('uses DEFAULT_CUSTOM_BACKGROUND for any custom-* story regardless of theme or ambience', () => {
    expect(
      getStoryBackgroundImage({
        id: 'custom-horror-1',
        theme: 'classic-horror',
        ambience: 'room',
      })
    ).toBe(DEFAULT_CUSTOM_BACKGROUND);
  });

  it('renders per-player initial pins on map tiles and quest item counter badge in header', () => {
    const splitMap = makeSceneMap({
      items: [
        {
          id: 'item_key',
          name: 'กุญแจห้อง',
          nodeId: 'shack',
          status: 'carried',
        },
        {
          id: 'item_fuse',
          name: 'ฟิวส์สำรอง',
          nodeId: 'rubber_shed',
          status: 'spotted',
        },
      ],
      playerPositions: {
        นัท: 'entrance',
        Alice: 'shack',
        Bob: 'shack',
      },
    });

    const { container } = render(
      <MinimalMinimap sceneMap={splitMap} defaultExpanded />
    );

    const badge = screen.getByTestId('minimap-quest-items-badge');
    expect(badge).toHaveTextContent('ไอเทมเควส 1/2');

    const svg = container.querySelector('svg[data-testid="minimap-svg"]')!;
    expect(svg.textContent).toContain('น');
    expect(svg.textContent).toContain('A');
    expect(svg.textContent).toContain('B');
  });

  it('renders NPC and own armed trap markers while hiding other players traps', () => {
    const mapWithTraps = makeSceneMap({
      traps: [
        {
          id: 'trap_self',
          nodeId: 'shack',
          ownerCastId: 'cast_a',
          kind: 'alarm',
          armed: true,
        },
        {
          id: 'trap_other',
          nodeId: 'entrance',
          ownerCastId: 'cast_b',
          kind: 'snare',
          armed: true,
        },
        {
          id: 'trap_disarmed',
          nodeId: 'stream',
          ownerCastId: 'cast_a',
          kind: 'decoy',
          armed: false,
        },
      ],
    });

    const { container } = render(
      <MinimalMinimap
        sceneMap={mapWithTraps}
        defaultExpanded
        selfCastId="cast_a"
        npcs={[
          {
            id: 'npc_trader',
            name: 'ลุงร้านกาแฟ',
            nodeId: 'stream',
            archetype: 'trader',
            maxTurns: 2,
          },
        ]}
      />
    );

    const svg = container.querySelector('svg[data-testid="minimap-svg"]')!;
    expect(svg.querySelectorAll('[data-marker="npc"]')).toHaveLength(1);
    // Only own armed trap (trap_self) should render; trap_other and trap_disarmed must be hidden
    expect(svg.querySelectorAll('[data-marker="own-trap"]')).toHaveLength(1);
    expect(screen.getByText('NPC')).toBeInTheDocument();
    expect(screen.getByText('กับดักของคุณ')).toBeInTheDocument();
    expect(svg.textContent).toContain('ลุงร้านกาแฟ (พ่อค้า)');
    expect(svg.textContent).toContain('กับดักของคุณ: กับดักเสียง');
    expect(svg.textContent).not.toContain('กับดักขัง');
  });

  it('hides NPC and own-trap legend entries for legacy stories without npcs or traps', () => {
    render(<MinimalMinimap sceneMap={makeSceneMap()} defaultExpanded />);
    expect(screen.queryByText('NPC')).not.toBeInTheDocument();
    expect(screen.queryByText('กับดักของคุณ')).not.toBeInTheDocument();
  });
});
