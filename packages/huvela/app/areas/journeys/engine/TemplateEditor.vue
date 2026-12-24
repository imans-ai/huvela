<script setup lang="ts">
/**
 * The Journey Template editor: the template's name and selection rule (its own conditions over the
 * relationship's facts), its ordered Phases and, per Phase, its items with their offsets on a day
 * ruler around the kind's primary Reference Date, beside the preview that calls the real resolver.
 * Saving keeps the draft as written; publishing checks it (keys, owners, due rules, cycles, the
 * action catalogue, no Statutory Item held back by an Operational one) and freezes it as the next
 * version. Running Journeys never change.
 *
 * Moving an item between Phases or within one is done with its "Move to" menu and the up and down
 * buttons (the keyboard path); every move changes the draft only.
 */
import { computed, reactive, ref, watch } from 'vue';
import { z } from 'zod';
import ConditionsField from './ConditionsField.vue';
import TemplateItemForm from './TemplateItemForm.vue';
import TemplatePreview from './TemplatePreview.vue';
import { useJourneyCommands } from './queries';
import { emptyDefinition, keyFrom, moveItem, newItem, offsetOf, removeItem } from './shapes';
import { type JourneyKind, type Phase, type Predicate, REFERENCE_DATES, type TemplateDefinition, type TemplateDetail, type TemplateItem } from './types';

const props = defineProps<{ template: TemplateDetail | null; kind: JourneyKind }>();
const emit = defineEmits<{ saved: [template: TemplateDetail] }>();

const { t } = useI18n();
const confirm = useImansConfirm();
const commands = useJourneyCommands();

interface Draft {
  name: string;
  selection: Predicate[];
  definition: TemplateDefinition;
  autoOpen: boolean;
}

function draftOf(template: TemplateDetail | null): Draft {
  const source = template?.draft ?? template?.current ?? null;
  return {
    name: template?.name ?? '',
    selection: [...(source?.selection ?? [])],
    definition: source?.definition ?? emptyDefinition(t('huvela.journeys.engine.editor.first_phase')),
    autoOpen: source?.autoOpen ?? false,
  };
}

const draft = reactive<Draft>(draftOf(props.template));
const dirty = ref(false);
const message = ref<string | null>(null);
const problems = ref<readonly string[]>([]);
const editing = ref<TemplateItem | null>(null);
const itemOpen = ref(false);
const retireOpen = ref(false);

watch(() => props.template, (template) => {
  Object.assign(draft, draftOf(template));
  dirty.value = false;
});
watch(() => [draft.name, draft.selection, draft.autoOpen], () => {
  dirty.value = true;
}, { deep: true });

const kind = computed(() => props.template?.kind ?? props.kind);
const primary = computed(() => REFERENCE_DATES[kind.value][0] ?? 'start_date');
const referenceDates = computed(() => props.template?.referenceDates ?? REFERENCE_DATES[kind.value]);
const retired = computed(() => props.template?.state === 'retired');
const phaseTitle = (phase: Phase) => (phase.titleKey ? t(phase.titleKey) : phase.title);
const itemTitle = (item: TemplateItem) => (item.titleKey ? t(item.titleKey) : item.title);
const itemsOf = (phase: string) => draft.definition.items.filter(item => item.phase === phase);
const phaseItems = computed(() => draft.definition.phases.map(phase => ({ value: phase.key, label: phaseTitle(phase) })));

function change(definition: TemplateDefinition): void {
  draft.definition = definition;
  dirty.value = true;
}

function offsetLabel(item: TemplateItem): string {
  const offset = offsetOf(item, primary.value);
  if (offset !== null) return t('huvela.journeys.engine.editor.offset', { sign: offset < 0 ? '−' : '+', days: Math.abs(offset) });
  if (item.due?.kind === 'after_item') return t('huvela.journeys.engine.editor.after', { days: item.due.offset });
  if (item.due?.kind === 'reference') return t('huvela.journeys.engine.editor.from_reference', { reference: t(`huvela.journeys.engine.reference_dates.${item.due.reference}`) });
  return t('huvela.journeys.engine.editor.no_due');
}

/** Where an item sits on the ruler (T−10 to T+90), as a share of its width, or `null`. */
function rulerShare(item: TemplateItem): number | null {
  const offset = offsetOf(item, primary.value);
  if (offset === null) return null;
  return Math.min(100, Math.max(0, ((offset + 10) / 100) * 100));
}

function addPhase(): void {
  const title = t('huvela.journeys.engine.editor.new_phase');
  const key = keyFrom(`phase ${draft.definition.phases.length + 1}`, draft.definition.phases.map(phase => phase.key));
  change({ ...draft.definition, phases: [...draft.definition.phases, { key, title }] });
}

function renamePhase(key: string, title: string): void {
  change({ ...draft.definition, phases: draft.definition.phases.map(phase => (phase.key === key ? { key, title, titleKey: null } : phase)) });
}

function movePhase(index: number, step: number): void {
  const phases = [...draft.definition.phases];
  const target = index + step;
  if (target < 0 || target >= phases.length) return;
  [phases[index], phases[target]] = [phases[target]!, phases[index]!];
  change({ ...draft.definition, phases });
}

function removePhase(key: string): void {
  if (itemsOf(key).length > 0) return;
  change({ ...draft.definition, phases: draft.definition.phases.filter(phase => phase.key !== key) });
}

function openItem(item: TemplateItem | null, phase?: string): void {
  editing.value = item ?? newItem(draft.definition, phase ?? draft.definition.phases[0]?.key ?? '', '');
  itemOpen.value = true;
}

function keepItem(item: TemplateItem): void {
  const exists = draft.definition.items.some(entry => entry.key === item.key && item.key !== '');
  if (exists) {
    change({ ...draft.definition, items: draft.definition.items.map(entry => (entry.key === item.key ? item : entry)) });
    return;
  }
  const key = keyFrom(item.title, draft.definition.items.map(entry => entry.key));
  change({ ...draft.definition, items: [...draft.definition.items, { ...item, key }] });
}

function stepItem(item: TemplateItem, step: number): void {
  const siblings = itemsOf(item.phase);
  const index = siblings.findIndex(entry => entry.key === item.key);
  const target = index + step;
  if (target < 0 || target >= siblings.length) return;
  change(moveItem(draft.definition, item.key, item.phase, target));
}

function moveToPhase(item: TemplateItem, phase: string): void {
  if (phase !== item.phase) change(moveItem(draft.definition, item.key, phase, Number.MAX_SAFE_INTEGER));
}

async function dropItem(item: TemplateItem): Promise<void> {
  const ok = await confirm({ title: t('huvela.journeys.engine.editor.remove_title', { title: itemTitle(item) }), destructive: true, confirmLabel: t('huvela.journeys.engine.editor.remove') });
  if (ok) change(removeItem(draft.definition, item.key));
}

async function save(): Promise<TemplateDetail | undefined> {
  message.value = null;
  problems.value = [];
  const saved = await commands.saveDraft.run({
    templateId: props.template?.id ?? null,
    kind: kind.value,
    name: draft.name,
    selection: draft.selection,
    definition: draft.definition,
    autoOpen: draft.autoOpen,
  }, props.template ? { expectedVersion: props.template.version } : {});
  if (!saved) {
    message.value = commands.saveDraft.message ?? null;
    return undefined;
  }
  dirty.value = false;
  emit('saved', saved);
  return saved;
}

async function publish(): Promise<void> {
  const current = dirty.value || !props.template ? await save() : props.template;
  if (!current) return;
  const published = await commands.publish.run({ templateId: current.id }, { expectedVersion: current.version });
  if (!published) {
    message.value = commands.publish.message ?? null;
    problems.value = commands.publish.fields;
    return;
  }
  emit('saved', published);
}

/** Names the part of the draft a problem is about: an item or Phase by its title, or the selection. */
function problemText(path: string): string {
  const [, list, index] = /^definition\.(items|phases)\.(\d+)/.exec(path) ?? [];
  if (list === 'items') {
    const item = draft.definition.items[Number(index)];
    if (item) return t('huvela.journeys.engine.editor.problem_item', { title: itemTitle(item) });
  }
  if (list === 'phases') {
    const phase = draft.definition.phases[Number(index)];
    if (phase) return t('huvela.journeys.engine.editor.problem_phase', { title: phaseTitle(phase) });
  }
  return path.startsWith('selection') ? t('huvela.journeys.engine.editor.problem_selection') : t('huvela.journeys.engine.editor.problem_other');
}

const retireSchema = z.object({ reason: z.string().trim().min(1).max(500) });
const retireForm = useImansForm(retireSchema, { reason: '' });
watch(retireOpen, (opened) => {
  if (opened) retireForm.reset({ reason: '' });
});

async function retire(): Promise<void> {
  if (!props.template) return;
  const done = await commands.retire.run({ templateId: props.template.id, reason: retireForm.state.reason }, { expectedVersion: props.template.version });
  if (!done) {
    retireForm.formError.value = commands.retire.message ?? null;
    return;
  }
  retireForm.markSaved();
  retireOpen.value = false;
  emit('saved', done);
}
</script>

<template>
  <div class="grid grid-cols-1 gap-6 @5xl:grid-cols-3">
    <div class="flex flex-col gap-6 @5xl:col-span-2">
      <section class="flex flex-col gap-4">
        <UFormField
          :label="t('huvela.journeys.engine.editor.name')"
          required
        >
          <UInput
            v-model="draft.name"
            class="w-full"
            :disabled="retired"
          />
        </UFormField>
        <p
          v-if="template?.catchAll"
          class="text-sm text-muted"
        >
          {{ t('huvela.journeys.engine.editor.catch_all') }}
        </p>
        <ConditionsField
          v-else
          v-model="draft.selection"
          :label="t('huvela.journeys.engine.editor.selection')"
          :empty-label="t('huvela.journeys.engine.editor.selection_none')"
          :disabled="retired"
        />
        <UCheckbox
          v-if="kind === 'move'"
          v-model="draft.autoOpen"
          :label="t('huvela.journeys.engine.editor.auto_open')"
          :description="t('huvela.journeys.engine.editor.auto_open_help')"
          :disabled="retired"
        />
      </section>

      <section class="flex flex-col gap-4">
        <ImansSectionHeader
          :title="t('huvela.journeys.engine.editor.phases')"
          :description="t('huvela.journeys.engine.editor.phases_help', { reference: t(`huvela.journeys.engine.reference_dates.${primary}`) })"
        />
        <div
          v-for="(phase, index) in draft.definition.phases"
          :key="phase.key"
          class="flex flex-col gap-3 rounded-md border border-default p-3"
        >
          <div class="flex flex-col gap-2 @3xl:flex-row @3xl:items-center">
            <UInput
              :model-value="phaseTitle(phase)"
              class="w-full"
              :aria-label="t('huvela.journeys.engine.editor.phase_title')"
              :disabled="retired"
              @update:model-value="(value) => renamePhase(phase.key, String(value))"
            />
            <div
              v-if="!retired"
              class="flex gap-1"
            >
              <ImansIconButton
                icon="i-lucide-arrow-up"
                :label="t('huvela.journeys.engine.editor.phase_up')"
                @click="movePhase(index, -1)"
              />
              <ImansIconButton
                icon="i-lucide-arrow-down"
                :label="t('huvela.journeys.engine.editor.phase_down')"
                @click="movePhase(index, 1)"
              />
              <ImansIconButton
                v-if="itemsOf(phase.key).length === 0"
                icon="i-lucide-trash-2"
                :label="t('huvela.journeys.engine.editor.remove_phase')"
                @click="removePhase(phase.key)"
              />
            </div>
          </div>
          <div
            class="relative h-6 rounded-sm bg-elevated"
            :aria-label="t('huvela.journeys.engine.editor.ruler')"
            role="img"
          >
            <span
              class="absolute inset-y-0 border-l border-accented"
              style="left: 10%"
              aria-hidden="true"
            />
            <span
              v-for="item in itemsOf(phase.key).filter((entry) => rulerShare(entry) !== null)"
              :key="item.key"
              class="absolute top-1 size-4 -translate-x-1/2 rounded-full border border-primary bg-primary/20"
              :style="{ left: `${rulerShare(item)}%` }"
              :title="`${itemTitle(item)} · ${offsetLabel(item)}`"
              aria-hidden="true"
            />
          </div>
          <ul
            role="list"
            class="flex flex-col divide-y divide-default"
          >
            <li
              v-for="item in itemsOf(phase.key)"
              :key="item.key"
              class="flex min-h-16 flex-col gap-2 py-2 @3xl:flex-row @3xl:items-center @3xl:justify-between"
            >
              <div class="flex flex-col gap-1">
                <span class="font-medium text-highlighted">{{ itemTitle(item) }}</span>
                <div class="flex flex-wrap gap-1">
                  <UBadge
                    :label="offsetLabel(item)"
                    icon="i-lucide-calendar"
                    color="neutral"
                    variant="outline"
                  />
                  <UBadge
                    v-if="item.class === 'statutory'"
                    icon="i-lucide-scale"
                    :label="t('huvela.journeys.engine.classes.statutory')"
                    color="info"
                    variant="outline"
                  />
                  <UBadge
                    v-if="!item.required"
                    :label="t('huvela.journeys.engine.editor.optional')"
                    color="neutral"
                    variant="outline"
                  />
                  <UBadge
                    v-if="item.conditions.length > 0"
                    icon="i-lucide-filter"
                    :label="t('huvela.journeys.engine.editor.conditional', { count: item.conditions.length }, item.conditions.length)"
                    color="neutral"
                    variant="outline"
                  />
                  <UBadge
                    v-if="item.completion.kind === 'action'"
                    icon="i-lucide-plug"
                    :label="item.completion.action"
                    color="neutral"
                    variant="outline"
                  />
                </div>
              </div>
              <div
                v-if="!retired"
                class="flex flex-wrap items-center gap-1"
              >
                <USelect
                  :model-value="item.phase"
                  class="w-44"
                  :items="phaseItems"
                  :aria-label="t('huvela.journeys.engine.editor.move_to')"
                  @update:model-value="(value) => moveToPhase(item, String(value))"
                />
                <ImansIconButton
                  icon="i-lucide-arrow-up"
                  :label="t('huvela.journeys.engine.editor.item_up')"
                  @click="stepItem(item, -1)"
                />
                <ImansIconButton
                  icon="i-lucide-arrow-down"
                  :label="t('huvela.journeys.engine.editor.item_down')"
                  @click="stepItem(item, 1)"
                />
                <ImansIconButton
                  icon="i-lucide-pencil"
                  :label="t('huvela.journeys.engine.editor.edit_item')"
                  @click="openItem(item)"
                />
                <ImansIconButton
                  icon="i-lucide-trash-2"
                  :label="t('huvela.journeys.engine.editor.remove')"
                  @click="dropItem(item)"
                />
              </div>
            </li>
          </ul>
          <div v-if="!retired">
            <UButton
              :label="t('huvela.journeys.engine.editor.new_item')"
              icon="i-lucide-plus"
              color="neutral"
              variant="outline"
              @click="openItem(null, phase.key)"
            />
          </div>
        </div>
        <div v-if="!retired">
          <UButton
            :label="t('huvela.journeys.engine.editor.add_phase')"
            icon="i-lucide-columns-3"
            color="neutral"
            variant="outline"
            @click="addPhase"
          />
        </div>
      </section>

      <section
        v-if="!retired"
        class="flex flex-col gap-3"
      >
        <ImansFormError :message="message" />
        <ul
          v-if="problems.length > 0"
          role="list"
          class="flex flex-col gap-1 text-sm text-warning"
        >
          <li
            v-for="(problem, index) in problems"
            :key="index"
          >
            {{ problemText(problem) }}
          </li>
        </ul>
        <div class="flex flex-wrap gap-2">
          <UButton
            :label="t('huvela.journeys.engine.editor.save')"
            icon="i-lucide-save"
            color="neutral"
            variant="outline"
            :loading="commands.saveDraft.pending"
            @click="save"
          />
          <UButton
            :label="t('huvela.journeys.engine.editor.publish')"
            icon="i-lucide-badge-check"
            :loading="commands.publish.pending"
            @click="publish"
          />
          <UButton
            v-if="template && !template.catchAll"
            :label="t('huvela.journeys.engine.editor.retire')"
            icon="i-lucide-archive"
            color="error"
            variant="outline"
            @click="retireOpen = true"
          />
        </div>
        <p class="text-sm text-muted">
          {{ template?.publishedNumber ? t('huvela.journeys.engine.editor.in_force', { number: template.publishedNumber }) : t('huvela.journeys.engine.editor.never_published') }}
        </p>
      </section>
    </div>

    <TemplatePreview
      :template-id="template?.id ?? null"
    />

    <TemplateItemForm
      v-model:open="itemOpen"
      :item="editing"
      :phases="draft.definition.phases"
      :others="draft.definition.items.filter((entry) => entry.key !== editing?.key)"
      :reference-dates="referenceDates"
      :actions="template?.actions ?? []"
      @save="keepItem"
    />

    <ImansFormSlideover
      v-model:open="retireOpen"
      :title="t('huvela.journeys.engine.editor.retire')"
      :form-id="retireForm.id"
      :submit-label="t('huvela.journeys.engine.editor.retire')"
      :loading="commands.retire.pending"
      :dirty="retireForm.isDirty.value"
    >
      <template #intro>
        {{ t('huvela.journeys.engine.editor.retire_intro') }}
      </template>
      <UForm
        :id="retireForm.id"
        :ref="retireForm.id"
        :schema="retireForm.schema"
        :state="retireForm.state"
        class="flex flex-col gap-4"
        @submit="retire"
      >
        <UFormField
          name="reason"
          :label="t('huvela.journeys.engine.fields.reason')"
          required
        >
          <UTextarea
            v-model="retireForm.state.reason"
            class="w-full"
            :rows="3"
          />
        </UFormField>
        <ImansFormError :message="retireForm.formError.value" />
      </UForm>
    </ImansFormSlideover>
  </div>
</template>
