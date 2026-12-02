import { CLUBROOM_404_BLUEPRINT } from './clubroom-404';
import { HIGHWAY_2AM_BLUEPRINT } from './highway-2am';
import type { StoryBlueprint } from './types';

export const DEFAULT_STORY_ID = CLUBROOM_404_BLUEPRINT.id;

export const STORIES: Record<string, StoryBlueprint> = {
  [CLUBROOM_404_BLUEPRINT.id]: CLUBROOM_404_BLUEPRINT,
  [HIGHWAY_2AM_BLUEPRINT.id]: HIGHWAY_2AM_BLUEPRINT,
};

export interface StorySummary {
  id: string;
  title: string;
  subtitle: string;
  endingIds: string[];
}

export function getStoryById(id: string): StoryBlueprint | undefined {
  return Object.hasOwn(STORIES, id) ? STORIES[id] : undefined;
}

export function getStoryOrDefault(id?: string): StoryBlueprint {
  if (id) {
    const found = getStoryById(id);
    if (found) return found;
  }
  return CLUBROOM_404_BLUEPRINT;
}

export function listStorySummaries(): StorySummary[] {
  return Object.values(STORIES).map((story) => ({
    id: story.id,
    title: story.title,
    subtitle: story.subtitle,
    endingIds: story.endings.map((ending) => ending.id),
  }));
}
