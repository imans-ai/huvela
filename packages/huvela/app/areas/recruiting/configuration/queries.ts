/**
 * The configuration group's reads and commands for the screens: one composable per route.
 */
import { useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';
import type { CloseReason, PipelineTemplate, RecruitingConfiguration } from './types';

const BASE = '/api/huvela/ui/recruiting';

export function useRecruitingConfiguration() {
  return useHuvelaQuery<RecruitingConfiguration>(`${BASE}/configuration`);
}

/** Every configuration command the screens send, by route. */
export function useConfigurationCommands() {
  return {
    saveSettings: useHuvelaCommand<{ requisitionApproval: string; planEnforcement?: string; confidentialByDefault?: boolean; identityHiddenUntil?: string | null }, RecruitingConfiguration['settings']>('POST', `${BASE}/settings`),
    saveTemplate: useHuvelaCommand<Record<string, unknown>, PipelineTemplate>('POST', `${BASE}/pipeline-templates`),
    saveCloseReason: useHuvelaCommand<Record<string, unknown>, CloseReason>('POST', `${BASE}/close-reasons`),
  };
}

/** A key for one opened create form. */
export function newIdempotencyKey(): string {
  return `recruiting:${globalThis.crypto.randomUUID()}`;
}

/** The name a close reason shows: the Organization's, else the starter's copy. */
export function reasonName(reason: Pick<CloseReason, 'code' | 'name'>, t: (key: string) => string): string {
  return reason.name ?? t(`huvela.recruiting.configuration.close_reasons.${reason.code}`);
}
