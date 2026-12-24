<script setup lang="ts">
/**
 * The route flow editor: a draft of a Route Variant drawn as a left-to-right flow, the conditions
 * (when the variant applies, its priority) first, then the stage cards in order, then the fallback
 * holder and the expiry. From `@3xl` of the page the flow is a row; below, a column.
 *
 * - **Reordering.** Stage cards are dragged by their handle (`SortableList`); "Move left" and
 *   "Move right" in a card's menu are the keyboard path, and the up and down buttons the phone's.
 *   Stages a Country Pack requires carry their reason and cannot be moved or removed; the others
 *   move around them.
 * - **Editing.** The conditions, a stage (seats, quorum, due rule, reminder, escalation) and the
 *   fallback are edited in a side form (`RoutePartForm`) that fills the draft.
 * - **Publishing.** Nothing is written until "Review and publish": a slideover shows what the
 *   draft changes against `previous` (the version in force, or the default route for a new
 *   variant) and then runs the existing command, which makes a new immutable version.
 */
import type { DropdownMenuItem } from '@nuxt/ui';
import { useElementSize } from '@vueuse/core';
import { computed, ref, useTemplateRef } from 'vue';
import { SortableList, useSortableListCopy } from '../visual';
import { type RequestTypeRoutes, type RouteState, type RouteVersionRow, type StageState, emptyStage, publishInput, routeSchema, routeState, stageDefinitionOf } from './forms';
import RoutePartForm from './RoutePartForm.vue';
import RoutePublishForm from './RoutePublishForm.vue';
import { type RoutePart, type RouteSnapshot, type RouteStart, conditionsText, expiryText, lockReason, ruleInWords, stageSummary } from './route-flow';
import { useRouteWords } from './words';

const props = defineProps<{
  requestType: RequestTypeRoutes;
  /** The variant to add a version to; `null` for a new variant. */
  variant: string | null;
  /** The variant's current number, 0 for a new one. */
  version: number;
  start: RouteStart;
  /** What the draft is compared with before publishing, and its name. */
  previous: RouteSnapshot;
  previousLabel: string;
}>();
const emit = defineEmits<{ saved: [version: RouteVersionRow]; close: [] }>();

const { t } = useI18n();
const words = useRouteWords();
const form = useImansForm(routeSchema, routeState(props.start.definition, props.start, t));
const published = ref(false);
const { confirmDiscard } = useImansUnsavedChanges(() => !published.value && form.isDirty.value);

const root = useTemplateRef<HTMLElement>('root');
const { width } = useElementSize(root);
// The flow is a row from `@3xl` (48rem) of the page; the menu offers "Move left" and "Move right" only there.
const wide = computed(() => width.value >= 768);

const title = computed(() => (props.variant ? t('huvela.approvals.editor.title_version') : t('huvela.approvals.editor.title_new')));
const sortCopy = useSortableListCopy(() => t('huvela.approvals.flow.stages'));
const draft = computed(() => publishInput(props.requestType.key, props.variant, form.state, props.requestType.facts));

// Each stage keeps one key for the list while its code is being edited.
const keys = new WeakMap<StageState, string>();
let counter = 0;
function keyOf(stage: StageState): string {
  let key = keys.get(stage);
  if (key === undefined) {
    counter += 1;
    key = `stage-${counter}`;
    keys.set(stage, key);
  }
  return key;
}

const lockOf = (stage: StageState) => lockReason(stage, props.requestType.requiredStages, words.t);
const isLocked = (stage: StageState) => lockOf(stage) !== null;
const stageLabel = (stage: StageState) => stage.label.trim() || stage.key;
const summaryOf = (stage: StageState) => stageSummary(stageDefinitionOf(stage, props.requestType.facts), words);
const conditions = computed(() => conditionsText(draft.value.conditions, words) ?? t('huvela.approvals.flow.always'));
const fallback = computed(() => ruleInWords(draft.value.definition.fallback, words));
const expiry = computed(() => expiryText(draft.value.definition.expiry, words.t));

const part = ref<RoutePart | null>(null);
const partOpen = ref(false);
const publishOpen = ref(false);

function openPart(next: RoutePart) {
  part.value = next;
  partOpen.value = true;
}

/** Takes back the side form's copy, replacing only the part it edited (so stages keep their place in the list). */
function apply(edited: RouteState) {
  const target = part.value;
  if (!target) return;
  if (target.kind === 'variant') {
    form.state.name = edited.name;
    form.state.priority = edited.priority;
    form.state.conditions = edited.conditions;
    form.state.retired = edited.retired;
  }
  else if (target.kind === 'fallback') {
    form.state.fallback = edited.fallback;
    form.state.expiryDays = edited.expiryDays;
  }
  else {
    const stage = form.state.stages[target.index];
    const next = edited.stages[target.index];
    if (stage && next) Object.assign(stage, next);
  }
}

function addStage() {
  const used = new Set(form.state.stages.map(stage => stage.key));
  let number = form.state.stages.length;
  let stage = emptyStage(number);
  while (used.has(stage.key)) {
    number += 1;
    stage = emptyStage(number);
  }
  form.state.stages.push(stage);
  openPart({ kind: 'stage', index: form.state.stages.length - 1 });
}

function stageMenu(index: number, canEarlier: boolean, canLater: boolean, step: (direction: -1 | 1) => void): DropdownMenuItem[] {
  const items: DropdownMenuItem[] = [];
  if (wide.value) {
    items.push(
      { label: t('huvela.approvals.flow.move_left'), icon: 'i-lucide-arrow-left', disabled: !canEarlier, onSelect: () => step(-1) },
      { label: t('huvela.approvals.flow.move_right'), icon: 'i-lucide-arrow-right', disabled: !canLater, onSelect: () => step(1) },
    );
  }
  items.push({ label: t('huvela.approvals.editor.remove_stage'), icon: 'i-lucide-trash-2', disabled: form.state.stages.length <= 1, onSelect: () => form.state.stages.splice(index, 1) });
  return items;
}

function review() {
  if (!form.state.name.trim()) {
    openPart({ kind: 'variant' });
    return;
  }
  publishOpen.value = true;
}

async function cancel() {
  if (await confirmDiscard()) emit('close');
}

function onSaved(version: RouteVersionRow) {
  published.value = true;
  emit('saved', version);
}
</script>

<template>
  <div
    ref="root"
    class="flex flex-col gap-4"
  >
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="flex min-w-0 flex-col gap-1">
        <h2 class="font-heading text-lg font-medium text-highlighted">
          {{ title }}
        </h2>
        <p class="text-sm text-muted">
          {{ t(requestType.labelKey) }} · {{ t('huvela.approvals.flow.help') }}
        </p>
      </div>
      <div class="flex flex-wrap items-center gap-3">
        <UButton
          :label="t('huvela.approvals.flow.cancel')"
          color="neutral"
          variant="outline"
          @click="cancel"
        />
        <UButton
          :label="t('huvela.approvals.flow.review')"
          icon="i-lucide-git-compare"
          color="primary"
          :disabled="!form.isDirty.value"
          @click="review"
        />
      </div>
    </div>

    <div class="flex flex-col gap-3 @3xl:flex-row @3xl:items-stretch @3xl:overflow-x-auto @3xl:pb-2">
      <UCard class="@3xl:w-64 @3xl:shrink-0">
        <div class="flex flex-col gap-3">
          <span class="text-xs font-medium uppercase text-muted">{{ t('huvela.approvals.editor.applies_when') }}</span>
          <h3 class="font-heading font-medium text-highlighted">
            {{ form.state.name.trim() || t('huvela.approvals.flow.unnamed') }}
          </h3>
          <p class="text-sm">
            {{ conditions }}
          </p>
          <p class="text-sm text-muted">
            {{ t('huvela.approvals.routes.priority', { priority: form.state.priority }) }}
          </p>
          <div v-if="form.state.retired">
            <UBadge
              :label="t('huvela.approvals.routes.retired')"
              color="neutral"
              variant="subtle"
            />
          </div>
          <div>
            <UButton
              :label="t('huvela.approvals.flow.edit')"
              :aria-label="t('huvela.approvals.flow.edit_conditions')"
              icon="i-lucide-pencil"
              color="neutral"
              variant="outline"
              @click="openPart({ kind: 'variant' })"
            />
          </div>
        </div>
      </UCard>

      <UIcon
        name="i-lucide-arrow-right"
        class="hidden size-5 shrink-0 self-center text-muted @3xl:block"
        aria-hidden="true"
      />

      <SortableList
        v-model="form.state.stages"
        class="@3xl:shrink-0"
        :item-key="keyOf"
        :item-label="stageLabel"
        :locked="isLocked"
        :copy="sortCopy"
        layout="row"
        buttons="column"
        item-class="@3xl:w-72"
      >
        <template #item="{ item, index, locked, canEarlier, canLater, step }">
          <UCard class="h-full">
            <div
              v-for="(summary, summaryIndex) in [summaryOf(item)]"
              :key="summaryIndex"
              class="flex flex-col gap-3"
            >
              <div class="flex items-start justify-between gap-2">
                <div class="flex min-w-0 flex-col">
                  <span class="text-xs text-muted">{{ t('huvela.approvals.editor.stage', { number: index + 1 }) }}</span>
                  <h3 class="font-heading font-medium text-highlighted">
                    {{ stageLabel(item) }}
                  </h3>
                </div>
                <UDropdownMenu
                  v-if="!locked"
                  :items="stageMenu(index, canEarlier, canLater, step)"
                  :content="{ align: 'end' }"
                >
                  <ImansIconButton
                    icon="i-lucide-ellipsis-vertical"
                    :label="t('huvela.approvals.flow.stage_menu', { name: stageLabel(item) })"
                    variant="ghost"
                  />
                </UDropdownMenu>
              </div>
              <p
                v-if="locked"
                class="flex items-start gap-1 text-sm text-muted"
              >
                <UIcon
                  name="i-lucide-lock"
                  class="mt-0.5 size-4 shrink-0"
                  aria-hidden="true"
                />
                {{ lockOf(item) }}
              </p>
              <dl class="flex flex-col gap-2 text-sm">
                <div>
                  <dt class="text-muted">
                    {{ t('huvela.approvals.flow.diff.seats') }}
                  </dt>
                  <dd>
                    <ul>
                      <li
                        v-for="(seat, seatIndex) in summary.seats"
                        :key="seatIndex"
                      >
                        {{ seat }}
                      </li>
                    </ul>
                  </dd>
                </div>
                <div>
                  <dt class="text-muted">
                    {{ t('huvela.approvals.flow.diff.quorum') }}
                  </dt>
                  <dd>{{ summary.quorum }}</dd>
                </div>
                <div>
                  <dt class="text-muted">
                    {{ t('huvela.approvals.flow.diff.due') }}
                  </dt>
                  <dd>{{ summary.due ?? t('huvela.approvals.flow.no_due') }}</dd>
                </div>
                <div v-if="summary.reminder">
                  <dt class="text-muted">
                    {{ t('huvela.approvals.flow.diff.reminder') }}
                  </dt>
                  <dd>{{ summary.reminder }}</dd>
                </div>
                <div v-if="summary.escalation">
                  <dt class="text-muted">
                    {{ t('huvela.approvals.flow.diff.escalation') }}
                  </dt>
                  <dd>{{ summary.escalation }}</dd>
                </div>
                <div v-if="summary.conditions">
                  <dt class="text-muted">
                    {{ t('huvela.approvals.editor.stage_applies_when') }}
                  </dt>
                  <dd>{{ summary.conditions }}</dd>
                </div>
              </dl>
              <div>
                <UButton
                  :label="t('huvela.approvals.flow.edit')"
                  :aria-label="t('huvela.approvals.flow.edit_named', { name: stageLabel(item) })"
                  icon="i-lucide-pencil"
                  color="neutral"
                  variant="outline"
                  @click="openPart({ kind: 'stage', index })"
                />
              </div>
            </div>
          </UCard>
        </template>
      </SortableList>

      <div class="flex @3xl:shrink-0 @3xl:items-center">
        <UButton
          :label="t('huvela.approvals.editor.add_stage')"
          icon="i-lucide-plus"
          color="neutral"
          variant="outline"
          @click="addStage"
        />
      </div>

      <UIcon
        name="i-lucide-arrow-right"
        class="hidden size-5 shrink-0 self-center text-muted @3xl:block"
        aria-hidden="true"
      />

      <UCard class="@3xl:w-64 @3xl:shrink-0">
        <div class="flex flex-col gap-3">
          <span class="text-xs font-medium uppercase text-muted">{{ t('huvela.approvals.editor.fallback') }}</span>
          <p class="text-sm font-medium text-highlighted">
            {{ fallback }}
          </p>
          <p class="text-sm text-muted">
            {{ t('huvela.approvals.editor.fallback_help') }}
          </p>
          <p class="text-sm">
            {{ expiry }}
          </p>
          <div>
            <UButton
              :label="t('huvela.approvals.flow.edit')"
              :aria-label="t('huvela.approvals.flow.edit_fallback')"
              icon="i-lucide-pencil"
              color="neutral"
              variant="outline"
              @click="openPart({ kind: 'fallback' })"
            />
          </div>
        </div>
      </UCard>
    </div>

    <RoutePartForm
      v-model:open="partOpen"
      :request-type="requestType"
      :part="part"
      :draft="form.state"
      @apply="apply"
    />
    <RoutePublishForm
      v-model:open="publishOpen"
      :request-type="requestType"
      :variant="variant"
      :version="version"
      :draft="form.state"
      :previous="previous"
      :previous-label="previousLabel"
      @saved="onSaved"
    />
  </div>
</template>
