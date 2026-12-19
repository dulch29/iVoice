import type { Metadata } from 'next';
import {
  IBM_Plex_Mono,
  IBM_Plex_Sans_Thai,
  Plus_Jakarta_Sans,
} from 'next/font/google';
import './globals.css';

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['500', '600', '700'],
  variable: '--font-display',
});

const ibmPlexThai = IBM_Plex_Sans_Thai({
  subsets: ['thai'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-thai',
});

const ibmPlexMono = IBM_Plex_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-mono',
});

const SITE_TITLE = 'iVoice — สตูดิโอสร้างเรื่องราวและเกมเสียงพากย์สด AI';
const SITE_DESCRIPTION =
  'สร้างเรื่องราวของคุณได้ทุกแนว เล่นเดี่ยวหรือ Co-op 2–12 คนพร้อมกัน ขับเคลื่อนด้วย AI Game Master และเสียงพากย์ไทยสด';

export const metadata: Metadata = {
  metadataBase: new URL(
    process.env.NEXT_PUBLIC_SITE_URL || 'https://ivoice-pi.vercel.app'
  ),
  title: SITE_TITLE,
  description: SITE_DESCRIPTION,
  manifest: '/site.webmanifest',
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
      className={`dark ${plusJakarta.variable} ${ibmPlexThai.variable} ${ibmPlexMono.variable}`}
    >
      <body
        suppressHydrationWarning
        className="min-h-screen bg-background text-foreground antialiased selection:bg-orange-500/30 selection:text-foreground"
      >
        {children}
      </body>
    </html>
  );
}
