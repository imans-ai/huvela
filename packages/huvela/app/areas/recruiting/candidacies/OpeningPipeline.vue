<script setup lang="ts">
/**
 * The pipeline of an Opening: a board of stage columns with its list twin, on the Opening's page.
 *
 * - Cards are in order of arrival, never by a score (ADR 0073); a card shows the candidate (or
 *   "Candidate 12" while the Opening hides the identity from the viewer), the stage clock (business
 *   days in the stage against what the stage expects, or paused), the "on hold" and "waiting for
 *   the candidate" flags and the "not informed" flag. Each state has a label, never a colour alone.
 * - Picking a card up lights the stages it may go to; a drop opens the move form prefilled with
 *   that stage and moves nothing by itself. Each card's "Move to…" menu is the keyboard twin, and
 *   the server's guards decide (their refusal stays in the form).
 * - Selection mode puts a checkbox on every card and row, and one per stage; the bulk bar then
 *   offers the bulk actions. The bulk form shows the server's preflight (what would be refused and
 *   why) before anything is applied; the Candidacies it refused stay selected.
 * - The list twin carries the same facts, flags, clocks and selection, the closed Candidacies, a
 *   filter by state and one for Candidacies past their clock.
 * - On a phone (below `@3xl`) the board becomes stage tabs, each a list of cards, with the same
 *   selection mode.
 *
 * The board primitive of `app/kernel/visual` has not landed: the drag is the browser's own,
 * isolated in this component, so the primitive replaces it later without touching the page.
 */
import { computed, ref } from 'vue';
import { HuvelaRegion, HuvelaTable } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';
import BulkForm from './BulkForm.vue';
import CandidateForm from './CandidateForm.vue';
import MoveForm from './MoveForm.vue';
import { bulkItemsOf, clockState, columnsOf, dropTargets, toggleAll, toggleSelected } from './pipeline';
import { useBoard, useCandidacyList } from './queries';
import type { BulkAction, BulkResult, CandidacyCard } from './types';

const props = defineProps<{ openingId: string }>();

const { t } = useI18n();
const toast = useToast();
const format = useTimeFormat();
const board = useBoard(() => props.openingId);
const view = ref<string>('board');
const LIST_STATES = ['active', 'closed', 'all'] as const;
const listState = ref<(typeof LIST_STATES)[number]>('active');
const overdueOnly = ref(false);
const search = ref('');
const list = useCandidacyList(() => ({ openingId: props.openingId, state: listState.value, overdue: overdueOnly.value || undefined, search: search.value.trim() || undefined }));
const addOpen = ref(false);
const moveOpen = ref(false);
const moving = ref<CandidacyCard | null>(null);
const target = ref<string | null>(null);
const picked = ref<CandidacyCard | null>(null);
const selecting = ref(false);
const selected = ref<string[]>([]);
const bulkOpen = ref(false);
const bulkAction = ref<BulkAction | null>(null);

const viewItems = computed(() => [
  { value: 'board', label: t('huvela.recruiting.candidacies.pipeline.board'), icon: 'i-lucide-columns-3' },
  { value: 'list', label: t('huvela.recruiting.candidacies.pipeline.list'), icon: 'i-lucide-list' },
]);
const stateItems = computed(() => LIST_STATES.map(value => ({ value, label: t(`huvela.recruiting.candidacies.pipeline.states.${value}`) })));
const columns = computed(() => columnsOf(board.data?.stages ?? [], board.data?.cards ?? []));
const targets = computed(() => (picked.value && board.data ? dropTargets(board.data.stages, picked.value, board.data.opening.takesMoves) : []));
const phoneTabs = computed(() => columns.value.map(column => ({ value: column.stage.id, label: `${column.stage.name} (${column.cards.length})`, slot: 'stage' as const })));
const tableColumns = computed(() => [
  ...(selecting.value ? [{ id: 'select', header: t('huvela.recruiting.candidacies.pipeline.select_column') }] : []),
  { accessorKey: 'name', header: t('huvela.recruiting.candidacies.fields.candidate') },
  { accessorKey: 'stage', header: t('huvela.recruiting.candidacies.fields.stage') },
  { accessorKey: 'clock', header: t('huvela.recruiting.candidacies.fields.clock') },
  { accessorKey: 'state', header: t('huvela.recruiting.candidacies.fields.state') },
]);
/** Every card the page has read, board and list, for the bulk form's labels and versions. */
const known = computed(() => {
  const all = new Map<string, CandidacyCard>();
  for (const card of [...(board.data?.cards ?? []), ...(list.data ?? [])]) all.set(card.id, card);
  return [...all.values()];
});
const selection = computed(() => bulkItemsOf(known.value, selected.value).map(item => ({ ...item, label: labelOf(known.value.find(card => card.id === item.id)!) })));
const bulkActions = computed(() => [
  { key: 'move', label: t('huvela.recruiting.candidacies.bulk.actions.move'), icon: 'i-lucide-arrow-right-left' },
  { key: 'close', label: t('huvela.recruiting.candidacies.bulk.actions.close'), icon: 'i-lucide-circle-x' },
  { key: 'hold', label: t('huvela.recruiting.candidacies.bulk.actions.hold'), icon: 'i-lucide-pause' },
  { key: 'message', label: t('huvela.recruiting.candidacies.bulk.actions.message'), icon: 'i-lucide-mail' },
  { key: 'more', label: t('huvela.recruiting.candidacies.bulk.more'), icon: 'i-lucide-ellipsis' },
]);

const labelOf = (card: Pick<CandidacyCard, 'name' | 'number'>) => card.name ?? t('huvela.recruiting.candidacies.hidden_name', { number: card.number });
const stageName = (stageId: string) => board.data?.stages.find(stage => stage.id === stageId)?.name ?? '—';
const reasonLabel = (reason: { code: string; name: string | null } | null) => (reason ? reason.name ?? t(`huvela.recruiting.configuration.close_reasons.${reason.code}`) : null);

/** The clock of a card as one line: its state and the business days counted against those expected. */
function clockLine(card: Pick<CandidacyCard, 'clock'>): string {
  const state = clockState(card.clock);
  if (state === null || card.clock === null) return '—';
  if (state === 'unknown' || card.clock.elapsed === null) return t('huvela.recruiting.candidacies.clock.unknown');
  if (card.clock.expected === null) return t('huvela.recruiting.candidacies.clock.no_target', card.clock.elapsed);
  return t(`huvela.recruiting.candidacies.clock.${state}`, { elapsed: card.clock.elapsed, expected: card.clock.expected });
}

const clockColor = (card: Pick<CandidacyCard, 'clock'>) => (clockState(card.clock) === 'overdue' ? 'warning' as const : 'neutral' as const);
const clockIcon = (card: Pick<CandidacyCard, 'clock'>) => (clockState(card.clock) === 'overdue' ? 'i-lucide-clock-alert' : clockState(card.clock) === 'paused' ? 'i-lucide-clock-pause' : 'i-lucide-clock');

function moveMenu(card: CandidacyCard) {
  if (!board.data?.canManage || !board.data.opening.takesMoves) return [];
  return [
    board.data.stages.filter(stage => stage.id !== card.stageId).map(stage => ({ label: stage.name, onSelect: () => startMove(card, stage.id) })),
    [{ label: t('huvela.recruiting.candidacies.move.close_target'), icon: 'i-lucide-circle-x', onSelect: () => startMove(card, 'close') }],
  ];
}

function startMove(card: CandidacyCard, to: string | null) {
  moving.value = card;
  target.value = to;
  moveOpen.value = true;
}

function onDragStart(event: DragEvent, card: CandidacyCard) {
  if (!board.data?.canManage || selecting.value) return;
  picked.value = card;
  event.dataTransfer?.setData('text/plain', card.id);
}

function onDrop(stageId: string) {
  const card = picked.value;
  picked.value = null;
  if (!card || !targets.value.includes(stageId)) return;
  startMove(card, stageId);
}

function toggle(id: string) {
  selected.value = toggleSelected(selected.value, id);
}

function toggleStage(cards: readonly CandidacyCard[]) {
  selected.value = toggleAll(selected.value, cards);
}

const allIn = (cards: readonly CandidacyCard[]) => cards.length > 0 && cards.every(card => selected.value.includes(card.id));

function stopSelecting() {
  selecting.value = false;
  selected.value = [];
}

function onBulkAction(key: string) {
  bulkAction.value = key === 'more' ? null : key as BulkAction;
  bulkOpen.value = true;
}

async function onBulkDone(result: BulkResult) {
  toast.add({
    title: t('huvela.recruiting.candidacies.bulk.done', { applied: result.counts.applied, refused: result.counts.refused }),
    color: result.counts.refused > 0 ? 'warning' : 'success',
  });
  // What was refused stays selected, to act on it again.
  selected.value = result.items.filter(item => item.outcome === 'refused').map(item => item.candidacyId);
  await changed();
}

async function changed() {
  await Promise.all([board.refresh(), list.refresh()]);
}
</script>

<template>
  <section class="flex flex-col gap-4">
    <ImansSectionHeader
      :title="t('huvela.recruiting.candidacies.pipeline.title')"
      :description="board.data ? t('huvela.recruiting.candidacies.pipeline.closed', { count: board.data.closed.count, uninformed: board.data.closed.notInformed }) : undefined"
    >
      <template #actions>
        <UButton
          v-if="board.data?.canManage"
          color="neutral"
          variant="outline"
          :icon="selecting ? 'i-lucide-x' : 'i-lucide-list-checks'"
          :label="selecting ? t('huvela.recruiting.candidacies.pipeline.stop_selecting') : t('huvela.recruiting.candidacies.pipeline.select')"
          :aria-pressed="selecting"
          @click="selecting ? stopSelecting() : (selecting = true)"
        />
        <UButton
          v-if="board.data?.canManage && board.data.opening.state === 'open'"
          icon="i-lucide-user-plus"
          :label="t('huvela.recruiting.candidacies.add.open')"
          @click="addOpen = true"
        />
      </template>
    </ImansSectionHeader>
    <UTabs
      v-model="view"
      :items="viewItems"
      :content="false"
      variant="link"
    />
    <HuvelaRegion
      v-if="view === 'board'"
      :query="board"
    >
      <template #default="{ data }">
        <UAlert
          v-if="data.closed.notInformed > 0"
          icon="i-lucide-mail-warning"
          color="warning"
          variant="subtle"
          :title="t('huvela.recruiting.candidacies.pipeline.not_informed', data.closed.notInformed)"
          :description="t('huvela.recruiting.candidacies.pipeline.not_informed_help')"
        />
        <div class="hidden gap-4 @3xl:grid @3xl:grid-cols-3">
          <div
            v-for="column in columns"
            :key="column.stage.id"
            class="flex min-h-32 flex-col gap-2 rounded-md border p-3"
            :class="targets.includes(column.stage.id) ? 'border-primary border-dashed bg-primary/5' : 'border-default'"
            :aria-label="column.stage.name"
            @dragover.prevent
            @drop.prevent="onDrop(column.stage.id)"
          >
            <div class="flex items-center justify-between gap-2">
              <div class="flex items-center gap-2">
                <UCheckbox
                  v-if="selecting && column.cards.length > 0"
                  :model-value="allIn(column.cards)"
                  :aria-label="t('huvela.recruiting.candidacies.pipeline.select_stage', { stage: column.stage.name })"
                  @update:model-value="toggleStage(column.cards)"
                />
                <span class="font-medium text-highlighted">{{ column.stage.name }}</span>
              </div>
              <UBadge
                color="neutral"
                variant="subtle"
                :label="String(column.cards.length)"
              />
            </div>
            <span
              v-if="targets.includes(column.stage.id)"
              class="text-sm text-primary"
            >{{ t('huvela.recruiting.candidacies.pipeline.drop_here') }}</span>
            <article
              v-for="card in column.cards"
              :key="card.id"
              class="flex flex-col gap-1 rounded-md border bg-default p-3"
              :class="selected.includes(card.id) ? 'border-primary' : 'border-default'"
              :draggable="data.canManage && data.opening.takesMoves && !selecting"
              @dragstart="onDragStart($event, card)"
              @dragend="picked = null"
            >
              <div class="flex items-start justify-between gap-2">
                <div class="flex items-start gap-2">
                  <UCheckbox
                    v-if="selecting"
                    :model-value="selected.includes(card.id)"
                    :aria-label="t('huvela.recruiting.candidacies.pipeline.select_card', { candidate: labelOf(card) })"
                    @update:model-value="toggle(card.id)"
                  />
                  <NuxtLink
                    :to="`/huvela/recruiting/candidacies/${card.id}`"
                    class="font-medium text-primary"
                  >
                    {{ labelOf(card) }}
                  </NuxtLink>
                </div>
                <UDropdownMenu
                  v-if="moveMenu(card).length > 0 && !selecting"
                  :items="moveMenu(card)"
                >
                  <ImansIconButton
                    icon="i-lucide-arrow-right-left"
                    :label="t('huvela.recruiting.candidacies.pipeline.move_to', { candidate: labelOf(card) })"
                  />
                </UDropdownMenu>
              </div>
              <span
                class="flex items-center gap-1 text-sm"
                :class="clockColor(card) === 'warning' ? 'text-warning' : 'text-muted'"
              >
                <UIcon
                  :name="clockIcon(card)"
                  class="size-4 shrink-0"
                  aria-hidden="true"
                />
                {{ clockLine(card) }}
              </span>
              <UBadge
                v-for="flag in card.requirementFlags"
                :key="flag.id"
                color="warning"
                :label="flag.requirement"
              />
              <div
                v-if="card.flags.onHold || card.flags.waiting"
                class="flex flex-wrap gap-1"
              >
                <UBadge
                  v-if="card.flags.onHold"
                  color="neutral"
                  variant="outline"
                  icon="i-lucide-pause"
                  :label="card.flags.holdReviewOn ? t('huvela.recruiting.candidacies.flags.on_hold_until', { date: format.date(card.flags.holdReviewOn) }) : t('huvela.recruiting.candidacies.flags.on_hold')"
                />
                <UBadge
                  v-if="card.flags.waiting"
                  color="neutral"
                  variant="outline"
                  icon="i-lucide-hourglass"
                  :label="t('huvela.recruiting.candidacies.flags.waiting')"
                />
              </div>
              <span class="text-sm text-muted">{{ t(`huvela.recruiting.candidacies.origins.${card.origin}`) }}</span>
            </article>
          </div>
        </div>
        <div class="@3xl:hidden">
          <UTabs
            :items="phoneTabs"
            :default-value="phoneTabs[0]?.value"
          >
            <template #stage="{ item }">
              <p
                v-if="(columns.find(column => column.stage.id === item.value)?.cards.length ?? 0) === 0"
                class="py-3 text-sm text-muted"
              >
                {{ t('huvela.recruiting.candidacies.pipeline.stage_empty') }}
              </p>
              <ul class="flex flex-col divide-y divide-default">
                <li
                  v-for="card in columns.find(column => column.stage.id === item.value)?.cards ?? []"
                  :key="card.id"
                  class="flex min-h-16 items-center justify-between gap-2 py-2"
                >
                  <div class="flex items-center gap-3">
                    <UCheckbox
                      v-if="selecting"
                      :model-value="selected.includes(card.id)"
                      :aria-label="t('huvela.recruiting.candidacies.pipeline.select_card', { candidate: labelOf(card) })"
                      @update:model-value="toggle(card.id)"
                    />
                    <NuxtLink
                      :to="`/huvela/recruiting/candidacies/${card.id}`"
                      class="flex flex-col"
                    >
                      <span class="font-medium text-primary">{{ labelOf(card) }}</span>
                      <span
                        class="text-sm"
                        :class="clockColor(card) === 'warning' ? 'text-warning' : 'text-muted'"
                      >{{ clockLine(card) }}</span>
                      <span
                        v-if="card.flags.onHold || card.flags.waiting"
                        class="text-sm text-muted"
                      >{{ [card.flags.onHold ? t('huvela.recruiting.candidacies.flags.on_hold') : null, card.flags.waiting ? t('huvela.recruiting.candidacies.flags.waiting') : null].filter(Boolean).join(' · ') }}</span>
                    </NuxtLink>
                  </div>
                  <UDropdownMenu
                    v-if="moveMenu(card).length > 0 && !selecting"
                    :items="moveMenu(card)"
                  >
                    <ImansIconButton
                      icon="i-lucide-arrow-right-left"
                      :label="t('huvela.recruiting.candidacies.pipeline.move_to', { candidate: labelOf(card) })"
                    />
                  </UDropdownMenu>
                </li>
              </ul>
            </template>
          </UTabs>
        </div>
      </template>
    </HuvelaRegion>
    <template v-else>
      <div class="flex flex-col gap-2 @3xl:flex-row @3xl:items-center">
        <UInput
          v-model="search"
          class="w-full @3xl:w-72"
          icon="i-lucide-search"
          :placeholder="t('huvela.recruiting.candidacies.pipeline.search')"
          :aria-label="t('huvela.recruiting.candidacies.pipeline.search')"
        />
        <USelect
          v-model="listState"
          class="w-full @3xl:w-48"
          :items="stateItems"
          :aria-label="t('huvela.recruiting.candidacies.fields.state')"
        />
        <USwitch
          v-model="overdueOnly"
          :label="t('huvela.recruiting.candidacies.pipeline.overdue_only')"
        />
      </div>
      <HuvelaRegion
        :query="list"
        :empty="{ icon: 'i-lucide-user-search', title: t('huvela.recruiting.candidacies.pipeline.empty_title'), description: t('huvela.recruiting.candidacies.pipeline.empty_description') }"
      >
        <template #default="{ data }">
          <HuvelaTable
            :data="data"
            :caption="t('huvela.recruiting.candidacies.pipeline.title')"
          >
            <template #table>
              <UTable
                :data="[...data]"
                :columns="tableColumns"
                :caption="t('huvela.recruiting.candidacies.pipeline.title')"
              >
                <template #select-cell="{ row }">
                  <UCheckbox
                    :model-value="selected.includes(row.original.id)"
                    :aria-label="t('huvela.recruiting.candidacies.pipeline.select_card', { candidate: labelOf(row.original) })"
                    @update:model-value="toggle(row.original.id)"
                  />
                </template>
                <template #name-cell="{ row }">
                  <NuxtLink
                    :to="`/huvela/recruiting/candidacies/${row.original.id}`"
                    class="font-medium text-primary"
                  >
                    {{ labelOf(row.original) }}
                  </NuxtLink>
                </template>
                <template #stage-cell="{ row }">
                  {{ stageName(row.original.stageId) }}
                </template>
                <template #clock-cell="{ row }">
                  <span :class="clockColor(row.original) === 'warning' ? 'text-warning' : ''">{{ row.original.state === 'active' ? clockLine(row.original) : '—' }}</span>
                </template>
                <template #state-cell="{ row }">
                  <div class="flex flex-wrap gap-1">
                    <UBadge
                      :color="row.original.state === 'active' ? 'info' : 'neutral'"
                      variant="subtle"
                      :label="row.original.outcome ? t(`huvela.recruiting.configuration.outcomes.${row.original.outcome}`) : t('huvela.recruiting.candidacies.states.active')"
                    />
                    <UBadge
                      v-if="row.original.flags.onHold"
                      color="neutral"
                      variant="outline"
                      icon="i-lucide-pause"
                      :label="t('huvela.recruiting.candidacies.flags.on_hold')"
                    />
                    <UBadge
                      v-if="row.original.flags.waiting"
                      color="neutral"
                      variant="outline"
                      icon="i-lucide-hourglass"
                      :label="t('huvela.recruiting.candidacies.flags.waiting')"
                    />
                    <UBadge
                      v-if="row.original.notInformed"
                      color="warning"
                      variant="outline"
                      icon="i-lucide-mail-warning"
                      :label="t('huvela.recruiting.candidacies.flags.not_informed')"
                    />
                    <span
                      v-if="reasonLabel(row.original.closeReason)"
                      class="text-sm text-muted"
                    >{{ reasonLabel(row.original.closeReason) }}</span>
                  </div>
                </template>
              </UTable>
            </template>
            <template #card="{ row }">
              <div class="flex min-h-16 items-start gap-3 py-1">
                <UCheckbox
                  v-if="selecting"
                  :model-value="selected.includes(row.id)"
                  :aria-label="t('huvela.recruiting.candidacies.pipeline.select_card', { candidate: labelOf(row) })"
                  @update:model-value="toggle(row.id)"
                />
                <NuxtLink
                  :to="`/huvela/recruiting/candidacies/${row.id}`"
                  class="flex flex-col gap-1"
                >
                  <span class="font-medium text-highlighted">{{ labelOf(row) }}</span>
                  <span class="text-sm text-muted">{{ stageName(row.stageId) }} · {{ row.outcome ? t(`huvela.recruiting.configuration.outcomes.${row.outcome}`) : t('huvela.recruiting.candidacies.states.active') }}</span>
                  <span
                    v-if="row.state === 'active'"
                    class="text-sm"
                    :class="clockColor(row) === 'warning' ? 'text-warning' : 'text-muted'"
                  >{{ clockLine(row) }}</span>
                  <span
                    v-if="row.flags.onHold || row.flags.waiting"
                    class="text-sm text-muted"
                  >{{ [row.flags.onHold ? t('huvela.recruiting.candidacies.flags.on_hold') : null, row.flags.waiting ? t('huvela.recruiting.candidacies.flags.waiting') : null].filter(Boolean).join(' · ') }}</span>
                  <span
                    v-if="row.notInformed"
                    class="text-sm text-warning"
                  >{{ t('huvela.recruiting.candidacies.flags.not_informed') }}</span>
                  <span
                    v-if="row.closedAt"
                    class="text-sm text-muted"
                  >{{ format.instant(row.closedAt) }}</span>
                </NuxtLink>
              </div>
            </template>
          </HuvelaTable>
        </template>
      </HuvelaRegion>
    </template>
    <ImansBulkActionBar
      v-if="selecting"
      :count="selected.length"
      :actions="bulkActions"
      @action="onBulkAction"
      @clear="selected = []"
    />
    <CandidateForm
      v-model:open="addOpen"
      :opening-id="openingId"
      @saved="changed()"
    />
    <MoveForm
      v-model:open="moveOpen"
      :candidacy="moving ? { id: moving.id, version: moving.version, stageId: moving.stageId, label: labelOf(moving) } : null"
      :stages="board.data?.stages ?? []"
      :close-reasons="board.data?.closeReasons ?? []"
      :target="target"
      @saved="changed()"
    />
    <BulkForm
      v-model:open="bulkOpen"
      :selection="selection"
      :stages="board.data?.stages ?? []"
      :close-reasons="board.data?.closeReasons ?? []"
      :initial-action="bulkAction"
      @done="onBulkDone"
    />
  </section>
</template>
