<script setup lang="ts">
/**
 * A career history: one chapter per relationship, newest first (a predecessor relationship is a
 * chapter of its own), each a timeline of the Movements and contributed entries the viewer may see,
 * newest first. What each audience sees is decided by the server: the person sees reason classes
 * and no internal notes; a manager sees no exit reasons and a pay change without amounts unless
 * allowed; HR may also see Corrections and cancelled Movements (`includeAll`). A change whose
 * details the viewer may not read is named without its values. Read as of a day (`asOf`), it stops
 * at that day.
 *
 * @slot chapter-actions - Actions for one relationship (start a Movement): `{ chapter }`.
 * @slot chapter-picture - A picture of one relationship above its list, which stays as the twin (the History tab's fact lanes): `{ chapter }`.
 */
import { computed } from 'vue';
import { HuvelaRegion } from '../../../../kernel/screens';
import { useTimeFormat } from '../../../../kernel/time';
import { entriesUntil } from './as-of';
import { labelText } from './lanes';
import { useCareerHistory } from './queries';
import type { HistoryChapter, HistoryEntry, HistorySource } from './types';

const props = withDefaults(defineProps<{
  source: HistorySource;
  includeAll?: boolean;
  /** The day the history is read up to: later entries and relationships left out; `null` for all. */
  asOf?: string | null;
}>(), { includeAll: false, asOf: null });
defineSlots<{
  'chapter-actions'?(props: { chapter: HistoryChapter }): unknown;
  'chapter-picture'?(props: { chapter: HistoryChapter }): unknown;
}>();

const { t, locale } = useI18n();
const format = useTimeFormat();
const history = useCareerHistory(() => props.source, () => props.includeAll);

const chapters = computed(() => [...(history.data?.chapters ?? [])]
  .filter(chapter => props.asOf === null || chapter.start <= props.asOf)
  .map(chapter => ({ ...chapter, entries: entriesUntil(chapter.entries, props.asOf) }))
  .reverse());

const period = (chapter: HistoryChapter) => (chapter.end
  ? t('huvela.people.movements_history.period.between', { from: format.date(chapter.start), to: format.date(chapter.end) })
  : t('huvela.people.movements_history.period.since', { from: format.date(chapter.start) }));

const describe = (chapter: HistoryChapter) => `${t(`huvela.people.relationships_core.kinds.${chapter.kind}`)} · ${period(chapter)}`;

function title(entry: HistoryEntry): string {
  if (entry.source === 'contribution') return t(entry.titleKey, { ...entry.params });
  const type = t(`huvela.people.movements_engine.types.${entry.type}`);
  return entry.correction ? t('huvela.people.movements_engine.correction_of', { type }) : type;
}

function reason(entry: HistoryEntry): string | null {
  if (entry.source !== 'movement') return null;
  if (entry.reasonClass) return t(`huvela.people.relationships_core.reasons.${entry.reasonClass}`);
  return entry.reasonCode;
}

const empty = computed(() => ({
  icon: 'i-lucide-history',
  title: t('huvela.people.movements_history.empty.title'),
  description: t(`huvela.people.movements_history.empty.description_${props.source.view}`),
}));
</script>

<template>
  <HuvelaRegion
    :query="history"
    :empty="empty"
  >
    <div class="flex flex-col gap-8">
      <section
        v-for="chapter in chapters"
        :key="chapter.relationshipId"
        class="flex flex-col gap-4"
        :aria-label="chapter.legalEntity.name"
      >
        <ImansSectionHeader
          :title="chapter.legalEntity.name"
          :description="describe(chapter)"
        >
          <template #actions>
            <slot
              name="chapter-actions"
              :chapter="chapter"
            />
          </template>
        </ImansSectionHeader>
        <slot
          name="chapter-picture"
          :chapter="chapter"
        />
        <p
          v-if="chapter.entries.length === 0"
          class="text-sm text-muted"
        >
          {{ t('huvela.people.movements_history.no_entries') }}
        </p>
        <ol
          v-else
          class="flex flex-col gap-4 border-s border-default ps-4"
        >
          <li
            v-for="entry in chapter.entries"
            :key="entry.id"
            class="flex flex-col gap-1"
          >
            <div class="flex flex-wrap items-center gap-2">
              <time
                :datetime="entry.date"
                class="text-sm text-muted"
              >{{ format.date(entry.date) }}</time>
              <span class="font-medium text-highlighted">{{ title(entry) }}</span>
              <UBadge
                v-if="entry.source === 'movement' && entry.corrected"
                :label="t('huvela.people.movements_history.corrected')"
                color="info"
                variant="subtle"
              />
              <UBadge
                v-if="entry.source === 'movement' && entry.state === 'cancelled'"
                :label="t('huvela.people.movements_engine.states.cancelled')"
                color="neutral"
                variant="subtle"
              />
              <UBadge
                v-if="entry.migrated"
                :label="t('huvela.people.movements_history.migrated')"
                color="neutral"
                variant="outline"
              />
            </div>
            <p
              v-if="reason(entry)"
              class="text-sm"
            >
              {{ t('huvela.people.movements_history.reason', { reason: reason(entry) }) }}
            </p>
            <template v-if="entry.source === 'movement'">
              <div
                v-for="group in entry.groups"
                :key="group.code"
                class="text-sm"
              >
                <span class="text-muted">{{ t(group.labelKey) }}</span>
                <span v-if="group.hidden">: {{ t('huvela.people.movements_history.hidden') }}</span>
                <span v-else-if="group.label.length > 0">: {{ labelText(group.label, t, locale) }}</span>
              </div>
            </template>
          </li>
        </ol>
      </section>
    </div>
  </HuvelaRegion>
</template>
