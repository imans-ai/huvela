<script setup lang="ts">
/**
 * One Reorganization plan on the org canvas. The chart is the one on the plan's date as the server
 * computed it from the plan's rows, the proposed structure drawn over the current one (removed
 * units faint in their old place, a dashed line from a moved unit's old parent), or the two side by
 * side ("Compare"), each changed unit with an icon and a label.
 *
 * - **Steps.** A unit's menu, or Enter on it, offers the verbs it allows (add a unit under it,
 *   rename, move, close); dragging a unit onto another opens the move with the new parent filled
 *   in. Every verb opens a sheet, and the step is saved to the draft through the plan command
 *   (`changeReorganization`): the canvas writes nothing by itself. The steps are listed beside the
 *   canvas in order, its list twin, with undo and redo (each also a save of the draft).
 * - **Consequences.** Tabs under the canvas: people moved and left in a closing unit, manager
 *   changes, the access diff and the approvals whose approver changes.
 * - **Locked.** Only a draft changes. A plan waiting for approval, applied or closed is read only,
 *   and the page names the units this plan shares with another plan waiting for approval.
 * - **Phone** (under `@3xl` of the container): the steps and the consequences, with the canvas
 *   behind "Show chart".
 *
 * Actions follow the state: edit the details and submit a draft, withdraw it, cancel an applied plan
 * before its date.
 */
import { useElementSize } from '@vueuse/core';
import { computed, nextTick, ref, watch } from 'vue';
import { useCatalogOptions } from '../../../../kernel/catalog';
import { HuvelaRegion } from '../../../../kernel/screens';
import { useTimeFormat } from '../../../../kernel/time';
import { type GraphNode, GraphCanvas, useGraphCanvasCopy } from '../../../../kernel/visual';
import PlanConsequences from './PlanConsequences.vue';
import PlanNodeCard from './PlanNodeCard.vue';
import PlanStepSheet from './PlanStepSheet.vue';
import PlanStepsList from './PlanStepsList.vue';
import PlanTreeList from './PlanTreeList.vue';
import ReorganizationForm from './ReorganizationForm.vue';
import {
  type NodeDiff, type OperationStack, type PlanGraph, type PlanNodeData, type PlanStep, type PlanVerb, type StepInput, changedNodes, dropRefusal, operationStack, overlayGraph, payloadOf,
  sideGraph, stepFor, stepsOf, verbsFor, withDependents,
} from './planner';
import { useCancelReorganization, useChangeReorganization, useReorganization, useSubmitReorganization, useWithdrawReorganization } from './queries';
import { type ReorganizationView, STATE_COLORS } from './types';

const props = defineProps<{ planId: string }>();
const emit = defineEmits<{ changed: []; back: [] }>();

const { t } = useI18n();
const toast = useToast();
const format = useTimeFormat();
const prefix = 'huvela.people.movements_reorganizations';
const plan = useReorganization(() => props.planId);
const change = useChangeReorganization(() => props.planId);
const submit = useSubmitReorganization(() => props.planId);
const withdraw = useWithdrawReorganization(() => props.planId);
const cancel = useCancelReorganization(() => props.planId);
const types = useCatalogOptions('org.unit_type');
const typeLabels = computed(() => new Map(types.options.value.map(option => [option.value, option.label])));

const editing = ref(false);
const message = ref<string | null>(null);
const confirming = ref<'withdraw' | 'cancel' | null>(null);
const reason = ref('');

// ---- the steps, with undo and redo; every change is a save of the draft

const stack = ref<OperationStack<PlanStep>>(operationStack.of([]));
watch(() => plan.data, (view) => {
  if (view) stack.value = { applied: stepsOf(view), undone: stack.value.undone };
}, { immediate: true });

async function save(next: OperationStack<PlanStep>): Promise<boolean> {
  const view = plan.data;
  if (!view || !view.can.edit) return false;
  message.value = null;
  const saved = await change.run(payloadOf(view, next.applied), { expectedVersion: view.version });
  if (!saved) {
    message.value = change.message ?? null;
    return false;
  }
  stack.value = { applied: stepsOf(saved), undone: next.undone };
  await plan.refresh();
  emit('changed');
  return true;
}

const undo = () => void save(operationStack.undo(stack.value));
const redo = () => void save(operationStack.redo(stack.value));
const removeStep = (index: number) => void save(operationStack.remove(stack.value, withDependents(stack.value.applied, index)));

// ---- what the chart shows

const diff = computed(() => (plan.data ? changedNodes(plan.data.structures.before, plan.data.structures.after) : new Map<string, NodeDiff>()));
const names = computed(() => new Map((plan.data ? [...plan.data.structures.before.nodes, ...plan.data.structures.after.nodes] : []).map(node => [node.id, node.name])));
const nameOf = (id: string | null): string => (id === null ? '—' : names.value.get(id) ?? t(`${prefix}.preview.unit_unknown`));

/** Each node's accessible name says what the plan does to it. */
function labelled(graph: PlanGraph): { nodes: GraphNode<PlanNodeData>[]; edges: PlanGraph['edges'] } {
  return {
    nodes: graph.nodes.map(node => ({
      ...node,
      label: node.data.changes.length === 0
        ? node.data.unit.name
        : `${node.data.unit.name} (${node.data.changes.map(item => t(`${prefix}.planner.changes.${item}`)).join(', ')})`,
    })),
    edges: graph.edges,
  };
}
const overlay = computed(() => (plan.data ? labelled(overlayGraph(plan.data.structures.before, plan.data.structures.after, diff.value)) : { nodes: [], edges: [] }));
const beforeGraph = computed(() => (plan.data ? labelled(sideGraph(plan.data.structures.before, diff.value, 'before')) : { nodes: [], edges: [] }));
const afterGraph = computed(() => (plan.data ? labelled(sideGraph(plan.data.structures.after, diff.value, 'after')) : { nodes: [], edges: [] }));

const verbsOf = (unitId: string): PlanVerb[] => (plan.data?.can.edit ? verbsFor(plan.data.structures.after, stack.value.applied, diff.value, unitId) : []);
const previousParent = (unitId: string): string | null => {
  const id = diff.value.get(unitId)?.previousParentId ?? null;
  return diff.value.get(unitId)?.changes.includes('moved') && id ? nameOf(id) : null;
};

// ---- the canvas, the comparison and the phone

const root = ref<HTMLElement | null>(null);
const { width } = useElementSize(root);
/** Under `@3xl` (48rem): the steps and the consequences; the canvas behind "Show chart". */
const compact = computed(() => width.value > 0 && width.value < 768);
const showChart = ref(false);
const mode = ref<'proposed' | 'compare'>('proposed');
const shownMode = computed(() => (compact.value ? 'proposed' : mode.value));
const canvasView = ref<'canvas' | 'list'>('canvas');
const selected = ref<string | null>(null);

const graphCopy = useGraphCanvasCopy();
const date = computed(() => (plan.data ? format.date(plan.data.effectiveDate) : ''));
const proposedCopy = computed(() => ({ ...graphCopy.value, canvas: t(`${prefix}.planner.canvas`, { date: date.value }) }));
const beforeCopy = computed(() => ({ ...graphCopy.value, canvas: t(`${prefix}.planner.canvas_before`, { date: date.value }) }));
const afterCopy = computed(() => ({ ...graphCopy.value, canvas: t(`${prefix}.planner.canvas_after`, { date: date.value }) }));

interface CanvasHandle {
  focus(id: string): Promise<void>;
}
const canvases = ref<Record<'proposed' | 'before' | 'after', CanvasHandle | null>>({ proposed: null, before: null, after: null });
const setCanvas = (key: 'proposed' | 'before' | 'after') => (element: unknown): void => {
  canvases.value[key] = element as CanvasHandle | null;
};

/** Side by side, the two charts follow one selection, so both centre on the same unit. */
watch(selected, (id) => {
  if (!id || shownMode.value !== 'compare') return;
  void canvases.value.before?.focus(id);
  void canvases.value.after?.focus(id);
});

/** "Show" on a step: the unit is selected and centred on the chart (shown first on a phone). */
async function show(unitId: string): Promise<void> {
  if (compact.value) showChart.value = true;
  selected.value = unitId;
  await nextTick();
  if (shownMode.value === 'compare') {
    void canvases.value.before?.focus(unitId);
    void canvases.value.after?.focus(unitId);
  }
  else void canvases.value.proposed?.focus(unitId);
}

// ---- the sheet a verb opens

const sheet = ref<{ unitId: string; verb: PlanVerb | null; parentId: string | null } | null>(null);
const sheetOpen = ref(false);
const sheetError = ref<string | null>(null);

async function openSheet(unitId: string, verb: PlanVerb | null, parentId: string | null = null): Promise<void> {
  if (verbsOf(unitId).length === 0) {
    if (plan.data?.can.edit) toast.add({ title: t(`${prefix}.planner.no_verbs`, { name: nameOf(unitId) }), color: 'neutral' });
    return;
  }
  sheet.value = { unitId, verb, parentId };
  sheetError.value = null;
  await nextTick();
  sheetOpen.value = true;
}

function onDrop(drop: { id: string; targetId: string }): void {
  const view = plan.data;
  if (!view?.can.edit) return;
  const refusal = dropRefusal(view.structures.after, stack.value.applied, diff.value, drop.id, drop.targetId);
  if (refusal === null) {
    void openSheet(drop.id, 'move', drop.targetId);
    return;
  }
  toast.add({ title: t(`${prefix}.planner.refused.${refusal}`, { name: nameOf(drop.id), parent: nameOf(drop.targetId) }), color: 'warning' });
}

async function onStep(input: StepInput): Promise<void> {
  sheetError.value = null;
  if (await save(operationStack.apply(stack.value, stepFor(input, stack.value.applied)))) {
    sheetOpen.value = false;
    return;
  }
  sheetError.value = message.value;
}

// ---- the plan's own actions

async function onSubmit(view: ReorganizationView) {
  message.value = null;
  if (!(await submit.run({}, { expectedVersion: view.version }))) {
    message.value = submit.message ?? null;
    return;
  }
  message.value = t(`${prefix}.preview.submitted`);
  await plan.refresh();
  emit('changed');
}

async function onConfirm(view: ReorganizationView) {
  message.value = null;
  const command = confirming.value === 'cancel' ? cancel : withdraw;
  if (!(await command.run({ reason: reason.value.trim() }, { expectedVersion: view.version }))) {
    message.value = command.message ?? null;
    return;
  }
  confirming.value = null;
  reason.value = '';
  await plan.refresh();
  emit('changed');
}

async function onSaved() {
  await plan.refresh();
  emit('changed');
}
</script>

<template>
  <div
    ref="root"
    class="flex flex-col gap-6"
  >
    <div>
      <UButton
        :label="t(`${prefix}.planner.back`)"
        icon="i-lucide-arrow-left"
        color="neutral"
        variant="ghost"
        @click="emit('back')"
      />
    </div>
    <HuvelaRegion :query="plan">
      <template #default="{ data: view }">
        <div class="flex flex-col gap-6">
          <ImansSectionHeader
            :title="view.name"
            :description="t(`${prefix}.preview.summary`, { date: format.date(view.effectiveDate) })"
          >
            <template #actions>
              <UBadge
                :label="t(`${prefix}.states.${view.state}`)"
                :color="STATE_COLORS[view.state]"
                variant="subtle"
              />
            </template>
          </ImansSectionHeader>
          <p
            v-if="view.note"
            class="text-sm text-muted"
          >
            {{ view.note }}
          </p>

          <div class="flex flex-wrap gap-3">
            <UButton
              v-if="view.can.edit"
              :label="t(`${prefix}.planner.edit_details`)"
              icon="i-lucide-pencil"
              color="neutral"
              variant="outline"
              @click="editing = true"
            />
            <UButton
              v-if="view.state === 'draft'"
              :label="t(`${prefix}.preview.submit`)"
              icon="i-lucide-send"
              color="primary"
              :disabled="!view.can.submit"
              :loading="submit.pending"
              @click="onSubmit(view)"
            />
            <UButton
              v-if="view.can.withdraw"
              :label="t(`${prefix}.preview.withdraw`)"
              color="neutral"
              variant="outline"
              @click="confirming = 'withdraw'"
            />
            <UButton
              v-if="view.can.cancel"
              :label="t(`${prefix}.preview.cancel`)"
              color="neutral"
              variant="outline"
              @click="confirming = 'cancel'"
            />
            <UButton
              v-if="view.approvalCaseId"
              :label="t(`${prefix}.preview.open_case`)"
              :to="`/huvela/approvals/${view.approvalCaseId}`"
              color="neutral"
              variant="outline"
            />
            <UButton
              v-if="view.batchId"
              :label="t(`${prefix}.preview.open_batch`)"
              :to="`/huvela/people/batches?batch=${view.batchId}`"
              color="neutral"
              variant="outline"
            />
          </div>
          <p
            v-if="message"
            class="text-sm"
            role="status"
          >
            {{ message }}
          </p>
          <div
            v-if="confirming"
            class="flex flex-col gap-3"
          >
            <UFormField
              name="reason"
              :label="t(`${prefix}.fields.${confirming}_reason`)"
              required
            >
              <UTextarea
                v-model="reason"
                class="w-full"
                :rows="2"
              />
            </UFormField>
            <div class="flex gap-3">
              <UButton
                :label="t(`${prefix}.preview.${confirming}_confirm`)"
                color="error"
                :disabled="!reason.trim()"
                :loading="withdraw.pending || cancel.pending"
                @click="onConfirm(view)"
              />
              <UButton
                :label="t(`${prefix}.preview.keep`)"
                color="neutral"
                variant="ghost"
                @click="confirming = null"
              />
            </div>
          </div>

          <UAlert
            v-if="!view.can.edit"
            color="neutral"
            variant="subtle"
            icon="i-lucide-lock"
            :title="t(`${prefix}.planner.locked`, { state: t(`${prefix}.states.${view.state}`) })"
          />
          <UAlert
            v-if="view.conflicts.length > 0"
            color="warning"
            variant="subtle"
            icon="i-lucide-git-merge"
            :title="t(`${prefix}.planner.conflicts_title`)"
          >
            <template #description>
              <ul class="flex flex-col gap-1">
                <li
                  v-for="conflict in view.conflicts"
                  :key="conflict.planId"
                >
                  {{ t(`${prefix}.planner.conflict`, { plan: conflict.name, units: conflict.unitIds.map((id) => nameOf(id)).join(', ') }) }}
                </li>
              </ul>
            </template>
          </UAlert>
          <UAlert
            v-if="view.returnedFor"
            color="warning"
            variant="subtle"
            icon="i-lucide-undo-2"
            :title="t(`${prefix}.preview.returned`)"
            :description="t(`${prefix}.issues.${view.returnedFor}`)"
          />
          <section
            v-if="view.issues.length > 0"
            class="flex flex-col gap-2"
          >
            <h3 class="flex items-center gap-2 text-sm font-medium text-error">
              <UIcon
                name="i-lucide-circle-x"
                class="size-4 shrink-0"
                aria-hidden="true"
              />
              {{ t(`${prefix}.preview.issues`, { count: view.issues.length }, view.issues.length) }}
            </h3>
            <ul class="flex flex-col gap-1 text-sm">
              <li
                v-for="(issue, index) in view.issues"
                :key="index"
              >
                {{ t(`${prefix}.issues.${issue.rule}`, issue.params ?? {}, Number(issue.params?.count ?? 1)) }}
              </li>
            </ul>
          </section>

          <div class="grid grid-cols-1 gap-6 @5xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <section
              class="flex min-w-0 flex-col gap-3"
              :aria-label="t(`${prefix}.planner.chart`)"
            >
              <div
                v-if="compact"
                class="flex"
              >
                <UButton
                  :label="t(showChart ? `${prefix}.planner.hide_chart` : `${prefix}.planner.show_chart`)"
                  icon="i-lucide-network"
                  color="neutral"
                  variant="outline"
                  :aria-expanded="showChart"
                  @click="showChart = !showChart"
                />
              </div>
              <div
                v-else
                role="group"
                :aria-label="t(`${prefix}.planner.mode_label`)"
                class="flex flex-wrap items-center gap-2"
              >
                <UButton
                  :label="t(`${prefix}.planner.mode_proposed`)"
                  icon="i-lucide-layers"
                  color="neutral"
                  :variant="mode === 'proposed' ? 'subtle' : 'outline'"
                  :aria-pressed="mode === 'proposed'"
                  @click="mode = 'proposed'"
                />
                <UButton
                  :label="t(`${prefix}.planner.mode_compare`)"
                  icon="i-lucide-columns-2"
                  color="neutral"
                  :variant="mode === 'compare' ? 'subtle' : 'outline'"
                  :aria-pressed="mode === 'compare'"
                  @click="mode = 'compare'"
                />
              </div>

              <template v-if="!compact || showChart">
                <template v-if="shownMode === 'proposed'">
                  <GraphCanvas
                    :ref="setCanvas('proposed')"
                    v-model:selected="selected"
                    v-model:view="canvasView"
                    :nodes="overlay.nodes"
                    :edges="overlay.edges"
                    :copy="proposedCopy"
                    :node-width="260"
                    :node-height="132"
                    :draggable="view.can.edit"
                    :min-fit-zoom="0.5"
                    @open="openSheet($event, null)"
                    @drop="onDrop"
                  >
                    <template #node="{ node, zoom }">
                      <PlanNodeCard
                        :data="node.data"
                        :zoom="zoom"
                        :type-label="typeLabels.get(node.data.unit.typeCode) ?? node.data.unit.typeCode"
                        :verbs="verbsOf(node.id)"
                        :previous-parent="previousParent(node.id)"
                        @verb="openSheet(node.id, $event)"
                      />
                    </template>
                    <template #list>
                      <div class="rounded-md border border-default p-2">
                        <PlanTreeList
                          :graph="overlay"
                          :selected="selected"
                          :verbs-of="verbsOf"
                          @select="selected = $event"
                          @verb="openSheet($event.unitId, $event.verb)"
                        />
                      </div>
                    </template>
                  </GraphCanvas>
                  <p class="flex items-start gap-2 text-sm text-muted">
                    <UIcon
                      name="i-lucide-info"
                      class="mt-0.5 size-4 shrink-0"
                      aria-hidden="true"
                    />
                    {{ t(`${prefix}.planner.legend`) }}
                  </p>
                </template>
                <div
                  v-else
                  class="grid grid-cols-2 gap-4"
                >
                  <div class="flex min-w-0 flex-col gap-2">
                    <h3 class="text-sm font-medium text-highlighted">
                      {{ t(`${prefix}.preview.before`) }}
                    </h3>
                    <GraphCanvas
                      :ref="setCanvas('before')"
                      v-model:selected="selected"
                      :nodes="beforeGraph.nodes"
                      :edges="beforeGraph.edges"
                      :copy="beforeCopy"
                      :node-width="240"
                      :node-height="132"
                      :show-toggle="false"
                      :min-fit-zoom="0.5"
                    >
                      <template #node="{ node, zoom }">
                        <PlanNodeCard
                          :data="node.data"
                          :zoom="zoom"
                          :type-label="typeLabels.get(node.data.unit.typeCode) ?? node.data.unit.typeCode"
                          :verbs="[]"
                          :previous-parent="null"
                        />
                      </template>
                    </GraphCanvas>
                  </div>
                  <div class="flex min-w-0 flex-col gap-2">
                    <h3 class="text-sm font-medium text-highlighted">
                      {{ t(`${prefix}.preview.after`) }}
                    </h3>
                    <GraphCanvas
                      :ref="setCanvas('after')"
                      v-model:selected="selected"
                      :nodes="afterGraph.nodes"
                      :edges="afterGraph.edges"
                      :copy="afterCopy"
                      :node-width="240"
                      :node-height="132"
                      :show-toggle="false"
                      :min-fit-zoom="0.5"
                      @open="openSheet($event, null)"
                    >
                      <template #node="{ node, zoom }">
                        <PlanNodeCard
                          :data="node.data"
                          :zoom="zoom"
                          :type-label="typeLabels.get(node.data.unit.typeCode) ?? node.data.unit.typeCode"
                          :verbs="verbsOf(node.id)"
                          :previous-parent="previousParent(node.id)"
                          @verb="openSheet(node.id, $event)"
                        />
                      </template>
                    </GraphCanvas>
                  </div>
                </div>
              </template>
            </section>

            <PlanStepsList
              :steps="stack.applied"
              :can-undo="operationStack.canUndo(stack)"
              :can-redo="operationStack.canRedo(stack)"
              :editable="view.can.edit"
              :saving="change.pending"
              :name-of="nameOf"
              @undo="undo"
              @redo="redo"
              @remove="removeStep"
              @show="show"
            />
          </div>

          <PlanConsequences
            :view="view"
            :unit-name="nameOf"
          />

          <p class="text-sm text-muted">
            {{ view.approver
              ? t(`${prefix}.preview.approver_named`, { name: view.approver.displayName })
              : t(`${prefix}.preview.approver_hr`) }}
          </p>

          <ReorganizationForm
            v-model:open="editing"
            :plan="view"
            @saved="onSaved"
          />
          <PlanStepSheet
            v-if="sheet"
            v-model:open="sheetOpen"
            :unit-id="sheet.unitId"
            :unit-name="nameOf(sheet.unitId)"
            :verb="sheet.verb"
            :parent-id="sheet.parentId"
            :verbs="verbsOf(sheet.unitId)"
            :after="view.structures.after"
            :saving="change.pending"
            :error="sheetError"
            @submit="onStep"
          />
        </div>
      </template>
    </HuvelaRegion>
  </div>
</template>
