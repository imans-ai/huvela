<script setup lang="ts">
import { z } from 'zod';
import { HuvelaRegion, useHuvelaCommand, useHuvelaQuery } from '../../kernel/screens';

const { t } = useI18n();
const key = 'huvela.performance.settings.';
const reminders = ['standard', 'light', 'off'] as const;
const cadences = ['weekly', 'biweekly', 'monthly', 'none'] as const;
const numbers = { cutoffDays: [0, 365], acknowledgementDays: [1, 365], contestDays: [5, 30], raterLimit: [1, 1000] } as const;
const schema = z.object({ reminder: z.enum(reminders), cadence: z.enum(cadences),
  cutoffDays: z.number().int().min(0).max(365), acknowledgementDays: z.number().int().min(1).max(365),
  contestDays: z.number().int().min(5).max(30), raterLimit: z.number().int().min(1).max(1000), crossEntityRaters: z.boolean(),
  agendaTemplates: z.array(z.object({ title: z.string().trim().min(1).max(120), topics: z.array(z.string().trim().min(1).max(300)).min(1).max(20) })).max(30),
});
type Defaults = z.infer<typeof schema>;
interface View { defaults: Defaults; version: number; frameworks: { code: string }[]; actionKinds: { key: string; labelKey: string | null }[] }
const query = useHuvelaQuery<View>('/api/huvela/ui/performance/settings');
const save = useHuvelaCommand<Defaults, unknown>('PUT', '/api/huvela/ui/performance/settings');
const open = ref(false);
const form = ref<Defaults>();
const version = ref(0);
const reminderLabel = (value: string) => t(key + value);
const cadenceLabel = (value: string) => t(`huvela.performance.meetings.cadences.${value}`);
function edit(data: View) {
  form.value = { ...data.defaults, agendaTemplates: data.defaults.agendaTemplates.map(row => ({ ...row, topics: [...row.topics] })) };
  version.value = data.version;
  open.value = true;
}
async function submit() {
  if (!form.value || !await save.run(form.value, { expectedVersion: version.value })) return;
  open.value = false;
  await query.refresh();
}
</script>

<template>
  <HuvelaRegion :query="query">
    <template #default="{ data }">
      <div class="space-y-4">
        <UCard>
          <ImansSectionHeader
            :title="t(key + 'review')"
            :description="t(key + 'reviewDescription')"
          />
          <dl class="my-3 grid gap-3 @3xl:grid-cols-3">
            <div>
              <dt class="text-sm text-muted">
                {{ t(key + 'reminder') }}
              </dt>
              <dd>{{ reminderLabel(data.defaults.reminder) }}</dd>
            </div>
            <div
              v-for="(_, field) in numbers"
              :key="field"
            >
              <dt class="text-sm text-muted">
                {{ t(key + field) }}
              </dt>
              <dd>{{ data.defaults[field] }}</dd>
            </div>
            <div>
              <dt class="text-sm text-muted">
                {{ t(key + 'crossEntityRaters') }}
              </dt>
              <dd>{{ t(key + (data.defaults.crossEntityRaters ? 'withWarning' : 'disabled')) }}</dd>
            </div>
            <div>
              <dt class="text-sm text-muted">
                {{ t(key + 'cadence') }}
              </dt>
              <dd>{{ cadenceLabel(data.defaults.cadence) }}</dd>
            </div>
          </dl>
          <UButton
            icon="i-lucide-pencil"
            variant="outline"
            :label="t(key + 'edit')"
            @click="edit(data)"
          />
        </UCard>
        <div class="grid gap-4 @3xl:grid-cols-3">
          <UCard>
            <ImansSectionHeader :title="t(key + 'frameworks')" />
            <ul class="divide-y divide-default">
              <li
                v-for="row in data.frameworks"
                :key="row.code"
                class="py-2"
              >
                {{ t(`huvela.performance.feedback.frameworks.${row.code}`) }}
              </li>
            </ul>
          </UCard>
          <UCard>
            <ImansSectionHeader :title="t(key + 'agenda')" />
            <p
              v-if="!data.defaults.agendaTemplates.length"
              class="text-muted"
            >
              {{ t(key + 'noAgendas') }}
            </p>
            <ul
              v-else
              class="divide-y divide-default"
            >
              <li
                v-for="(row, i) in data.defaults.agendaTemplates"
                :key="i"
                class="py-2"
              >
                <p>{{ row.title }}</p>
                <p class="text-sm text-muted">
                  {{ t(key + 'topicCount', row.topics.length) }}
                </p>
              </li>
            </ul>
          </UCard>
          <UCard>
            <ImansSectionHeader :title="t(key + 'actionKinds')" />
            <ul class="divide-y divide-default">
              <li
                v-for="row in data.actionKinds"
                :key="row.key"
                class="py-2"
              >
                {{ t(row.labelKey ?? `huvela.performance.development.action_kinds.${row.key}`) }}
              </li>
            </ul>
          </UCard>
        </div>
      </div>
    </template>
  </HuvelaRegion>
  <ImansFormSlideover
    v-model:open="open"
    :title="t(key + 'edit')"
    form-id="performance-defaults"
    :submit-label="t(key + 'save')"
    :loading="save.pending"
  >
    <UForm
      v-if="form"
      id="performance-defaults"
      :state="form"
      :schema="schema"
      class="space-y-4"
      @submit="submit"
    >
      <ImansFormError
        v-if="save.message"
        :message="save.message"
      />
      <UFormField
        name="reminder"
        :label="t(key + 'reminder')"
      >
        <USelect
          v-model="form.reminder"
          :items="reminders.map(value => ({ value, label: reminderLabel(value) }))"
        />
      </UFormField>
      <UFormField
        v-for="([min, max], field) in numbers"
        :key="field"
        :name="field"
        :label="t(key + field)"
      >
        <UInputNumber
          v-model="form[field]"
          :min="min"
          :max="max"
        />
      </UFormField>
      <USwitch
        v-model="form.crossEntityRaters"
        :label="t(key + 'crossEntityRaters')"
      />
      <UFormField
        name="cadence"
        :label="t(key + 'cadence')"
      >
        <USelect
          v-model="form.cadence"
          :items="cadences.map(value => ({ value, label: cadenceLabel(value) }))"
        />
      </UFormField>
      <ImansSectionHeader :title="t(key + 'agenda')" />
      <div
        v-for="(row, i) in form.agendaTemplates"
        :key="i"
        class="space-y-2 rounded-lg border border-default p-3"
      >
        <UFormField
          :name="`agendaTemplates.${i}.title`"
          :label="t(key + 'agendaTitle')"
        >
          <UInput
            v-model="row.title"
            class="w-full"
          />
        </UFormField>
        <div
          v-for="(_, j) in row.topics"
          :key="j"
          class="flex items-end gap-2"
        >
          <UFormField
            :name="`agendaTemplates.${i}.topics.${j}`"
            :label="t(key + 'topic', { number: j + 1 })"
            class="flex-1"
          >
            <UInput
              v-model="row.topics[j]"
              class="w-full"
            />
          </UFormField>
          <UButton
            v-if="row.topics.length > 1"
            icon="i-lucide-x"
            variant="ghost"
            :aria-label="t(key + 'removeTopic', { number: j + 1 })"
            @click="row.topics.splice(j, 1)"
          />
        </div>
        <div class="flex flex-wrap gap-2">
          <UButton
            v-if="row.topics.length < 20"
            variant="outline"
            :label="t(key + 'addTopic')"
            @click="row.topics.push('')"
          />
          <UButton
            variant="ghost"
            :label="t(key + 'removeAgenda')"
            @click="form?.agendaTemplates.splice(i, 1)"
          />
        </div>
      </div>
      <UButton
        v-if="form.agendaTemplates.length < 30"
        icon="i-lucide-plus"
        variant="outline"
        :label="t(key + 'addAgenda')"
        @click="form?.agendaTemplates.push({ title: '', topics: [''] })"
      />
    </UForm>
  </ImansFormSlideover>
</template>
