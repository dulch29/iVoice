import { describe, expect, it } from 'vitest';
import { pcm16ToWavBase64 } from '../wav';

describe('pcm16ToWavBase64', () => {
  it('wraps raw PCM16 base64 with a valid 44-byte RIFF/WAVE header', () => {
    const pcm = Buffer.from([0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08]);
    const wavB64 = pcm16ToWavBase64(pcm.toString('base64'), 24000, 1);
    const wav = Buffer.from(wavB64, 'base64');

    expect(wav.byteLength).toBe(44 + pcm.byteLength);
    expect(wav.toString('ascii', 0, 4)).toBe('RIFF');
    expect(wav.readUInt32LE(4)).toBe(36 + pcm.byteLength);
    expect(wav.toString('ascii', 8, 12)).toBe('WAVE');
    expect(wav.toString('ascii', 12, 16)).toBe('fmt ');
    expect(wav.readUInt32LE(16)).toBe(16);
    expect(wav.readUInt16LE(20)).toBe(1); // PCM
    expect(wav.readUInt16LE(22)).toBe(1); // mono
    expect(wav.readUInt32LE(24)).toBe(24000); // sampleRate
    expect(wav.readUInt32LE(28)).toBe(48000); // byteRate
    expect(wav.readUInt16LE(32)).toBe(2); // blockAlign
    expect(wav.readUInt16LE(34)).toBe(16); // bitsPerSample
    expect(wav.toString('ascii', 36, 40)).toBe('data');
    expect(wav.readUInt32LE(40)).toBe(pcm.byteLength);
    expect(wav.subarray(44).equals(pcm)).toBe(true);
  });

  it('supports stereo sample rates and channel counts', () => {
    const pcm = Buffer.alloc(16, 0x11);
    const wav = Buffer.from(
      pcm16ToWavBase64(pcm.toString('base64'), 44100, 2),
      'base64'
    );

    expect(wav.readUInt16LE(22)).toBe(2);
    expect(wav.readUInt32LE(24)).toBe(44100);
    expect(wav.readUInt32LE(28)).toBe(44100 * 2 * 2);
    expect(wav.readUInt16LE(32)).toBe(4);
  });
});
