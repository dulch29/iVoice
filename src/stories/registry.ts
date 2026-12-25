import { APARTMENT_904_BLUEPRINT } from './apartment-904';
import { CLUBROOM_404_BLUEPRINT } from './clubroom-404';
import { HIGHWAY_2AM_BLUEPRINT } from './highway-2am';
import { RUBBER_PLANTATION_BLUEPRINT } from './rubber-plantation';
import { SIGNAL_LOCKDOWN_BLUEPRINT } from './signal-lockdown';
import { VAULT_B2_BLUEPRINT } from './vault-b2';
import { WARD_ZERO_BLUEPRINT } from './ward-zero';
import type { SceneMapState, StoryBlueprint, StoryTheme } from './types';

export const DEFAULT_STORY_ID = RUBBER_PLANTATION_BLUEPRINT.id;

export const STORIES: Record<string, StoryBlueprint> = {
  [RUBBER_PLANTATION_BLUEPRINT.id]: RUBBER_PLANTATION_BLUEPRINT,
  [CLUBROOM_404_BLUEPRINT.id]: CLUBROOM_404_BLUEPRINT,
  [HIGHWAY_2AM_BLUEPRINT.id]: HIGHWAY_2AM_BLUEPRINT,
  [APARTMENT_904_BLUEPRINT.id]: APARTMENT_904_BLUEPRINT,
  [VAULT_B2_BLUEPRINT.id]: VAULT_B2_BLUEPRINT,
  [SIGNAL_LOCKDOWN_BLUEPRINT.id]: SIGNAL_LOCKDOWN_BLUEPRINT,
  [WARD_ZERO_BLUEPRINT.id]: WARD_ZERO_BLUEPRINT,
};

export interface StorySummary {
  id: string;
  title: string;
  subtitle: string;
  theme?: StoryTheme;
  backgroundImage?: string;
  endingIds: string[];
}

export const STORY_THEME_LABELS: Record<StoryTheme, string> = {
  'fantasy-isekai': 'ต่างโลก / แฟนตาซี',
  'action-shonen': 'แอ็กชัน / โชเน็น',
  'sci-fi-cyberpunk': 'ไซไฟ / โลกอนาคต',
  'romcom-drama': 'รักวุ่น / ดราม่า',
  'slice-of-life': 'ชีวิตประจำวัน / โรงเรียน',
  'chaos-meme': 'แนวกาว / ปั่นสุดขีด',
  'panic-comedy': 'Panic Chaos',
  mystery: 'Mystery',
  'social-thriller': 'Social Thriller',
  'classic-horror': 'Classic Horror',
  'psychological-horror': 'Psychological Horror',
  custom: 'อื่นๆ (ระบุเอง)',
};

export const CASUAL_THEMES: ReadonlySet<StoryTheme> = new Set<StoryTheme>([
  'fantasy-isekai',
  'action-shonen',
  'sci-fi-cyberpunk',
  'romcom-drama',
  'slice-of-life',
  'chaos-meme',
  'custom',
]);

export function isCasualTheme(theme?: StoryTheme | null): boolean {
  return Boolean(theme && CASUAL_THEMES.has(theme));
}

export function getStoryById(id: string): StoryBlueprint | undefined {
  return Object.hasOwn(STORIES, id) ? STORIES[id] : undefined;
}

export function getStoryOrDefault(id?: string): StoryBlueprint {
  if (id) {
    const found = getStoryById(id);
    if (found) return found;
  }
  return RUBBER_PLANTATION_BLUEPRINT;
}

export const DEFAULT_MENU_BACKGROUND = '/images/menu-bg.jpg';
export const DEFAULT_CUSTOM_BACKGROUND = '/images/bg-custom-story.jpg';

export function getStoryBackgroundImage(
  story?:
    | (Pick<StoryBlueprint, 'backgroundImage' | 'ambience' | 'theme'> & {
        id?: string;
      })
    | null
): string {
  if (story?.backgroundImage) return story.backgroundImage;
  if (
    story?.id?.startsWith('custom-') ||
    isCasualTheme(story?.theme) ||
    story?.ambience === 'silent'
  ) {
    return DEFAULT_CUSTOM_BACKGROUND;
  }
  if (story?.ambience === 'car') return '/images/bg-highway-2am.jpg';
  if (story?.ambience === 'condo') return '/images/bg-apartment-904.jpg';
  if (story?.ambience === 'forest') return '/images/rubber-house/canal-boat.jpg';
  return DEFAULT_MENU_BACKGROUND;
}

export function getSceneBackgroundImage(
  story?:
    | (Pick<
        StoryBlueprint,
        'backgroundImage' | 'ambience' | 'locationImages' | 'theme'
      > & { id?: string })
    | null,
  sceneMap?: SceneMapState | null
): string {
  if (sceneMap && story?.locationImages) {
    const currentNode = sceneMap.nodes.find((node) => node.id === sceneMap.currentNodeId);
    const imageKey = currentNode?.imageKey ?? currentNode?.id;
    if (imageKey && Object.hasOwn(story.locationImages, imageKey)) {
      return story.locationImages[imageKey];
    }
  }
  return getStoryBackgroundImage(story);
}

export function listStorySummaries(): StorySummary[] {
  return Object.values(STORIES).map((story) => ({
    id: story.id,
    title: story.title,
    subtitle: story.subtitle,
    theme: story.theme,
    backgroundImage: getStoryBackgroundImage(story),
    endingIds: story.endings.map((ending) => ending.id),
  }));
}
