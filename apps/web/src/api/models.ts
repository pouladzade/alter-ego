import type { ModelChoice, ModelsView } from '@alter-ego/shared';
import { getJson, putJson } from './client';

export function fetchModels(): Promise<ModelsView> {
  return getJson<ModelsView>('/api/models');
}

export function chooseModels(choice: ModelChoice): Promise<ModelsView> {
  return putJson<ModelsView>('/api/models', choice);
}
