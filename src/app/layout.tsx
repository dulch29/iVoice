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

const SITE_TITLE = 'iVoice — เกมระทึกขวัญ สืบสวน และสยองขวัญเชิงเสียงภาษาไทย';
const SITE_DESCRIPTION =
  'ใส่หูฟังแล้วฟังเทปเสียง พูดหรือพิมพ์โต้ตอบได้อิสระ เล่นคนเดียวหรือจับผิดปั่นหัวกับเพื่อน ขับเคลื่อนด้วย AI Game Master และเสียงพากย์ไทย';

export const metadata: Metadata = {
  metadataBase: new URL(
    process.env.NEXT_PUBLIC_SITE_URL || 'https://ivoice-pi.vercel.app'
  ),
  title: SITE_TITLE,
  description: SITE_DESCRIPTION,
  openGraph: {
    type: 'website',
    siteName: 'iVoice',
    locale: 'th_TH',
    url: '/',
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
  },
  twitter: {
    card: 'summary_large_image',
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
  },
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
      <body
        suppressHydrationWarning
        className="min-h-screen bg-background text-foreground antialiased selection:bg-red-900/40 selection:text-zinc-100"
      >
        {children}
      </body>
    </html>
  );
}
