/**
 * The equipment group's reads and commands for the screens: one composable per route.
 */
import type { MaybeRefOrGetter } from 'vue';
import { toValue } from 'vue';
import { useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';
import type { AssetDetail, AssetRow, AssetTypeRow, CustodianQueue, CustodyRow, EquipmentSettings, KitRow, MyEquipment } from './types';

const BASE = '/api/huvela/ui/assets';

export function useAssetQueue(filters: MaybeRefOrGetter<{ legalEntityId?: string; mine?: boolean }> = {}) {
  return useHuvelaQuery<CustodianQueue>(`${BASE}/queue`, {
    query: () => {
      const value = toValue(filters);
      return { legalEntityId: value.legalEntityId, mine: value.mine ? 'true' : undefined };
    },
    isEmpty: queue => Object.values(queue).every(section => section.length === 0),
  });
}

export function useInventory(filters: MaybeRefOrGetter<{ assetTypeId?: string; state?: string; search?: string }>) {
  return useHuvelaQuery<AssetRow[]>(`${BASE}/inventory`, { query: () => ({ ...toValue(filters) }), isEmpty: rows => rows.length === 0 });
}

export function useAsset(id: MaybeRefOrGetter<string>) {
  return useHuvelaQuery<AssetDetail>(() => `${BASE}/inventory/${toValue(id)}`);
}

export function useAssetTypes(options: { includeInactive?: boolean } = {}) {
  return useHuvelaQuery<AssetTypeRow[]>(`${BASE}/asset-types`, { query: { includeInactive: options.includeInactive ? 'true' : undefined }, isEmpty: rows => rows.length === 0 });
}

export function useKits() {
  return useHuvelaQuery<KitRow[]>(`${BASE}/kits`, { query: { includeInactive: 'true' }, isEmpty: rows => rows.length === 0 });
}

export function useMyEquipment() {
  return useHuvelaQuery<MyEquipment>(`${BASE}/mine`);
}

/** What a Person holds and held under every relationship (the Person Record tab). */
export function useCustodiesOf(personId: MaybeRefOrGetter<string>) {
  return useHuvelaQuery<CustodyRow[]>(`${BASE}/custodies`, { query: () => ({ personId: toValue(personId), includeClosed: 'true' }), isEmpty: rows => rows.length === 0 });
}

export function useEquipmentSettings() {
  return useHuvelaQuery<EquipmentSettings>(`${BASE}/settings`);
}

/** Every equipment command the screens send, by route. */
export function useEquipmentCommands() {
  return {
    saveAssetType: useHuvelaCommand<Record<string, unknown>, AssetTypeRow>('POST', `${BASE}/asset-types`),
    saveAsset: useHuvelaCommand<Record<string, unknown>, AssetRow>('POST', `${BASE}/inventory`),
    saveKit: useHuvelaCommand<Record<string, unknown>, KitRow>('POST', `${BASE}/kits`),
    reserve: useHuvelaCommand<{ provisionId: string; assetId: string }, { id: string; version: number }>('POST', `${BASE}/provisions/reserve`),
    waive: useHuvelaCommand<{ provisionId: string; reason: string }, { id: string; version: number }>('POST', `${BASE}/provisions/waive`),
    claimProvision: useHuvelaCommand<{ provisionId: string }, { id: string; version: number }>('POST', `${BASE}/provisions/claim`),
    deliver: useHuvelaCommand<Record<string, unknown>, { deliveryId: string }>('POST', `${BASE}/deliveries`),
    signedTerm: useHuvelaCommand<{ deliveryId: string; file: { name: string; content: string }; signedOn?: string }, { id: string; version: number }>('POST', `${BASE}/deliveries/signed-term`),
    recordReturn: useHuvelaCommand<Record<string, unknown>, { returnId: string }>('POST', `${BASE}/returns`),
    claimReturn: useHuvelaCommand<{ returnDueId: string }, { id: string; version: number }>('POST', `${BASE}/returns/claim`),
    dispatch: useHuvelaCommand<{ returnDueId: string; trackingReference: string }, { id: string; version: number }>('POST', `${BASE}/returns/dispatch`),
    requestItem: useHuvelaCommand<Record<string, unknown>, { id: string; state: string }>('POST', `${BASE}/requests`),
    withdrawRequest: useHuvelaCommand<{ requestId: string }, { id: string; state: string }>('POST', `${BASE}/requests/withdraw`),
    reportOccurrence: useHuvelaCommand<Record<string, unknown>, { id: string }>('POST', `${BASE}/occurrences`),
    resolveOccurrence: useHuvelaCommand<Record<string, unknown>, { id: string }>('POST', `${BASE}/occurrences/resolve`),
    referCharge: useHuvelaCommand<Record<string, unknown>, { id: string }>('POST', `${BASE}/occurrences/charge`),
    saveSettings: useHuvelaCommand<{ graceDays: number; shippingInstructions: string | null }, EquipmentSettings>('POST', `${BASE}/settings`),
  };
}

/** A key for one opened create form. */
export function newIdempotencyKey(): string {
  return `assets:${globalThis.crypto.randomUUID()}`;
}
