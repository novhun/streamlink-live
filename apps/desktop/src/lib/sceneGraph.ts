import type { Scene } from '../types';

/** Returns true if adding `candidateSceneId` inside `ownerSceneId` would create a cycle. */
export function wouldCycleScene(scenes: readonly Scene[], ownerSceneId: string, candidateSceneId: string): boolean {
  if (ownerSceneId === candidateSceneId) return true;
  const byId = new Map(scenes.map((scene) => [scene.id, scene]));
  const visited = new Set<string>();
  const stack = [candidateSceneId];
  while (stack.length > 0) {
    const id = stack.pop()!;
    if (id === ownerSceneId) return true;
    if (visited.has(id)) continue;
    visited.add(id);
    const scene = byId.get(id);
    if (!scene) continue;
    for (const source of scene.sources) {
      if (source.type === 'scene' && source.settings.sceneId) {
        stack.push(source.settings.sceneId);
      }
    }
  }
  return false;
}
