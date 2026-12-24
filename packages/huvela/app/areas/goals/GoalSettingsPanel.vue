<script setup lang="ts">
import { z } from 'zod';
import { HuvelaRegion, useHuvelaCommand, useHuvelaQuery } from '../../kernel/screens';

const { t } = useI18n();
const key = 'huvela.goals.settings.';
const choices = {
  approval: ['none', 'on_activation', 'on_activation_and_change'], updateCadence: ['weekly', 'biweekly', 'monthly', 'none'],
  secondAssessment: ['required', 'optional'], personGoalVisibility: ['restricted', 'organization'], lateGoals: ['allow', 'steward_only'],
} as const;
const toggles = ['goalWeights', 'notifyManagerOfStale', 'managerDeclaresStatus'] as const;
const schema = z.object({ minimumGroupSize: z.number().int().min(5).max(2147483647), cycleDefaults: z.object({
  approval: z.enum(choices.approval), updateCadence: z.enum(choices.updateCadence), secondAssessment: z.enum(choices.secondAssessment),
  personGoalVisibility: z.enum(choices.personGoalVisibility), lateGoals: z.enum(choices.lateGoals), graceDays: z.number().int().min(0).max(30),
  goalWeights: z.boolean(), notifyManagerOfStale: z.boolean(), managerDeclaresStatus: z.boolean(),
}) });
type Settings = z.infer<typeof schema>;
interface TemplateLine { title: string; kind: string }
interface Definition { title: string; description?: string | null; ambition?: 'committed' | 'aspirational' | null; keyResults?: TemplateLine[] }
interface Template { id: string; version: number; definition: Definition }
const settings = useHuvelaQuery<Settings & { version: number }>('/api/huvela/ui/goals/settings');
const templates = useHuvelaQuery<Template[]>('/api/huvela/ui/goals/templates', { isEmpty: rows => !rows.length });
const saveSettings = useHuvelaCommand<Settings, unknown>('PUT', '/api/huvela/ui/goals/settings');
const saveTemplate = useHuvelaCommand<Definition & { id?: string }, unknown>('POST', '/api/huvela/ui/goals/templates');
const form = ref<Settings>();
const settingsOpen = ref(false);
const version = ref(0);
function changeChoice<K extends keyof typeof choices>(field: K, value: Settings['cycleDefaults'][K]) {
  if (form.value) form.value.cycleDefaults[field] = value;
}
function editSettings(data: Settings & { version: number }) {
  const { version: openedOn, ...current } = data;
  version.value = openedOn;
  form.value = { ...current, cycleDefaults: { ...current.cycleDefaults } };
  settingsOpen.value = true;
}
async function saveDefaults() {
  if (!form.value || !await saveSettings.run(form.value, { expectedVersion: version.value })) return;
  settingsOpen.value = false;
  await settings.refresh();
}
const templateOpen = ref(false);
const selected = ref<Template>();
const templateForm = reactive({ title: '', description: '', ambition: 'committed' as NonNullable<Definition['ambition']>, keyResults: [] as TemplateLine[] });
const templateSchema = z.object({ title: z.string().trim().min(1).max(200), description: z.string().max(4000), ambition: z.enum(['committed', 'aspirational']), keyResults: z.array(z.object({ title: z.string().trim().min(1).max(200), kind: z.string() })).max(10) });
let createKey: string;
function editTemplate(row?: Template) {
  selected.value = row;
  createKey = globalThis.crypto.randomUUID();
  const definition = row?.definition;
  Object.assign(templateForm, { title: definition?.title ?? '', description: definition?.description ?? '', ambition: definition?.ambition ?? 'committed',
    keyResults: definition?.keyResults?.map(line => ({ ...line })) ?? [] });
  templateOpen.value = true;
}
async function saveDefinition() {
  const row = selected.value;
  if (!await saveTemplate.run({ ...templateForm, id: row?.id }, row ? { expectedVersion: row.version } : { idempotencyKey: createKey })) return;
  templateOpen.value = false;
  await templates.refresh();
}
</script>

<template>
  <div class="space-y-4">
    <UCard>
      <HuvelaRegion :query="settings">
        <template #default="{ data }">
          <ImansSectionHeader
            :title="t(key + 'defaults')"
            :description="t(key + 'defaultsDescription')"
          />
          <dl class="my-3 grid gap-3 @3xl:grid-cols-3">
            <div
              v-for="(_, field) in choices"
              :key="field"
            >
              <dt class="text-sm text-muted">
                {{ t(key + field) }}
              </dt>
              <dd>{{ t(key + 'values.' + data.cycleDefaults[field]) }}</dd>
            </div>
            <div
              v-for="field in toggles"
              :key="field"
            >
              <dt class="text-sm text-muted">
                {{ t(key + field) }}
              </dt>
              <dd>{{ t(key + 'values.' + (data.cycleDefaults[field] ? 'on' : 'off')) }}</dd>
            </div>
            <div>
              <dt class="text-sm text-muted">
                {{ t(key + 'graceDays') }}
              </dt>
              <dd>{{ data.cycleDefaults.graceDays }}</dd>
            </div>
            <div>
              <dt class="text-sm text-muted">
                {{ t(key + 'minimumGroupSize') }}
              </dt>
              <dd>{{ data.minimumGroupSize }}</dd>
            </div>
          </dl>
          <UButton
            variant="outline"
            icon="i-lucide-pencil"
            :label="t(key + 'editDefaults')"
            @click="editSettings(data)"
          />
        </template>
      </HuvelaRegion>
    </UCard>
    <UCard>
      <ImansSectionHeader
        :title="t(key + 'templates')"
        :description="t(key + 'templatesDescription')"
      />
      <UButton
        icon="i-lucide-plus"
        :label="t(key + 'newTemplate')"
        @click="editTemplate()"
      />
      <HuvelaRegion
        :query="templates"
        :empty="{ icon: 'i-lucide-files', title: t(key + 'noTemplates') }"
      >
        <template #default="{ data }">
          <ul class="divide-y divide-default">
            <li
              v-for="row in data"
              :key="row.id"
              class="flex flex-wrap items-center justify-between gap-3 py-3"
            >
              <div>
                <h3>{{ row.definition.title }}</h3>
                <p class="text-sm text-muted">
                  {{ t(key + 'templateVersion', { version: row.version }) }}
                </p>
              </div>
              <UButton
                size="sm"
                variant="outline"
                :label="t(key + 'editTemplate')"
                :aria-label="`${t(key + 'editTemplate')}: ${row.definition.title}`"
                @click="editTemplate(row)"
              />
            </li>
          </ul>
        </template>
      </HuvelaRegion>
    </UCard>
    <ImansFormSlideover
      v-model:open="settingsOpen"
      :title="t(key + 'editDefaults')"
      form-id="goal-settings"
      :submit-label="t(key + 'save')"
      :loading="saveSettings.pending"
    >
      <UForm
        v-if="form"
        id="goal-settings"
        :state="form"
        :schema="schema"
        class="space-y-4"
        @submit="saveDefaults"
      >
        <ImansFormError
          v-if="saveSettings.message"
          :message="saveSettings.message"
        />
        <UFormField
          v-for="(values, field) in choices"
          :key="field"
          :name="`cycleDefaults.${field}`"
          :label="t(key + field)"
        >
          <USelect
            :model-value="form.cycleDefaults[field]"
            :items="values.map(value => ({ value, label: t(key + 'values.' + value) }))"
            class="w-full"
            @update:model-value="changeChoice(field, $event)"
          />
        </UFormField>
        <USwitch
          v-for="field in toggles"
          :key="field"
          v-model="form.cycleDefaults[field]"
          :label="t(key + field)"
        />
        <UFormField
          name="cycleDefaults.graceDays"
          :label="t(key + 'graceDays')"
        >
          <UInputNumber
            v-model="form.cycleDefaults.graceDays"
            :min="0"
            :max="30"
          />
        </UFormField>
        <UFormField
          name="minimumGroupSize"
          :label="t(key + 'minimumGroupSize')"
          :description="t(key + 'minimumDescription')"
        >
          <UInputNumber
            v-model="form.minimumGroupSize"
            :min="5"
          />
        </UFormField>
      </UForm>
    </ImansFormSlideover>
    <ImansFormSlideover
      v-model:open="templateOpen"
      :title="t(key + (selected ? 'editTemplate' : 'newTemplate'))"
      form-id="goal-template"
      :submit-label="t(key + 'save')"
      :loading="saveTemplate.pending"
    >
      <UForm
        id="goal-template"
        :state="templateForm"
        :schema="templateSchema"
        class="space-y-4"
        @submit="saveDefinition"
      >
        <ImansFormError
          v-if="saveTemplate.message"
          :message="saveTemplate.message"
        />
        <UFormField
          name="title"
          :label="t(key + 'title')"
          required
        >
          <UInput
            v-model="templateForm.title"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="description"
          :label="t(key + 'description')"
        >
          <UTextarea
            v-model="templateForm.description"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="ambition"
          :label="t(key + 'ambition')"
        >
          <USelect
            v-model="templateForm.ambition"
            :items="(['committed', 'aspirational'] as const).map(value => ({ value, label: t(key + 'values.' + value) }))"
          />
        </UFormField>
        <div
          v-for="(line, i) in templateForm.keyResults"
          :key="i"
          class="flex items-end gap-2"
        >
          <UFormField
            :name="`keyResults.${i}.title`"
            :label="t(key + 'keyResult', { number: i + 1 })"
            class="flex-1"
          >
            <UInput
              v-model="line.title"
              class="w-full"
            />
          </UFormField>
          <UButton
            variant="ghost"
            icon="i-lucide-x"
            :aria-label="t(key + 'removeResult', { number: i + 1 })"
            @click="templateForm.keyResults.splice(i, 1)"
          />
        </div>
        <UButton
          v-if="templateForm.keyResults.length < 10"
          variant="outline"
          icon="i-lucide-plus"
          :label="t(key + 'addResult')"
          @click="templateForm.keyResults.push({ title: '', kind: 'binary' })"
        />
      </UForm>
    </ImansFormSlideover>
  </div>
</template>
