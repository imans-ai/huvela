/**
 * The pure part of the governance lists: the options their filter slideovers offer, built from what
 * the server found. No Nuxt or Vue runtime import.
 */
import type { LogActor } from './types';

/** An option of `ImansMultiSelect` (structural, so this file needs no App Shell import). */
export interface FilterItem {
  value: string;
  label: string;
  icon?: string;
}

/** A node of `ImansTreeMultiSelect`. */
export interface FilterNode {
  value: string;
  label: string;
  children?: FilterNode[];
}

/**
 * The actions of the audit trail as a tree, one branch per module (`governance.incident_record.recorded`
 * under `governance`), so a whole module is one tick. The leaves are the action codes, which the
 * server matches exactly; a branch's value is prefixed so it never collides with a leaf.
 */
export function actionTree(actions: readonly string[], moduleLabel: (module: string) => string): FilterNode[] {
  const modules = new Map<string, string[]>();
  for (const action of [...new Set(actions)].sort()) {
    const dot = action.indexOf('.');
    const module = dot > 0 ? action.slice(0, dot) : action;
    modules.set(module, [...(modules.get(module) ?? []), action]);
  }
  return [...modules.entries()].map(([module, codes]) => ({
    value: `module:${module}`,
    label: moduleLabel(module),
    children: codes.map(code => ({ value: code, label: code.slice(module.length + 1) || code })),
  }));
}

/** The actors a log viewer's filter offers, people by name first, then machines and unattributed sources. */
export function actorItems(actors: readonly LogActor[], machine: (actor: LogActor) => string): FilterItem[] {
  const named = (actor: LogActor) => actor.name ?? (actor.kind === 'user' ? actor.id : actor.label ?? machine(actor));
  const rank = (actor: LogActor) => (actor.kind === 'user' ? 0 : 1);
  return [...actors]
    .sort((a, b) => rank(a) - rank(b) || named(a).localeCompare(named(b)))
    .map(actor => ({ value: actor.id, label: named(actor), icon: actor.kind === 'user' ? 'i-lucide-user' : 'i-lucide-cpu' }));
}

/** The options of a filter over a fixed set of codes, labelled in the viewer's language, in the given order. */
export function codeItems(codes: readonly string[], label: (code: string) => string): FilterItem[] {
  return codes.map(code => ({ value: code, label: label(code) }));
}

const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * The processing activities whose purpose, in the viewer's language, holds every word of the
 * search (ignoring case and accents), for the registry read: the purposes are copy the client
 * holds, so the server matches only codes, modules and bases. None for an empty search.
 */
export function purposeMatches(activities: readonly { readonly activity: string; readonly purposeKey: string }[], q: string, label: (key: string) => string): string[] {
  const words = fold(q).split(' ').filter(word => word !== '');
  if (words.length === 0) return [];
  return activities.filter((activity) => {
    const text = fold(label(activity.purposeKey));
    return words.every(word => text.includes(word));
  }).map(activity => activity.activity);
}
