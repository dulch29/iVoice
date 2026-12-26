'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Mic, MicOff, Volume2 } from 'lucide-react';
import { VisualModeToggle } from '@/components/stage/VisualModeToggle';
import { Button } from '@/components/ui/button';
import {
  CornerBrackets,
  FocusBrackets,
  KeycapBar,
  KeycapHint,
} from '@/components/ui/game-frame';
import { updateGameOptions, type GameOptions } from '@/lib/storage/options';
import { cn } from '@/lib/utils';

type OptionsTab = 'audio' | 'display' | 'gameplay';

const OPTIONS_TABS: readonly { id: OptionsTab; label: string }[] = [
  { id: 'audio', label: 'เสียง' },
  { id: 'display', label: 'การแสดงผล' },
  { id: 'gameplay', label: 'การเล่น' },
];

type SettingKey =
  | 'volume'
  | 'ambience'
  | 'test-sound'
  | 'visual-mode'
  | 'vhs'
  | 'driving'
  | 'running'
  | 'enhanced-stt'
  | 'voice-only'
  | 'mic'
  | 'shortcuts';

const SETTING_INFO: Record<
  SettingKey,
  { title: string; description: string }
> = {
  volume: {
    title: 'ระดับเสียงหลัก (Master Volume)',
    description:
      'ควบคุมความดังรวมของเสียงพากย์ตัวละคร ซาวด์เอฟเฟกต์ และเสียงบรรยากาศทั้งหมดในเกม',
  },
  ambience: {
    title: 'เสียงบรรยากาศหน้าเมนู',
    description:
      'เปิดหรือปิดเสียงฝนคลอเบาๆ และเสียงคลิกเทประหว่างเลือกเรื่องบนหน้าหลัก',
  },
  'test-sound': {
    title: 'ทดสอบเสียงระบบ',
    description:
      'กดเพื่อลองฟังเสียงคลิกตอบสนองและเช็กความดังของระบบเสียงในเบราว์เซอร์ของคุณ',
  },
  'visual-mode': {
    title: 'โหมดการแสดงผล',
    description:
      'เลือกระหว่าง "เสียงล้วน" ที่ปิดภาพเพื่อให้โฟกัสกับเสียง 100% หรือ "ภาพ + แผนที่" เพื่อดูฉากและแผนที่ย่อ',
  },
  vhs: {
    title: 'เอฟเฟกต์ภาพ VHS / Scanlines',
    description:
      'เพิ่มเส้นสแกนไลน์และแถบเทปด้านบนเพื่อให้บรรยากาศแบบเทปบันทึกเสียงระทึกขวัญ',
  },
  driving: {
    title: 'เปิดโหมดขับรถอัตโนมัติ',
    description:
      'เริ่มเล่นแบบแฮนด์ฟรีทุกครั้งในโหมด Solo (ต้องใช้เบราว์เซอร์ที่รองรับไมโครโฟน Web Speech)',
  },
  running: {
    title: 'เปิดโหมดวิ่งอัตโนมัติ (Running Mode)',
    description:
      'เริ่มเล่นแบบแฮนด์ฟรีจังหวะกระชับ เหมาะกับใส่หูฟังวิ่ง มีเสียงเตือนไมค์ จังหวะสปรินต์ และสั่ง "อ่านตัวเลือก" / "ข้อ 1–3" ด้วยเสียงได้',
  },
  'enhanced-stt': {
    title: 'โหมดจับเสียงพูดแม่นยำสูง (Enhanced STT)',
    description:
      'ส่งเสียงผ่านระบบตัดเสียงรบกวนและคำศัพท์เฉพาะของฉากไปยังเซิร์ฟเวอร์ STT เพื่อจับคำไทยได้ชัดขึ้น (สลับกลับ Web Speech อัตโนมัติหากไม่พร้อม)',
  },
  'voice-only': {
    title: 'โหมดพูดล้วน + แรงกดดันความเงียบ (Voice-First)',
    description:
      'ซ่อนปุ่มตัวเลือกไว้ก่อนเพื่อเน้นการพูดโต้ตอบจริง และขึ้นสัญญาณเตือน DEAD AIR เมื่อเงียบเกิน 10 วินาที',
  },
  mic: {
    title: 'สถานะไมโครโฟน',
    description:
      'ตรวจสอบความพร้อมของ Web Speech API สำหรับการโต้ตอบด้วยเสียงพูดจริง',
  },
  shortcuts: {
    title: 'คีย์ลัดควบคุมเกม',
    description:
      'ใช้คีย์บอร์ดควบคุมเมนู เลือกคำตอบ กดค้างเพื่อพูด และเปิดแฟ้มบันทึกได้ทันที',
  },
};

const DEFAULT_KEY_BY_TAB: Record<OptionsTab, SettingKey> = {
  audio: 'volume',
  display: 'visual-mode',
  gameplay: 'driving',
};

function InlineStepper({
  value,
  disabled = false,
  offLabel = 'ปิด',
  onLabel = 'เปิด',
  onSelect,
  ariaLabelPrefix,
}: {
  value: boolean;
  disabled?: boolean;
  offLabel?: string;
  onLabel?: string;
  onSelect: (next: boolean) => void;
  ariaLabelPrefix: string;
}) {
  return (
    <div
      role="group"
      aria-label={ariaLabelPrefix}
      className="inline-flex shrink-0 items-center gap-3 text-xs"
    >
      <button
        type="button"
        disabled={disabled}
        aria-pressed={!value}
        onClick={() => onSelect(false)}
        className="inline-flex min-h-[44px] cursor-pointer items-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40"
      >
        <span
          className={cn(
            'border-b-2 pb-0.5 transition-colors duration-150',
            !value
              ? 'border-accent font-medium text-foreground'
              : 'border-transparent text-muted-foreground hover:text-foreground'
          )}
        >
          {offLabel}
        </span>
      </button>
      <span aria-hidden="true" className="h-3 w-px bg-border/80" />
      <button
        type="button"
        disabled={disabled}
        aria-pressed={value}
        onClick={() => onSelect(true)}
        className="inline-flex min-h-[44px] cursor-pointer items-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40"
      >
        <span
          className={cn(
            'border-b-2 pb-0.5 transition-colors duration-150',
            value
              ? 'border-accent font-medium text-foreground'
              : 'border-transparent text-muted-foreground hover:text-foreground'
          )}
        >
          {onLabel}
        </span>
      </button>
    </div>
  );
}

export interface GameOptionsPanelProps {
  options: GameOptions;
  micSupported: boolean;
  onVolumeSlider: (volume: number) => void;
  onToggleMenuAmbience: (next: boolean) => void;
  onToggleVhs: (next: boolean) => void;
  onToggleDriving: (next: boolean) => void;
  onToggleVoiceOnly?: (next: boolean) => void;
  onClose: () => void;
  onUiClick?: (type: 'hover' | 'select' | 'back') => void;
}

export function GameOptionsPanel({
  options,
  micSupported,
  onVolumeSlider,
  onToggleMenuAmbience,
  onToggleVhs,
  onToggleDriving,
  onToggleVoiceOnly,
  onClose,
  onUiClick,
}: GameOptionsPanelProps) {
  const [activeTab, setActiveTab] = useState<OptionsTab>('audio');
  const [hoveredKey, setHoveredKey] = useState<SettingKey>('volume');
  const [testMeterActive, setTestMeterActive] = useState(false);
  const meterTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const selectTab = useCallback(
    (tab: OptionsTab) => {
      onUiClick?.('hover');
      setActiveTab(tab);
      setHoveredKey(DEFAULT_KEY_BY_TAB[tab]);
    },
    [onUiClick]
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        if (target.getAttribute('type') !== 'range') return;
      }

      if (e.key === 'q' || e.key === 'Q') {
        e.preventDefault();
        const idx = OPTIONS_TABS.findIndex((t) => t.id === activeTab);
        const prev =
          OPTIONS_TABS[(idx - 1 + OPTIONS_TABS.length) % OPTIONS_TABS.length];
        if (prev) selectTab(prev.id);
      } else if (e.key === 'e' || e.key === 'E') {
        e.preventDefault();
        const idx = OPTIONS_TABS.findIndex((t) => t.id === activeTab);
        const next = OPTIONS_TABS[(idx + 1) % OPTIONS_TABS.length];
        if (next) selectTab(next.id);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeTab, selectTab]);

  useEffect(() => {
    return () => {
      if (meterTimerRef.current) clearTimeout(meterTimerRef.current);
    };
  }, []);

  const handleTestSound = () => {
    onUiClick?.('select');
    setTestMeterActive(true);
    if (meterTimerRef.current) clearTimeout(meterTimerRef.current);
    meterTimerRef.current = setTimeout(() => setTestMeterActive(false), 450);
  };

  const volumePct = Math.round(options.masterVolume * 100);
  const info = SETTING_INFO[hoveredKey];

  const rowClasses = (key: SettingKey) =>
    cn(
      'group relative flex items-center justify-between gap-3 border px-3.5 py-2.5 transition-colors duration-150',
      hoveredKey === key
        ? 'border-accent bg-[#16161b]'
        : 'border-border/70 bg-[#0d0d11] hover:border-border'
    );

  return (
    <div className="flex flex-col gap-5 text-sm">
      {/* Top Bar: Back + [Q] Tabs [E] */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/80 pb-3">
        <div className="flex items-center gap-3">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label="กลับ"
            onClick={onClose}
            className="min-h-[44px] px-2 text-xs text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>กลับ</span>
          </Button>
          <h2 className="font-serif text-xl font-semibold tracking-wide text-foreground sm:text-2xl">
            ตั้งค่า (Options)
          </h2>
        </div>

        <div className="flex items-center gap-2">
          <kbd className="hidden rounded-[2px] border border-border bg-[#09090b] px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground sm:inline-block">
            Q
          </kbd>
          <div
            role="tablist"
            aria-label="หมวดหมู่ตั้งค่า"
            className="flex items-center gap-1 sm:gap-3"
          >
            {OPTIONS_TABS.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => selectTab(tab.id)}
                  className="inline-flex min-h-[44px] cursor-pointer items-center px-2 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span
                    className={cn(
                      'border-b-2 pb-1 transition-colors duration-150',
                      active
                        ? 'border-accent font-semibold text-foreground'
                        : 'border-transparent text-muted-foreground hover:text-foreground'
                    )}
                  >
                    {tab.label}
                  </span>
                </button>
              );
            })}
          </div>
          <kbd className="hidden rounded-[2px] border border-border bg-[#09090b] px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground sm:inline-block">
            E
          </kbd>
        </div>
      </div>

      {/* Split Body: Left Controls + Right Contextual Inspector */}
      <div className="grid grid-cols-1 gap-6 md:grid-cols-12">
        <div className="flex flex-col gap-2.5 md:col-span-7">
          {activeTab === 'audio' && (
            <>
              {/* Master Volume Flat Block Meter */}
              <div
                onMouseEnter={() => setHoveredKey('volume')}
                onFocus={() => setHoveredKey('volume')}
                className={cn(rowClasses('volume'), 'flex-col items-stretch gap-2.5 py-3')}
              >
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="opt-volume"
                    className="flex items-center gap-2 text-xs font-medium text-foreground"
                  >
                    <FocusBrackets active={hoveredKey === 'volume'} />
                    <Volume2
                      className="h-3.5 w-3.5 text-muted-foreground"
                      aria-hidden="true"
                    />
                    <span>ระดับเสียงหลัก (Master Volume)</span>
                  </label>
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono text-xs font-semibold text-foreground tabular-nums">
                      {volumePct}%
                    </span>
                    <span
                      aria-hidden="true"
                      className={cn(
                        'font-mono text-xs text-accent transition-[transform,opacity] duration-150',
                        hoveredKey === 'volume'
                          ? 'translate-x-0 opacity-100'
                          : 'translate-x-1 opacity-0'
                      )}
                    >
                      ◂
                    </span>
                  </div>
                </div>

                <div className="relative flex h-6 w-full items-center border border-border bg-[#09090b]">
                  <div
                    aria-hidden="true"
                    className="h-full w-full origin-left bg-accent/85 transition-transform duration-100 ease-out"
                    style={{
                      transform: `scaleX(${Math.max(0, Math.min(1, options.masterVolume))})`,
                    }}
                  />
                  <input
                    id="opt-volume"
                    type="range"
                    min={0}
                    max={100}
                    value={volumePct}
                    onChange={(e) =>
                      onVolumeSlider(Number(e.target.value) / 100)
                    }
                    aria-label="ระดับเสียงหลัก"
                    className="ivoice-meter-range absolute inset-0 h-full w-full cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                </div>
              </div>

              {/* Menu Ambience Inline Stepper */}
              <div
                onMouseEnter={() => setHoveredKey('ambience')}
                onFocus={() => setHoveredKey('ambience')}
                className={rowClasses('ambience')}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <FocusBrackets active={hoveredKey === 'ambience'} />
                  <span className="truncate text-xs font-medium text-foreground">
                    เสียงบรรยากาศหน้าเมนู
                  </span>
                </div>
                <InlineStepper
                  value={options.menuAmbience}
                  ariaLabelPrefix="สลับเสียงบรรยากาศหน้าเมนู"
                  onSelect={(next) => {
                    if (next !== options.menuAmbience) {
                      onToggleMenuAmbience(next);
                    }
                  }}
                />
              </div>

              {/* System Sound Test Row */}
              <div
                onMouseEnter={() => setHoveredKey('test-sound')}
                onFocus={() => setHoveredKey('test-sound')}
                className={rowClasses('test-sound')}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <FocusBrackets active={hoveredKey === 'test-sound'} />
                  <span className="truncate text-xs font-medium text-foreground">
                    ทดสอบเสียงระบบ
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  <div
                    aria-hidden="true"
                    className="h-2 w-16 overflow-hidden border border-border bg-[#09090b]"
                  >
                    <div
                      className="h-full w-full origin-left bg-accent transition-transform duration-200 ease-out"
                      style={{
                        transform: `scaleX(${testMeterActive ? 1 : 0.15})`,
                      }}
                    />
                  </div>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={handleTestSound}
                    className="min-h-[44px] px-3 text-xs"
                  >
                    ลองเสียง
                  </Button>
                </div>
              </div>
            </>
          )}

          {activeTab === 'display' && (
            <>
              <div
                onMouseEnter={() => setHoveredKey('visual-mode')}
                onFocus={() => setHoveredKey('visual-mode')}
                className={rowClasses('visual-mode')}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <FocusBrackets active={hoveredKey === 'visual-mode'} />
                  <span className="truncate text-xs font-medium text-foreground">
                    โหมดการแสดงผล
                  </span>
                </div>
                <VisualModeToggle
                  variant="minimal"
                  onSelect={() => onUiClick?.('select')}
                />
              </div>

              <div
                onMouseEnter={() => setHoveredKey('vhs')}
                onFocus={() => setHoveredKey('vhs')}
                className={rowClasses('vhs')}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <FocusBrackets active={hoveredKey === 'vhs'} />
                  <span className="truncate text-xs font-medium text-foreground">
                    เอฟเฟกต์ภาพ VHS / Scanlines
                  </span>
                </div>
                <InlineStepper
                  value={options.vhsEffects}
                  ariaLabelPrefix="สลับเอฟเฟกต์ภาพ VHS"
                  onSelect={(next) => {
                    if (next !== options.vhsEffects) {
                      onToggleVhs(next);
                    }
                  }}
                />
              </div>
            </>
          )}

          {activeTab === 'gameplay' && (
            <>
              <div
                onMouseEnter={() => setHoveredKey('driving')}
                onFocus={() => setHoveredKey('driving')}
                className={rowClasses('driving')}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <FocusBrackets active={hoveredKey === 'driving'} />
                  <span className="truncate text-xs font-medium text-foreground">
                    เปิดโหมดขับรถอัตโนมัติ
                  </span>
                </div>
                <InlineStepper
                  value={options.defaultDrivingMode}
                  disabled={!micSupported}
                  ariaLabelPrefix="สลับเปิดโหมดขับรถอัตโนมัติ"
                  onSelect={(next) => {
                    if (next !== options.defaultDrivingMode) {
                      onToggleDriving(next);
                    }
                  }}
                />
              </div>

              <div
                onMouseEnter={() => setHoveredKey('running')}
                onFocus={() => setHoveredKey('running')}
                className={rowClasses('running')}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <FocusBrackets active={hoveredKey === 'running'} />
                  <span className="truncate text-xs font-medium text-foreground">
                    เปิดโหมดวิ่งอัตโนมัติ (Running Mode)
                  </span>
                </div>
                <InlineStepper
                  value={options.defaultRunningMode}
                  disabled={!micSupported}
                  ariaLabelPrefix="สลับเปิดโหมดวิ่งอัตโนมัติ"
                  onSelect={(next) => {
                    if (next !== options.defaultRunningMode) {
                      onUiClick?.('select');
                      updateGameOptions({ defaultRunningMode: next });
                    }
                  }}
                />
              </div>

              <div
                onMouseEnter={() => setHoveredKey('enhanced-stt')}
                onFocus={() => setHoveredKey('enhanced-stt')}
                className={rowClasses('enhanced-stt')}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <FocusBrackets active={hoveredKey === 'enhanced-stt'} />
                  <span className="truncate text-xs font-medium text-foreground">
                    จับเสียงพูดแม่นยำสูง (Enhanced STT)
                  </span>
                </div>
                <InlineStepper
                  value={options.enhancedStt}
                  ariaLabelPrefix="สลับโหมดจับเสียงพูดแม่นยำสูง"
                  onSelect={(next) => {
                    if (next !== options.enhancedStt) {
                      onUiClick?.('select');
                      updateGameOptions({ enhancedStt: next });
                    }
                  }}
                />
              </div>

              <div
                onMouseEnter={() => setHoveredKey('voice-only')}
                onFocus={() => setHoveredKey('voice-only')}
                className={rowClasses('voice-only')}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <FocusBrackets active={hoveredKey === 'voice-only'} />
                  <span className="truncate text-xs font-medium text-foreground">
                    โหมดพูดล้วน (Voice-First / Dead Air)
                  </span>
                </div>
                <InlineStepper
                  value={options.voiceOnlyMode}
                  ariaLabelPrefix="สลับโหมดพูดล้วน"
                  onSelect={(next) => {
                    if (next !== options.voiceOnlyMode) {
                      if (onToggleVoiceOnly) {
                        onToggleVoiceOnly(next);
                      } else {
                        onUiClick?.('select');
                        updateGameOptions({ voiceOnlyMode: next });
                      }
                    }
                  }}
                />
              </div>

              <div
                onMouseEnter={() => setHoveredKey('mic')}
                onFocus={() => setHoveredKey('mic')}
                className={rowClasses('mic')}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <FocusBrackets active={hoveredKey === 'mic'} />
                  <span className="truncate text-xs font-medium text-foreground">
                    สถานะไมโครโฟน
                  </span>
                </div>
                <span className="inline-flex items-center gap-2 text-xs text-muted-foreground">
                  {micSupported ? (
                    <Mic className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                  ) : (
                    <MicOff
                      className="h-3.5 w-3.5 text-muted-foreground"
                      aria-hidden="true"
                    />
                  )}
                  {micSupported
                    ? 'พร้อมใช้งาน (Web Speech)'
                    : 'ไม่รองรับ (ใช้พิมพ์ได้)'}
                </span>
              </div>

              <div
                onMouseEnter={() => setHoveredKey('shortcuts')}
                onFocus={() => setHoveredKey('shortcuts')}
                className={cn(rowClasses('shortcuts'), 'flex-col items-stretch gap-2.5')}
              >
                <div className="flex items-center gap-2">
                  <FocusBrackets active={hoveredKey === 'shortcuts'} />
                  <span className="text-xs font-medium text-foreground">
                    คีย์ลัดควบคุมเกม
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-x-4 gap-y-2 pl-4 text-xs">
                  <KeycapHint keys="↑/↓" label="เลือกเมนู" />
                  <KeycapHint keys="Q/E" label="สลับแท็บ" />
                  <KeycapHint keys="1–3" label="เลือกคำตอบ" />
                  <KeycapHint keys="Space" label="กดค้างพูด" />
                  <KeycapHint keys="N" label="เปิด/ปิดบันทึก" />
                  <KeycapHint keys="M" label="ปิด/เปิดเสียง" />
                </div>
              </div>
            </>
          )}
        </div>

        {/* Right Column: Contextual Inspector */}
        <aside className="relative flex flex-col justify-between gap-4 border border-border bg-[#09090b]/90 p-5 md:col-span-5">
          <CornerBrackets size="sm" />
          <div className="flex flex-col gap-2">
            <span className="font-mono text-[11px] tracking-[0.14em] text-accent uppercase">
              รายละเอียดการตั้งค่า
            </span>
            <h3 className="font-serif text-lg font-semibold text-foreground">
              {info.title}
            </h3>
            <p className="text-xs leading-relaxed text-muted-foreground">
              {info.description}
            </p>
          </div>

          <div className="border-t border-border/70 pt-3 text-xs text-muted-foreground">
            <div className="flex items-center justify-between">
              <span>ไมโครโฟน</span>
              <span
                className={cn(
                  'font-mono text-[11px]',
                  micSupported ? 'text-foreground' : 'text-muted-foreground'
                )}
              >
                {micSupported ? 'READY' : 'TEXT ONLY'}
              </span>
            </div>
          </div>
        </aside>
      </div>

      {/* Bottom Keycap Legend */}
      <KeycapBar className="hidden border-t border-border/60 pt-3 sm:flex">
        <KeycapHint keys="Q / E" label="สลับหมวด" />
        <KeycapHint keys="ESC" label="ปิดตั้งค่า" />
      </KeycapBar>
    </div>
  );
}
