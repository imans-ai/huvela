<script setup lang="ts">
/**
 * HR's board of running Journeys ("Pages and navigation" `/huvela/journeys`): cards in the Phase
 * each Journey is in, grouped by kind, with progress, overdue Tasks by Journey Role and the
 * findings HR acts on; the worklists (starting soon, leaving soon, proposed, without a template,
 * applicability unresolved) narrow the board. Below `@3xl` the columns stack into a list of cards
 * grouped by Phase.
 *
 * The board is read-only grouping (the UX note's guard): a Journey's place follows its dates and
 * Tasks, so a card is never dragged; it opens the Journey.
 */
import { computed, ref } from 'vue';
import { HuvelaRegion } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';
import { boardSections } from './shapes';
import { useJourneyBoard } from './queries';
import { JOURNEY_KINDS, type JourneyCard, type JourneyKind, WORKLISTS, type Worklist } from './types';

const { t } = useI18n();
const format = useTimeFormat();
const kind = ref<string>('all');
const worklist = ref<Worklist | null>(null);
const chosenKind = computed<JourneyKind | null>(() => JOURNEY_KINDS.find(value => value === kind.value) ?? null);
const board = useJourneyBoard(() => ({ kind: chosenKind.value }));

const kindItems = computed(() => [
  { value: 'all', label: t('huvela.journeys.engine.board.all_kinds') },
  ...JOURNEY_KINDS.map(value => ({ value, label: t(`huvela.journeys.engine.kinds.${value}`) })),
]);

const sections = computed(() => (board.data ? boardSections(board.data, worklist.value) : []));

function toggle(list: Worklist): void {
  worklist.value = worklist.value === list ? null : list;
}

const phaseTitle = (card: JourneyCard) => (card.phase ? (card.phase.titleKey ? t(card.phase.titleKey) : card.phase.title) : t('huvela.journeys.engine.board.no_phase'));
const roleLabel = (role: string | null) => (role ? t('huvela.journeys.engine.board.overdue_role', { role: role === 'subject' ? t('huvela.journeys.engine.roles.subject') : role }) : t('huvela.journeys.engine.board.overdue_other'));
</script>

<template>
  <div class="flex flex-col gap-6">
    <div class="flex flex-col gap-3 @3xl:flex-row @3xl:items-center">
      <USelect
        v-model="kind"
        class="w-full @3xl:w-56"
        :items="kindItems"
        :aria-label="t('huvela.journeys.engine.board.kind_filter')"
      />
      <div
        v-if="board.data"
        class="flex flex-wrap gap-2"
        role="group"
        :aria-label="t('huvela.journeys.engine.board.worklists')"
      >
        <UButton
          v-for="list in WORKLISTS"
          :key="list"
          :label="t(`huvela.journeys.engine.worklists.${list}`, { count: board.data.worklists[list].length }, board.data.worklists[list].length)"
          :color="worklist === list ? 'primary' : 'neutral'"
          :variant="worklist === list ? 'solid' : 'outline'"
          :aria-pressed="worklist === list"
          @click="toggle(list)"
        />
      </div>
    </div>
    <HuvelaRegion
      :query="board"
      :empty="{ icon: 'i-lucide-kanban', title: t('huvela.journeys.engine.board.empty_title'), description: t('huvela.journeys.engine.board.empty_description') }"
    >
      <template #default>
        <p
          v-if="sections.length === 0"
          class="text-sm text-muted"
        >
          {{ t('huvela.journeys.engine.board.worklist_empty') }}
        </p>
        <section
          v-for="section in sections"
          :key="section.kind"
          class="flex flex-col gap-3"
        >
          <ImansSectionHeader :title="t(`huvela.journeys.engine.kinds.${section.kind}`)" />
          <div class="grid grid-cols-1 gap-4 @3xl:grid-cols-3">
            <div
              v-for="column in section.columns"
              :key="column.phase?.key ?? 'none'"
              class="flex flex-col gap-2 rounded-md border border-default bg-elevated p-3"
            >
              <h3 class="text-sm font-medium text-highlighted">
                {{ column.cards[0] ? phaseTitle(column.cards[0]) : '' }}
                <span class="text-muted">· {{ column.cards.length }}</span>
              </h3>
              <ul
                role="list"
                class="flex flex-col gap-2"
              >
                <li
                  v-for="card in column.cards"
                  :key="card.id"
                >
                  <NuxtLink
                    :to="card.link"
                    class="flex min-h-16 flex-col gap-2 rounded-md border border-default bg-default p-3 hover:border-accented focus-visible:outline-2 focus-visible:outline-primary"
                  >
                    <div class="flex items-start justify-between gap-2">
                      <span class="font-medium text-highlighted">{{ card.personName ?? t('huvela.journeys.engine.hidden_name') }}</span>
                      <UBadge
                        v-if="card.state !== 'open'"
                        :label="t(`huvela.journeys.engine.states.${card.state}`)"
                        color="neutral"
                        variant="subtle"
                      />
                    </div>
                    <span
                      v-if="card.referenceDate"
                      class="text-sm text-muted"
                    >{{ t(`huvela.journeys.engine.board.reference.${card.kind}`, { date: format.date(card.referenceDate) }) }}</span>
                    <div class="flex items-center gap-2">
                      <UProgress
                        :model-value="card.progress.done"
                        :max="Math.max(card.progress.total, 1)"
                        size="sm"
                        class="flex-1"
                        :aria-label="t('huvela.journeys.engine.progress', { done: card.progress.done, total: card.progress.total })"
                      />
                      <span class="text-xs text-muted">{{ t('huvela.journeys.engine.progress', { done: card.progress.done, total: card.progress.total }) }}</span>
                    </div>
                    <div
                      v-if="card.overdueByRole.length > 0 || card.needsTemplate || card.unresolved > 0"
                      class="flex flex-wrap gap-1"
                    >
                      <UBadge
                        v-for="entry in card.overdueByRole"
                        :key="entry.role ?? 'other'"
                        icon="i-lucide-clock-alert"
                        color="warning"
                        variant="subtle"
                        :label="`${roleLabel(entry.role)} · ${entry.count}`"
                      />
                      <UBadge
                        v-if="card.needsTemplate"
                        icon="i-lucide-file-question"
                        color="warning"
                        variant="outline"
                        :label="t('huvela.journeys.engine.findings.needs_template')"
                      />
                      <UBadge
                        v-if="card.unresolved > 0"
                        icon="i-lucide-circle-help"
                        color="info"
                        variant="outline"
                        :label="t('huvela.journeys.engine.findings.unresolved', { count: card.unresolved }, card.unresolved)"
                      />
                    </div>
                  </NuxtLink>
                </li>
              </ul>
            </div>
          </div>
        </section>
      </template>
    </HuvelaRegion>
  </div>
</template>
