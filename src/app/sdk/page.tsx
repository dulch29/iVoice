import type { Metadata } from 'next';
import { SdkPlayground } from '@/components/SdkPlayground';

export const metadata: Metadata = {
  title: 'iVoice — Plug-in Engine SDK & Headless API Playground',
  description:
    'ทดสอบเสียบสมอง AI เล่าเรื่องและเสียงพากย์ไทยของ iVoice เข้ากับ Unity, Roblox, Web Game หรือ Discord/LINE Bot ผ่าน /api/v1/*',
};

export default function SdkPage() {
  return <SdkPlayground />;
}
