'use client';

import {
  CassetteTape,
  Cross,
  FileText,
  Flashlight,
  KeyRound,
  Package,
  ShieldAlert,
  Smartphone,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import { cn } from '@/lib/utils';

export interface InventoryPanelProps {
  items: string[];
  onUseItem: (item: string) => void;
  disabled?: boolean;
  className?: string;
}

const ITEM_ICON_RULES: Array<{ pattern: RegExp; Icon: LucideIcon }> = [
  {
    pattern: /มือถือ|โทรศัพท์|phone|mobile/i,
    Icon: Smartphone,
  },
  {
    pattern: /ไฟฉาย|ตะเกียง|เทียน|ไฟแช็ก|flashlight|torch/i,
    Icon: Flashlight,
  },
  {
    pattern: /กุญแจ|คีย์การ์ด|บัตร|การ์ด|\bkey\b|card/i,
    Icon: KeyRound,
  },
  {
    pattern:
      /เอกสาร|จดหมาย|บันทึก|สมุด|กระดาษ|รูป|ภาพถ่าย|รายชื่อ|note|document|file|diary|photo/i,
    Icon: FileText,
  },
  {
    pattern: /เทป|ตลับ|วอล์คแมน|เครื่องเล่น|วิทยุ|tape|cassette|walkman|radio/i,
    Icon: CassetteTape,
  },
  {
    pattern: /มีด|อาวุธ|ไม้|เชือก|สเปรย์|โล่|knife|weapon|stick|rope/i,
    Icon: ShieldAlert,
  },
  {
    pattern: /ยา|ผ้าพันแผล|ปฐมพยาบาล|bandage|first\s*aid|\bmed\b/i,
    Icon: Cross,
  },
  {
    pattern: /ประแจ|ไขควง|คีม|เครื่องมือ|wrench|tool|screwdriver/i,
    Icon: Wrench,
  },
];

export function resolveInventoryIcon(itemName: string): LucideIcon {
  for (const rule of ITEM_ICON_RULES) {
    if (rule.pattern.test(itemName)) {
      return rule.Icon;
    }
  }
  return Package;
}

export function InventoryPanel({
  items,
  onUseItem,
  disabled = false,
  className,
}: InventoryPanelProps) {
  return (
    <section
      role="region"
      aria-label="ของติดตัว"
      className={cn(
        'flex flex-col gap-2.5 rounded-lg border border-border bg-card p-3',
        className
      )}
    >
      <div className="flex items-center justify-between text-xs">
        <span className="font-medium text-zinc-200">
          ของติดตัว ({items.length})
        </span>
        {items.length > 0 && (
          <span className="text-muted-foreground">แตะเพื่อใช้</span>
        )}
      </div>

      {items.length === 0 ? (
        <p className="rounded-md border border-border/70 bg-zinc-950 px-2.5 py-2 text-xs text-muted-foreground">
          ยังไม่มีของติดตัว — สำรวจฉากหรือเก็บของจากแผนที่
        </p>
      ) : (
        <div className="flex flex-col gap-1.5">
          {items.map((item, idx) => {
            const Icon = resolveInventoryIcon(item);
            return (
              <button
                key={`${item}-${idx}`}
                type="button"
                disabled={disabled}
                title={item}
                onClick={() => onUseItem(item)}
                aria-label={`ใช้${item}`}
                className="flex min-h-[44px] w-full cursor-pointer items-center gap-2.5 rounded-md border border-border bg-zinc-950 px-3 py-2 text-left text-xs text-zinc-200 transition-colors duration-150 hover:border-zinc-600 hover:bg-zinc-900 hover:text-zinc-100 active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50"
              >
                <Icon
                  className="h-4 w-4 shrink-0 text-muted-foreground"
                  aria-hidden="true"
                />
                <span className="min-w-0 flex-1 truncate">{item}</span>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
