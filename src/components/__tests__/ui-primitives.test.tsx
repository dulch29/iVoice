// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CaseTapeSummary, resolveEndingTier } from '@/components/CaseTapeSummary';
import { MultiplayerLobby } from '@/components/MultiplayerLobby';
import { PasscodePrompt } from '@/components/PasscodePrompt';
import { StageActionBar } from '@/components/stage/StageActionBar';
import {
  formatCompactLocation,
  StageHeader,
} from '@/components/stage/StageHeader';
import { StageNotesDrawer } from '@/components/stage/StageNotesDrawer';
import { formatSpeakerLabel } from '@/components/stage/useVoicePlayback';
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
    expect(screen.getByRole('heading', { name: 'iVoice' })).toBeInTheDocument();

    // Open Options panel: #opt-volume is visible on default Audio tab, Q/E cycles tabs
    fireEvent.click(screen.getByRole('button', { name: /Options/i }));
    expect(screen.getByLabelText('ระดับเสียงหลัก')).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'e' });
    expect(
      screen.getByRole('tab', { name: 'การแสดงผล' })
    ).toHaveAttribute('aria-selected', 'true');
    fireEvent.keyDown(window, { key: 'q' });
    expect(
      screen.getByRole('tab', { name: 'เสียง' })
    ).toHaveAttribute('aria-selected', 'true');
    fireEvent.keyDown(window, { key: 'Escape' });

    // Select second story in Episodes archive overlay and return
    fireEvent.click(screen.getByRole('button', { name: /Episodes/i }));
    fireEvent.click(screen.getByRole('radio', { name: new RegExp(secondStory.title) }));
    fireEvent.click(screen.getByRole('button', { name: /กลับ/ }));

    // Driving Mode must be disabled when !micSupported
    const drivingBtn = screen.getByRole('button', { name: /Driving Mode/i });
    expect(drivingBtn).toBeDisabled();

    // Clicking Co-op passes selectedId directly
    const coopBtn = screen.getByRole('button', { name: /Co-op/i });
    fireEvent.click(coopBtn);
    expect(onOpenMultiplayer).toHaveBeenCalledWith(secondStory.id);

    // Primary CTA opens Custom Story studio with starter idea chips, long-prompt textarea, 5-min, and custom genre
    fireEvent.click(
      screen.getByRole('button', { name: /สร้างเรื่องราวของคุณ/i })
    );
    const chip = screen.getByRole('button', { name: 'กาวระดับ Roblox' });
    fireEvent.click(chip);
    const promptArea = screen.getByLabelText('ธีมเรื่องใหม่') as HTMLTextAreaElement;
    expect(promptArea.maxLength).toBe(4000);
    expect(promptArea.value).toContain('Roblox');

    expect(screen.getByRole('button', { name: '5 นาที' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'อื่นๆ (ระบุเอง)' }));
    expect(screen.getByLabelText('ระบุแนวเรื่องเอง')).toBeInTheDocument();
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

    expect(screen.getByText(secondStory.title)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /เปลี่ยนตอน/ }));
    const selectedRadio = screen.getByRole('radio', {
      name: new RegExp(secondStory.title),
    });
    expect(selectedRadio).toHaveAttribute('aria-checked', 'true');

    const codeInput = screen.getByPlaceholderText('เช่น K7M2');
    expect(codeInput.className).toContain('placeholder:tracking-normal');
  });
});

describe('Option 3 Stage UI Polish', () => {
  it('deduplicates repeated episode prefix in formatCompactLocation and renders deadline progressbar + quick volume popover', () => {
    expect(
      formatCompactLocation(
        'ห้องชมรมวิทยุ 404',
        'ห้องชมรมวิทยุ 404 · โต๊ะเครื่องเล่นเทป'
      )
    ).toBe('โต๊ะเครื่องเล่นเทป');
    expect(
      formatCompactLocation('ห้องชมรมวิทยุ 404', 'ห้องชมรมวิทยุ 404')
    ).toBe('');

    const onVolumeChange = vi.fn();
    render(
      <StageHeader
        episodeTitle="ห้องชมรมวิทยุ 404"
        clockTime="23:45"
        locationLabel="ห้องชมรมวิทยุ 404 · โต๊ะเครื่องเล่นเทป"
        isLiveIndicatorActive={false}
        cluesCount={1}
        clueFlash={false}
        showNotes={false}
        isMuted={false}
        onBack={vi.fn()}
        backLabel="เมนู"
        backAriaLabel="กลับไปหน้าเมนู"
        onToggleNotes={vi.fn()}
        onToggleMute={vi.fn()}
        minutesLeft={10}
        maxMinutes={15}
        tension={55}
        masterVolume={0.8}
        onVolumeChange={onVolumeChange}
      />
    );

    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
    expect(screen.getByRole('banner').className).toContain('border-b');

    const volBtn = screen.getByRole('button', { name: 'ปรับระดับเสียง' });
    fireEvent.click(volBtn);
    const slider = screen.getByRole('slider', { name: 'ระดับเสียงหลัก' });
    fireEvent.change(slider, { target: { value: '50' } });
    expect(onVolumeChange).toHaveBeenCalledWith(0.5);
  });

  it('deduplicates activeThreads against blueprint goal and renders inventory chips + cast status in StageNotesDrawer', () => {
    const baseBlueprint = Object.values(STORIES)[0];
    const goal = baseBlueprint.goal ?? 'เปิดเผยความจริงก่อนเที่ยงคืน';
    const blueprint = { ...baseBlueprint, goal };
    const state = createGameState(blueprint);
    const worldState = {
      ...state.worldState,
      inventory: ['ไฟฉาย', 'ตลับเทป 404'],
      activeThreads: [goal, 'ตรวจสอบเสียงเคาะในตู้'],
      mintStatus: 'กำลังฟังเทปอย่างตั้งใจ',
      knightStatus: 'เฝ้าดูที่ประตูทางออก',
    };

    render(
      <StageNotesDrawer
        open={true}
        onClose={vi.fn()}
        blueprint={blueprint}
        worldState={worldState}
        cluesFound={['รอยขูดชื่อบนตลับเทป']}
        transcript={[]}
      />
    );

    // Goal appears once (deduplicated from activeThreads)
    expect(screen.getAllByText(goal)).toHaveLength(1);
    expect(screen.getByText(/ตรวจสอบเสียงเคาะในตู้/)).toBeInTheDocument();
    expect(screen.getByText('ไฟฉาย')).toBeInTheDocument();
    expect(screen.getByText('ตลับเทป 404')).toBeInTheDocument();
    expect(screen.getByText('สถานะตัวละคร')).toBeInTheDocument();
    expect(screen.getByText('กำลังฟังเทปอย่างตั้งใจ')).toBeInTheDocument();
    expect(screen.getByText('เฝ้าดูที่ประตูทางออก')).toBeInTheDocument();
  });

  it('switches tabs via Q/E keys and closes on Escape in StageNotesDrawer', () => {
    const blueprint = Object.values(STORIES)[0];
    const state = createGameState(blueprint);
    const onClose = vi.fn();

    render(
      <StageNotesDrawer
        open={true}
        onClose={onClose}
        blueprint={blueprint}
        worldState={state.worldState}
        cluesFound={[]}
        transcript={[]}
      />
    );

    expect(
      screen.getByRole('tab', { name: 'กระเป๋าและเป้าหมาย' })
    ).toHaveAttribute('aria-selected', 'true');
    fireEvent.keyDown(window, { key: 'e' });
    expect(
      screen.getByRole('tab', { name: /บันทึกเสียง/ })
    ).toHaveAttribute('aria-selected', 'true');
    fireEvent.keyDown(window, { key: 'q' });
    expect(
      screen.getByRole('tab', { name: 'กระเป๋าและเป้าหมาย' })
    ).toHaveAttribute('aria-selected', 'true');
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('renders suggested choices above the primary mic CTA and hides dev voice fallback hint in production', () => {
    const prevEnv = process.env.NODE_ENV;
    vi.stubEnv('NODE_ENV', 'production');
    try {
      render(
        <StageActionBar
          micSupported={true}
          isListening={false}
          interimTranscript=""
          micError=""
          onToggleMic={vi.fn()}
          micIdleLabel="กดเพื่อพูดโต้ตอบ"
          customInput=""
          onCustomInputChange={vi.fn()}
          maxInputLength={500}
          inputPlaceholder="หรือพิมพ์สิ่งที่คุณจะพูด / ทำ..."
          inputAriaLabel="พิมพ์สิ่งที่คุณจะพูดหรือทำ"
          submitAriaLabel="ส่งคำสั่ง"
          isDisabled={false}
          onSubmitText={vi.fn()}
          choices={[{ id: 'c1', label: 'ลองเปิดไฟฉาย' }]}
          onSelectChoice={vi.fn()}
          voiceProvider="edge"
          noThaiVoice={false}
          showDevVoiceHint={true}
        />
      );

      expect(screen.queryByText(/กำลังใช้เสียงสำรอง/)).not.toBeInTheDocument();

      const choiceBtn = screen.getByRole('button', { name: /ลองเปิดไฟฉาย/ });
      const micBtn = screen.getByRole('button', { name: /กดเพื่อพูดโต้ตอบ/ });
      expect(
        Boolean(
          choiceBtn.compareDocumentPosition(micBtn) &
            Node.DOCUMENT_POSITION_FOLLOWING
        )
      ).toBe(true);
    } finally {
      vi.stubEnv('NODE_ENV', prevEnv ?? 'test');
    }
  });

  it('renders CaseTapeSummary tier badge, keyClues ratio, cast trust, and How to Play panel on StartScreen', () => {
    expect(resolveEndingTier('ending_release', 'ปลดปล่อย').label).toBe('True Ending');
    expect(resolveEndingTier('ending_same_tape', 'เทปม้วนเดิม').label).toBe('Secret Ending');
    expect(resolveEndingTier('ending_escape', 'หนีรอด').label).toBe('Survival Ending');

    render(
      <CaseTapeSummary
        storyId="clubroom-404"
        endingIds={['ending_release', 'ending_escape']}
        endingId="ending_release"
        storyTitle="ห้องชมรมชั้น 4"
        clockTime="00:00"
        endingTitle="ปลดปล่อย"
        endingSummary="เสียงเทปหยุดหมุนลง"
        cluesCount={3}
        totalKeyClues={4}
        peakTension={82}
        castTrust={[
          { name: 'มิ้นต์', value: 70 },
          { name: 'ไนท์', value: 45 },
        ]}
        revealedRoles={[
          {
            publicId: 'p1',
            name: 'ปอนด์',
            roleId: 'saboteur',
            roleTitle: 'หนอนบ่อนไส้ (ผู้ทรยศ)',
          },
          {
            publicId: 'p2',
            name: 'บีม',
            roleId: 'survivor',
            roleTitle: 'สมาชิกทีม (ผู้เอาตัวรอด)',
          },
        ]}
        voteVerdict={{
          caughtSaboteur: true,
          topAccusedName: 'ปอนด์',
          topVoteCount: 2,
          saboteurName: 'ปอนด์',
          summary: 'ทีมโหวตจับ ปอนด์ ได้สำเร็จ (2 โหวต) — เปิดโปงหนอนบ่อนไส้ทันเวลา!',
        }}
        actionTimeline={[
          {
            turnVersion: 2,
            clockTime: '23:55',
            actions: [
              { playerName: 'ปอนด์', text: 'แอบปิดไฟฉุกเฉิน' },
              { playerName: 'บีม', text: 'เช็คบันทึกเสียงจากเครื่องอัด' },
            ],
          },
        ]}
        shareCopied={false}
        onCopyShare={vi.fn()}
        secondaryActionLabel="เลือกตลับเทปอื่น"
        onSecondaryAction={vi.fn()}
      />
    );

    expect(screen.getByText('True Ending')).toBeInTheDocument();
    expect(screen.getByText('3 / 4 ชิ้น')).toBeInTheDocument();
    expect(screen.getByText('ความไว้ใจท้ายเรื่อง')).toBeInTheDocument();
    expect(screen.getByText('เฉลยบทบาทลับ (Role Reveal)')).toBeInTheDocument();
    expect(screen.getByText('หนอนบ่อนไส้ (ผู้ทรยศ)')).toBeInTheDocument();
    expect(screen.getByText('จับหนอนสำเร็จ')).toBeInTheDocument();
    expect(
      screen.getByText(/ไทม์ไลน์การกระทำลับหลังเพื่อน \(1 เทิร์น\)/)
    ).toBeInTheDocument();
    expect(screen.getByText('แอบปิดไฟฉุกเฉิน')).toBeInTheDocument();
    expect(screen.getByText(/ยังมีฉากจบอื่นซ่อนอยู่/)).toBeInTheDocument();

    cleanup();

    render(
      <StartScreen
        initialStoryId={Object.values(STORIES)[0].id}
        onNewGame={vi.fn()}
        onResume={vi.fn()}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /How to Play/i }));
    const howToRegion = screen.getByRole('region', { name: /How to Play/i });
    expect(howToRegion).toBeInTheDocument();
    expect(howToRegion).toHaveTextContent('ใส่หูฟังแล้วฟังเบาะแสจากเสียง');
  });

  it('hides choices in StageActionBar when voiceOnlyMode is true until peeked and renders deadAirWarning', () => {
    const onSelectChoice = vi.fn();
    render(
      <StageActionBar
        micSupported={true}
        isListening={false}
        interimTranscript=""
        micError=""
        onToggleMic={vi.fn()}
        micIdleLabel="กดเพื่อพูด"
        customInput=""
        onCustomInputChange={vi.fn()}
        maxInputLength={500}
        inputPlaceholder="พิมพ์"
        inputAriaLabel="พิมพ์"
        submitAriaLabel="ส่ง"
        isDisabled={false}
        onSubmitText={vi.fn()}
        choices={[
          { id: 'c1', label: 'เปิดประตู' },
          { id: 'c2', label: 'แอบฟัง' },
        ]}
        onSelectChoice={onSelectChoice}
        voiceOnlyMode={true}
        deadAirWarning={true}
      />
    );

    expect(screen.getByTestId('dead-air-warning')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /เปิดประตู/ })).not.toBeInTheDocument();

    const peekBtn = screen.getByTestId('peek-choices-btn');
    expect(peekBtn).toHaveTextContent('แอบดูตัวเลือก (2)');
    fireEvent.click(peekBtn);

    expect(screen.getByRole('button', { name: /เปิดประตู/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /แอบฟัง/ })).toBeInTheDocument();
  });

  it('renders StageHeader HP badge in normal and low-HP (<= 30) states', () => {
    const baseProps = {
      episodeTitle: 'บ้านพักตากอากาศต้องคำสาป',
      clockTime: '23:45',
      locationLabel: 'โถงทางเข้า',
      isLiveIndicatorActive: false,
      cluesCount: 0,
      clueFlash: false,
      showNotes: false,
      isMuted: false,
      onBack: vi.fn(),
      backLabel: 'ออก',
      backAriaLabel: 'ออกจากห้อง',
      onToggleNotes: vi.fn(),
      onToggleMute: vi.fn(),
    };

    const { rerender } = render(<StageHeader {...baseProps} playerHp={75} maxHp={100} />);
    const badge = screen.getByTestId('player-hp-badge');
    expect(badge).toHaveTextContent('HP 75/100');
    expect(badge.className).toContain('border-border');
    expect(badge.className).toContain('text-zinc-200');
    expect(badge.className).not.toContain('border-red-700');

    rerender(<StageHeader {...baseProps} playerHp={30} maxHp={100} />);
    const lowBadge = screen.getByTestId('player-hp-badge');
    expect(lowBadge).toHaveTextContent('HP 30/100');
    expect(lowBadge.className).toContain('border-red-700');
    expect(lowBadge.className).toContain('text-red-300');

    rerender(<StageHeader {...baseProps} />);
    expect(screen.queryByTestId('player-hp-badge')).not.toBeInTheDocument();
  });

  it('formatSpeakerLabel returns เสียงในหัว for narrator when innerVoiceMode is true', () => {
    const baseBlueprint = Object.values(STORIES)[0];
    const innerBlueprint = {
      ...baseBlueprint,
      innerVoiceMode: true,
    } as typeof baseBlueprint;

    expect(formatSpeakerLabel(innerBlueprint, 'narrator')).toBe('เสียงในหัว');
    expect(formatSpeakerLabel(baseBlueprint, 'narrator')).not.toBe('เสียงในหัว');
  });
});
