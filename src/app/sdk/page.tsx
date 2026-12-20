import type { Metadata } from 'next';
import { SdkPlayground } from '@/components/SdkPlayground';

export const metadata: Metadata = {
  title: 'iVoice — AI Storytelling & Voice Generation Plug-in SDK',
  description:
    'ทดสอบเสียบสมอง AI Storytelling (แผนที่สด + อีเวนต์มาตรฐาน) และ Thai Voice Generation ของ iVoice เข้ากับ Unity, Roblox, Web Game หรือ Discord/LINE Bot ผ่าน /api/v1/*',
};

export default function SdkPage() {
  return <SdkPlayground />;
}
