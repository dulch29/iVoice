import type { Metadata } from 'next';
import { IBM_Plex_Mono, Inter, Noto_Sans_Thai } from 'next/font/google';
import './globals.css';

const notoSansThai = Noto_Sans_Thai({
  subsets: ['thai'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-thai',
});

const inter = Inter({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-inter',
});

const ibmPlexMono = IBM_Plex_Mono({
  subsets: ['latin'],
  weight: ['400', '500'],
  variable: '--font-mono',
});

export const metadata: Metadata = {
  title: 'iVoice — ห้องชมรมชั้น 4 หลังเที่ยงคืน',
  description:
    'เกมสืบสวนสยองขวัญเชิงเสียงภาษาไทย ขับเคลื่อนด้วย AI Story Director และระบบเสียงสร้างอารมณ์',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="th"
      className={`dark ${notoSansThai.variable} ${inter.variable} ${ibmPlexMono.variable}`}
    >
      <body className="min-h-screen bg-background text-foreground antialiased selection:bg-red-900/40 selection:text-zinc-100">
        {children}
      </body>
    </html>
  );
}
