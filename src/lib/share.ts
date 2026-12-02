import type { GameState, StoryBlueprint } from '@/stories/types';

// Ending title minus its "(True Ending)" style tag, so the card doesn't hint at how good the ending was
function stripEndingTag(title: string): string {
  return title.replace(/\s*\([^)]*\)\s*$/, '').trim();
}

export function buildShareText(
  blueprint: StoryBlueprint,
  state: GameState,
  url: string
): string {
  return [
    `[iVoice] ${blueprint.title}`,
    `รอดถึงเวลา ${state.clockTime} น. · ฉากจบ: ${stripEndingTag(state.endingTitle ?? '')}`,
    `เบาะแสที่พบ ${state.cluesFound.length} ชิ้น`,
    `ลองฟังดู: ${url}`,
  ].join('\n');
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Clipboard API is missing on insecure origins and some in-app browsers (LINE, Facebook)
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    try {
      return document.execCommand('copy');
    } catch {
      return false;
    } finally {
      document.body.removeChild(textarea);
    }
  }
}
