import { ImageResponse } from 'next/og';

export const alt = 'iVoice — Thai interactive audio thriller & horror game';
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
          color: '#f4f4f5',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 16,
            fontSize: 30,
            color: '#a1a1aa',
            letterSpacing: 4,
          }}
        >
          <div
            style={{
              width: 16,
              height: 16,
              borderRadius: 8,
              background: '#b91c1c',
            }}
          />
          <span>23:45 · PROJECT IVOICE</span>
        </div>
        <div
          style={{
            marginTop: 36,
            fontSize: 168,
            fontWeight: 700,
            letterSpacing: -4,
          }}
        >
          iVoice
        </div>
        <div style={{ marginTop: 8, fontSize: 42, color: '#a1a1aa' }}>
          Put on headphones. Press play on the tape.
        </div>
      </div>
    ),
    size
  );
}
