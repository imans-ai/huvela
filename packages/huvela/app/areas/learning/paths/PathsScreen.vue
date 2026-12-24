<script setup lang="ts">
import { HuvelaRegion, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';
import { useAccess } from '../../../kernel/access';
import { StageTrack, type Stage, useStageTrackCopy } from '../../../kernel/visual';

type Target = { kind: 'item' | 'certification'; id: string };
type Step = { key: string; target: Target; required: boolean };
type Definition = { title: string; order: 'ordered' | 'free'; steps: Step[]; relevantTo?: { kind: 'job' | 'job_level' | 'competency'; id: string }[] };
type Path = { id: string; code: string; version: number; draft: Definition | null; published: { definition: Definition; number: number } | null };
const { t } = useI18n();
const k = 'huvela.learningPaths';
const access = useAccess();
const canManage = computed(() => access.mayOpen('huvela.learning.manage'));
const query = useHuvelaQuery<Path[]>('/api/huvela/ui/learning/paths', { isEmpty: rows => rows.length === 0 });
const catalogue = useHuvelaQuery<{ id: string; title: string | null; state: string }[]>('/api/huvela/ui/learning/catalogue');
const certifications = useHuvelaQuery<{ id: string; title: string }[]>('/api/huvela/ui/learning/path-certifications');
const save = useHuvelaCommand<{ id?: string; code: string; definition: Definition }, Path>('POST', '/api/huvela/ui/learning/paths');
const publish = useHuvelaCommand<{ pathId: string }, unknown>('POST', '/api/huvela/ui/learning/publish-path');
const editor = ref(false);
const editing = ref<Path | null>(null);
const idempotencyKey = ref('');
const draft = reactive<Definition & { code: string }>({ code: '', title: '', order: 'ordered', steps: [] });
const orderOptions = computed(() => (['ordered', 'free'] as const).map(value => ({ value, label: t(`${k}.${value}`) })));
const targets = computed(() => [
  ...(catalogue.data ?? []).flatMap(row => row.title && row.state === 'published' ? [{ value: `item:${row.id}`, label: row.title }] : []),
  ...(certifications.data ?? []).map(row => ({ value: `certification:${row.id}`, label: row.title })),
]);
const label = (step: Step) => targets.value.find(row => row.value === `${step.target.kind}:${step.target.id}`)?.label ?? t(`${k}.unavailable`);
const stages = (definition: Definition): Stage[] => definition.steps.map(step => ({ id: step.key, label: label(step), state: 'waiting', stateLabel: t(`${k}.${step.required ? 'required' : 'optional'}`) }));
const copy = useStageTrackCopy(() => t(`${k}.steps`));

function edit(path: Path | null) {
  const existing = path?.draft ?? path?.published?.definition;
  idempotencyKey.value = crypto.randomUUID();
  editing.value = path;
  Object.assign(draft, { code: path?.code ?? '', title: existing?.title ?? '', order: existing?.order ?? 'ordered',
    steps: existing?.steps.map(step => ({ ...step, target: { ...step.target } })) ?? [], relevantTo: existing?.relevantTo ?? [] });
  editor.value = true;
}

const chosen = ref<string>();
function addStep() {
  const [kind, id] = chosen.value?.split(':') ?? [];
  if ((kind !== 'item' && kind !== 'certification') || !id) return;
  if (draft.steps.some(step => step.target.id === id && step.target.kind === kind)) return;
  draft.steps.push({ key: `step_${id.replaceAll('-', '')}`, target: { kind, id }, required: true });
  chosen.value = undefined;
}

function move(index: number, delta: number) {
  const step = draft.steps[index];
  if (!step || !draft.steps[index + delta]) return;
  draft.steps.splice(index, 1);
  draft.steps.splice(index + delta, 0, step);
}

async function saveDraft() {
  const { code, ...definition } = draft;
  const row = await save.run({ id: editing.value?.id, code, definition }, { expectedVersion: editing.value?.version, idempotencyKey: idempotencyKey.value });
  if (!row) return;
  editor.value = false;
  await query.refresh();
}

async function publishDraft(path: Path) {
  if (!await publish.run({ pathId: path.id }, { expectedVersion: path.version })) return;
  await query.refresh();
}
</script>

<template>
  <div class="space-y-4">
    <UButton
      v-if="canManage"
      icon="i-lucide-plus"
      :label="t(`${k}.newPath`)"
      @click="edit(null)"
    />
    <ImansFormError
      v-if="publish.message"
      :message="publish.message"
    />
    <HuvelaRegion
      :query="query"
      :empty="{ icon: 'i-lucide-route', title: t(`${k}.empty`) }"
    >
      <template #default="{ data }">
        <ul class="divide-y divide-default">
          <li
            v-for="path in data"
            :key="path.id"
            class="space-y-3 py-4"
          >
            <ImansSectionHeader :title="path.published?.definition.title ?? path.draft?.title ?? path.code" />
            <UBadge variant="subtle">
              {{ path.published ? t(`${k}.version`, { number: path.published.number }) : t(`${k}.draft`) }}
            </UBadge>
            <StageTrack
              v-if="path.published?.definition.order === 'ordered'"
              :stages="stages(path.published.definition)"
              :copy="copy"
            />
            <ol
              v-if="path.published"
              class="space-y-2"
            >
              <li
                v-for="step in path.published.definition.steps"
                :key="step.key"
              >
                {{ label(step) }} · {{ t(`${k}.${step.required ? 'required' : 'optional'}`) }}
              </li>
            </ol>
            <div
              v-if="canManage"
              class="flex flex-wrap gap-2"
            >
              <UButton
                variant="outline"
                :label="t(`${k}.edit`)"
                @click="edit(path)"
              />
              <UButton
                v-if="path.draft"
                :label="t(`${k}.publish`)"
                :loading="publish.pending"
                @click="publishDraft(path)"
              />
            </div>
          </li>
        </ul>
      </template>
    </HuvelaRegion>
    <ImansFormSlideover
      v-model:open="editor"
      :title="t(`${k}.edit`)"
      form-id="learning-path-form"
      :submit-label="t(`${k}.save`)"
      :loading="save.pending"
    >
      <form
        id="learning-path-form"
        class="space-y-4"
        @submit.prevent="saveDraft"
      >
        <UFormField :label="t(`${k}.code`)">
          <UInput
            v-model="draft.code"
            :disabled="!!editing"
            required
          />
        </UFormField>
        <UFormField :label="t(`${k}.name`)">
          <UInput
            v-model="draft.title"
            required
          />
        </UFormField>
        <UFormField :label="t(`${k}.order`)">
          <USelect
            v-model="draft.order"
            :items="orderOptions"
          />
        </UFormField>
        <UFormField :label="t(`${k}.steps`)">
          <div class="flex flex-wrap gap-2">
            <USelectMenu
              v-model="chosen"
              :items="targets"
              value-key="value"
              :placeholder="t(`${k}.select`)"
            />
            <UButton
              variant="outline"
              :label="t(`${k}.add`)"
              :disabled="!chosen"
              @click="addStep"
            />
          </div>
        </UFormField>
        <ol class="space-y-2">
          <li
            v-for="(step, index) in draft.steps"
            :key="step.key"
            class="space-y-2"
          >
            <p>{{ label(step) }}</p>
            <UCheckbox
              v-model="step.required"
              :label="t(`${k}.required`)"
            />
            <div class="flex flex-wrap gap-2">
              <UButton
                variant="outline"
                :label="t(`${k}.up`)"
                :disabled="index === 0"
                @click="move(index, -1)"
              />
              <UButton
                variant="outline"
                :label="t(`${k}.down`)"
                :disabled="index === draft.steps.length - 1"
                @click="move(index, 1)"
              />
              <UButton
                variant="outline"
                :label="t(`${k}.remove`)"
                @click="draft.steps.splice(index, 1)"
              />
            </div>
          </li>
        </ol>
        <ImansFormError
          v-if="save.message"
          :message="save.message"
        />
      </form>
    </ImansFormSlideover>
  </div>
</template>
