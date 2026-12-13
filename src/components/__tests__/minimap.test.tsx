// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MinimalMinimap } from '@/components/stage/MinimalMinimap';
import { StageHeader } from '@/components/stage/StageHeader';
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
});
