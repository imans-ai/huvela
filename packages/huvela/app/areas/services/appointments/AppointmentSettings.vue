<script setup lang="ts">
import { computed, reactive, ref, useId } from 'vue';
import { HuvelaRegion, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';
import { type Mode, api, copy } from './model';

defineProps<{ desks: readonly { key: string; name: string }[] }>();
const { t } = useI18n();
const initial = () => ({ key: '', desk: '', label: '', minutes: 30, buffer: 0, modes: ['phone'] as Mode[], place: '', videoLink: '',
  leadDays: 1, horizonDays: 30, cutoffMinutes: 120, openLimit: 1, assignment: 'pooled' as 'pooled' | 'named',
  reason: 'none' as 'none' | 'optional' | 'required', bookableBy: ['self', 'agent'] as ('self' | 'agent' | 'manager')[], restricted: false, retired: false });
type Draft = ReturnType<typeof initial>;
type Item = Omit<Draft, 'place' | 'videoLink'> & { version: number; place: string | null; videoLink: string | null };
const rows = useHuvelaQuery<Item[]>(`${api}/types`, { isEmpty: items => !items.length });
const save = useHuvelaCommand<Record<string, unknown>, unknown>('PUT', `${api}/types`);
const state = reactive(initial());
const formId = useId();
const open = ref(false);
const editing = ref(0);
const message = ref('');
const audience = ref('');
const numberFields = [{ key: 'minutes', min: 5, max: 480 }, { key: 'buffer', min: 0, max: 120 }, { key: 'leadDays', min: 0, max: 30 },
  { key: 'horizonDays', min: 1, max: 90 }, { key: 'cutoffMinutes', min: 0, max: 2880 }, { key: 'openLimit', min: 1, max: 10 }] as const;
const modes = computed(() => (['phone', 'in_person', 'video'] as const).map(value => ({ value, label: t(`${copy}.modes.${value}`) })));

function edit(item?: Item) {
  const draft = initial();
  if (item) Object.assign(draft, { ...item, place: item.place ?? '', videoLink: item.videoLink ?? '' });
  Object.assign(state, draft);
  editing.value = item?.version ?? 0;
  message.value = '';
  audience.value = '';
  open.value = true;
}

async function submit() {
  let definition: unknown;
  try {
    definition = audience.value.trim() ? JSON.parse(audience.value) : undefined;
  }
  catch {
    message.value = t(`${copy}.errors.invalid_settings`);
    return;
  }
  const saved = await save.run({ ...state, place: state.place || undefined, videoLink: state.videoLink || undefined, audience: definition }, { expectedVersion: editing.value });
  if (!saved) {
    message.value = save.message ?? '';
    return;
  }
  open.value = false;
  await rows.refresh();
}
</script>

<template>
  <div class="flex flex-col gap-4">
    <div>
      <UButton
        icon="i-lucide-plus"
        :label="t(`${copy}.add_type`)"
        @click="edit()"
      />
    </div>
    <HuvelaRegion
      :query="rows"
      :empty="{ title: t(`${copy}.no_types`), icon: 'i-lucide-calendar' }"
    >
      <template #default="{ data }">
        <ul class="divide-y divide-default">
          <li
            v-for="item in data"
            :key="item.key"
            class="flex items-center justify-between gap-2 py-3"
          >
            <span>{{ item.label }} · {{ desks.find((desk) => desk.key === item.desk)?.name }}</span>
            <UButton
              variant="ghost"
              :label="t(`${copy}.edit`)"
              @click="edit(item)"
            />
          </li>
        </ul>
      </template>
    </HuvelaRegion>
    <ImansFormSlideover
      v-model:open="open"
      :form-id="formId"
      :title="t(`${copy}.types`)"
      :submit-label="t(`${copy}.confirm`)"
      :loading="save.pending"
    >
      <form
        :id="formId"
        class="flex flex-col gap-4"
        @submit.prevent="submit"
      >
        <ImansFormError
          v-if="message"
          :message="message"
        />
        <UFormField :label="t(`${copy}.key`)">
          <UInput
            v-model="state.key"
            required
            :disabled="editing > 0"
          />
        </UFormField>
        <UFormField :label="t(`${copy}.label`)">
          <UInput
            v-model="state.label"
            required
          />
        </UFormField>
        <UFormField :label="t(`${copy}.desk`)">
          <USelect
            v-model="state.desk"
            :items="desks.map((desk) => ({ value: desk.key, label: desk.name }))"
          />
        </UFormField>
        <UFormField
          v-for="field in numberFields"
          :key="field.key"
          :label="t(`${copy}.settings.${field.key}`)"
        >
          <UInput
            v-model.number="state[field.key]"
            type="number"
            :min="field.min"
            :max="field.max"
            required
          />
        </UFormField>
        <UFormField :label="t(`${copy}.mode`)">
          <USelect
            v-model="state.modes"
            multiple
            :items="modes"
          />
        </UFormField>
        <UFormField :label="t(`${copy}.place`)">
          <UInput v-model="state.place" />
        </UFormField>
        <UFormField
          v-if="state.modes.includes('video')"
          :label="t(`${copy}.video_link`)"
        >
          <UInput
            v-model="state.videoLink"
            type="url"
            required
          />
        </UFormField>
        <UFormField :label="t(`${copy}.assignment`)">
          <USelect
            v-model="state.assignment"
            :items="(['pooled', 'named'] as const).map((value) => ({ value, label: t(`${copy}.choices.${value}`) }))"
          />
        </UFormField>
        <UFormField :label="t(`${copy}.reason`)">
          <USelect
            v-model="state.reason"
            :items="(['none', 'optional', 'required'] as const).map((value) => ({ value, label: t(`${copy}.choices.${value}`) }))"
          />
        </UFormField>
        <UFormField :label="t(`${copy}.openers`)">
          <USelect
            v-model="state.bookableBy"
            multiple
            :items="(['self', 'agent', 'manager'] as const).map((value) => ({ value, label: t(`${copy}.choices.${value}`) }))"
          />
        </UFormField>
        <UFormField
          :label="t(`${copy}.audience`)"
          :description="t(`${copy}.audience_hint`)"
        >
          <UTextarea v-model="audience" />
        </UFormField>
        <UCheckbox
          v-model="state.restricted"
          :label="t(`${copy}.restricted`)"
        />
        <UCheckbox
          v-model="state.retired"
          :label="t(`${copy}.retired`)"
        />
      </form>
    </ImansFormSlideover>
  </div>
</template>
