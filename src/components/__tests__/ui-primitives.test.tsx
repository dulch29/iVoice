// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MultiplayerLobby } from '@/components/MultiplayerLobby';
import { PasscodePrompt } from '@/components/PasscodePrompt';
import { StartScreen } from '@/components/StartScreen';
import { TypewriterSubtitle } from '@/components/TypewriterSubtitle';
import { buildShareText } from '@/lib/share';
import {
  deleteCustomStory,
  getCustomStoryById,
  saveCustomStory,
} from '@/lib/storage/progress';
import { STORIES } from '@/stories/registry';
import { createGameState } from '@/stories/state';

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  window.sessionStorage.clear();
  vi.restoreAllMocks();
});

describe('TypewriterSubtitle', () => {
  it('does NOT reveal horror text while isAudioActive is false, and reveals when true', () => {
    const line = 'เสียงเคาะประตูดังขึ้นสามครั้งจากด้านในตู้เสื้อผ้า';
    const { rerender } = render(
      <TypewriterSubtitle
        text={line}
        isPlaying={true}
        isAudioActive={false}
        instant={true}
      />
    );

    expect(screen.queryByText(line)).not.toBeInTheDocument();

    rerender(
      <TypewriterSubtitle
        text={line}
        isPlaying={true}
        isAudioActive={true}
        instant={true}
      />
    );

    const liveRegion = document.querySelector('[aria-live="polite"]');
    expect(liveRegion).not.toBeNull();
    expect(liveRegion?.textContent).toBe(line);
  });
});

describe('PasscodePrompt', () => {
  it('closes on Escape keydown and backdrop click, and auto-focuses input', () => {
    const onSubmit = vi.fn();
    const onCancel = vi.fn();

    render(<PasscodePrompt onSubmit={onSubmit} onCancel={onCancel} />);

    const input = screen.getByLabelText('รหัสผ่านเข้าเล่น');
    expect(input).toHaveFocus();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onCancel).toHaveBeenCalledTimes(1);

    const dialog = screen.getByRole('dialog');
    fireEvent.click(dialog);
    expect(onCancel).toHaveBeenCalledTimes(2);
  });
});

describe('buildShareText (share.ts)', () => {
  it('uses neutral ending time wording on death ending and omits empty endingTitle', () => {
    const blueprint = Object.values(STORIES)[0];
    const baseState = createGameState(blueprint);

    const deathText = buildShareText(
      blueprint,
      {
        ...baseState,
        clockTime: '02:14',
        ended: true,
        endingTitle: 'หายไปในความมืด (Bad Ending)',
      },
      'https://ivoice.test'
    );

    expect(deathText).not.toContain('รอดถึงเวลา');
    expect(deathText).toContain('จบเหตุการณ์เวลา 02:14 น.');
    expect(deathText).toContain('ฉากจบ: หายไปในความมืด');
    expect(deathText).not.toContain('(Bad Ending)');

    const emptyEndingText = buildShareText(
      blueprint,
      {
        ...baseState,
        clockTime: '01:40',
        ended: true,
        endingTitle: '',
      },
      'https://ivoice.test'
    );

    expect(emptyEndingText).toContain('จบเหตุการณ์เวลา 01:40 น.');
    expect(emptyEndingText).not.toContain('ฉากจบ:');
  });
});

describe('StartScreen', () => {
  beforeEach(() => {
    // Ensure SpeechRecognition is absent so micSupported === false
    delete (window as unknown as Record<string, unknown>).SpeechRecognition;
    delete (window as unknown as Record<string, unknown>).webkitSpeechRecognition;
  });

  it('disables Driving Mode when mic is unsupported and passes selectedId to onOpenMultiplayer', () => {
    const storyList = Object.values(STORIES);
    const firstStory = storyList[0];
    const secondStory = storyList[1] ?? storyList[0];
    const onOpenMultiplayer = vi.fn();

    render(
      <StartScreen
        initialStoryId={firstStory.id}
        onNewGame={vi.fn()}
        onResume={vi.fn()}
        onOpenMultiplayer={onOpenMultiplayer}
      />
    );

    // No fake language pill or decorative REC · IVOICE
    expect(screen.queryByText('ไทย (TH)')).not.toBeInTheDocument();
    expect(screen.queryByText('REC · IVOICE')).not.toBeInTheDocument();

    // Select second story in Episodes panel
    fireEvent.click(screen.getByRole('button', { name: /Episodes/i }));
    fireEvent.click(screen.getByRole('radio', { name: new RegExp(secondStory.title) }));

    // Go back and open Mode panel
    fireEvent.click(screen.getByRole('button', { name: /กลับ/ }));
    fireEvent.click(screen.getByRole('button', { name: /Mode/i }));

    // Driving Mode must be disabled when !micSupported
    const drivingBtn = screen.getByRole('button', { name: /Driving Mode/i });
    expect(drivingBtn).toBeDisabled();

    // Clicking Co-op passes selectedId
    const coopBtn = screen.getByRole('button', { name: /Co-op/i });
    fireEvent.click(coopBtn);
    expect(onOpenMultiplayer).toHaveBeenCalledWith(secondStory.id);
  });
});

describe('deleteCustomStory', () => {
  it('deletes a custom story from localStorage', () => {
    const blueprint = {
      ...Object.values(STORIES)[0],
      id: 'custom-test-tape',
      title: 'เทปทดสอบ',
    };
    saveCustomStory(blueprint);
    expect(getCustomStoryById('custom-test-tape')?.title).toBe('เทปทดสอบ');

    deleteCustomStory('custom-test-tape');
    expect(getCustomStoryById('custom-test-tape')).toBeUndefined();
  });
});

describe('MultiplayerLobby', () => {
  it('accepts optional initialStoryId and keeps Thai placeholder readable', () => {
    const storyList = Object.values(STORIES);
    const secondStory = storyList[1] ?? storyList[0];

    render(
      <MultiplayerLobby
        initialStoryId={secondStory.id}
        onBack={vi.fn()}
        onUnlockAudio={vi.fn().mockResolvedValue(undefined)}
        onEnterStage={vi.fn()}
      />
    );

    const selectedRadio = screen.getByRole('radio', {
      name: new RegExp(secondStory.title),
    });
    expect(selectedRadio).toHaveAttribute('aria-checked', 'true');

    fireEvent.click(screen.getByRole('tab', { name: /เข้าห้องด้วยรหัส/ }));
    const codeInput = screen.getByPlaceholderText('เช่น K7M2');
    expect(codeInput.className).toContain('placeholder:tracking-normal');
  });
});
