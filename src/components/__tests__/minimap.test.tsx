// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MinimalMinimap } from '@/components/stage/MinimalMinimap';
import { StageHeader } from '@/components/stage/StageHeader';
import { resolveEndingSfx } from '@/components/stage/useVoicePlayback';
import { getGameOptions, updateGameOptions } from '@/lib/storage/options';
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

  it('renders visualMode toggle button in StageHeader, reflects aria-pressed, and calls onToggleVisualMode on click', () => {
    const onToggleVisualMode = vi.fn();

    const { rerender } = render(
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
        onToggleMute={vi.fn()}
        visualMode="visual-minimap"
        onToggleVisualMode={onToggleVisualMode}
      />
    );

    const toggleVisualBtn = screen.getByRole('button', {
      name: /ภาพ\+แมพ|เสียงล้วน|โหมดแสดงผล/,
    });
    expect(toggleVisualBtn).toHaveAttribute('aria-pressed', 'true');
    expect(toggleVisualBtn).toHaveTextContent('ภาพ+แมพ');

    fireEvent.click(toggleVisualBtn);
    expect(onToggleVisualMode).toHaveBeenCalledTimes(1);

    rerender(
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
        onToggleMute={vi.fn()}
        visualMode="audio-only"
        onToggleVisualMode={onToggleVisualMode}
      />
    );

    const audioOnlyBtn = screen.getByRole('button', {
      name: /ภาพ\+แมพ|เสียงล้วน|โหมดแสดงผล/,
    });
    expect(audioOnlyBtn).toHaveAttribute('aria-pressed', 'false');
    expect(audioOnlyBtn).toHaveTextContent('เสียงล้วน');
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
});
