/**
 * The obligations settings' composables: the definitions and who files at a Legal Entity, and the
 * commands of the settings page. Exported by the group's client entry (`./index.ts`); the
 * components of this folder import them from here.
 */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { type HuvelaQuery, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';
import type { DefinitionView, DefinitionsView, FilersView } from './types';

const BASE = '/api/huvela/ui/obligations/settings';

/** The pack's and the Organization's definitions that apply at a Legal Entity today. */
export function useDefinitions(legalEntityId: MaybeRefOrGetter<string>): HuvelaQuery<DefinitionsView> {
  return useHuvelaQuery<DefinitionsView>(`${BASE}/definitions`, {
    enabled: () => !!toValue(legalEntityId),
    query: () => ({ legalEntityId: toValue(legalEntityId) || undefined }),
    isEmpty: view => view.definitions.length === 0,
  });
}

/** Who files each Filing Family at a Legal Entity today. */
export function useFilers(legalEntityId: MaybeRefOrGetter<string>): HuvelaQuery<FilersView> {
  return useHuvelaQuery<FilersView>(`${BASE}/filers`, {
    enabled: () => !!toValue(legalEntityId),
    query: () => ({ legalEntityId: toValue(legalEntityId) }),
    isEmpty: view => view.rows.length === 0,
  });
}

/** The settings page's commands; an edit of a definition goes to its own path. */
export function useSettingsCommands(definitionId: MaybeRefOrGetter<string | null>) {
  return {
    setFiler: useHuvelaCommand<Record<string, unknown>, FilersView>('POST', `${BASE}/filers`),
    createDefinition: useHuvelaCommand<Record<string, unknown>, DefinitionView>('POST', `${BASE}/definitions`),
    changeDefinition: useHuvelaCommand<Record<string, unknown>, DefinitionView>('PATCH', () => `${BASE}/definitions/${toValue(definitionId) ?? ''}`),
    startRegister: useHuvelaCommand<{ from: string | null }, { opened: number }>('POST', `${BASE}/calendar`),
  };
}

/** A key for one opened create form. */
export function newIdempotencyKey(): string {
  return `obligations:${globalThis.crypto.randomUUID()}`;
}
