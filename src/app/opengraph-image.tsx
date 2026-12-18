import { ImageResponse } from 'next/og';

export const alt = 'iVoice — Interactive Voice-First Narrative & Party Game';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

// Latin text only: the default OG font has no Thai glyphs
export default function Image() {
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
          padding: '0 96px',
          background: '#09090b',
          color: '#f5f4f0',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 16,
            fontSize: 28,
            color: '#a1a1aa',
            letterSpacing: 4,
          }}
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 256 256"
            width="36"
            height="36"
          >
            <path
              fill="#f5f4f0"
              d="M 25.5 48 L 69 48 L 128 166 L 187 48 L 230.5 48 L 149.5 210 L 106.5 210 Z"
            />
            <circle fill="#f97316" cx="128" cy="70" r="21.5" />
          </svg>
          <span>IVOICE STUDIO</span>
        </div>
        <div
          style={{
            marginTop: 32,
            display: 'flex',
            alignItems: 'center',
            gap: 28,
            fontSize: 160,
            fontWeight: 700,
            letterSpacing: -4,
          }}
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 256 256"
            width="132"
            height="132"
          >
            <path
              fill="#f5f4f0"
              d="M 25.5 48 L 69 48 L 128 166 L 187 48 L 230.5 48 L 149.5 210 L 106.5 210 Z"
            />
            <circle fill="#f97316" cx="128" cy="70" r="21.5" />
          </svg>
          <span>iVoice</span>
        </div>
        <div style={{ marginTop: 12, fontSize: 40, color: '#a1a1aa' }}>
          Interactive Voice-First Narrative &amp; Party Game
        </div>
      </div>
    ),
    size
  );
}
