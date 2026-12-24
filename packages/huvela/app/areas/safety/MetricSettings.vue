<script setup lang="ts">
import { z } from 'zod';
import { HuvelaRegion, useHuvelaCommand, useHuvelaQuery } from '../../kernel/screens';

const { t } = useI18n();
const key = 'huvela.safety.settings';
const consequences = ['none', 'first_aid', 'medical_treatment', 'restricted_work', 'lost_time', 'permanent', 'fatal'] as const;
const schema = z.object({ multiplier: z.number().positive(), consequences: z.array(z.enum(consequences)).min(1), commuting: z.boolean(), thirdParties: z.boolean(), deaths: z.boolean(), reason: z.string().trim().min(1).max(1000) });
type Form = z.infer<typeof schema>;
type Definition = Omit<Form, 'reason'>;
const path = '/api/huvela/ui/safety/metric-settings';
const query = useHuvelaQuery<{ definition: Definition | null; version: number | null }>(path);
const save = useHuvelaCommand<Form, { version: number }>('PATCH', path);
const flags = ['commuting', 'thirdParties', 'deaths'] as const;
const options = computed(() => consequences.map(value => ({ value, label: t(`${key}.consequence_${value}`) })));
const open = ref(false);
const version = ref(0);
const form = reactive<Partial<Form>>({});
function edit(data: { definition: Definition | null; version: number | null }) {
  version.value = data.version ?? 0;
  Object.assign(form, { multiplier: undefined, consequences: [], commuting: false, thirdParties: false, deaths: false, ...data.definition, reason: '' });
  open.value = true;
}
async function submit() {
  const parsed = schema.safeParse(form);
  if (!parsed.success || !await save.run(parsed.data, { expectedVersion: version.value })) return;
  open.value = false;
  await query.refresh();
}
</script>

<template>
  <HuvelaRegion
    :query="query"
    :empty="{ icon: 'i-lucide-chart-no-axes-combined', title: t(`${key}.metric_pack`) }"
  >
    <template #default="{ data }">
      <template v-if="data.definition">
        <p>{{ t(`${key}.multiplier`) }}: {{ data.definition.multiplier }}</p>
        <p>{{ data.definition.consequences.map(value => t(`${key}.consequence_${value}`)).join(', ') }}</p>
        <p
          v-for="flag in flags.filter(flag => data.definition?.[flag])"
          :key="flag"
        >
          {{ t(`${key}.${flag}`) }}
        </p>
      </template>
      <p v-else>
        {{ t(`${key}.metric_pack`) }}
      </p>
      <UButton
        size="sm"
        variant="outline"
        :label="t(`${key}.edit_metric`)"
        @click="edit(data)"
      />
    </template>
  </HuvelaRegion>
  <ImansFormSlideover
    v-model:open="open"
    :title="t(`${key}.edit_metric`)"
    form-id="safety-metric-setting"
    :loading="save.pending"
  >
    <UForm
      id="safety-metric-setting"
      :schema="schema"
      :state="form"
      class="flex flex-col gap-4"
      @submit="submit"
    >
      <UFormField
        name="multiplier"
        :label="t(`${key}.multiplier`)"
        required
      >
        <UInput
          v-model.number="form.multiplier"
          type="number"
          step="any"
        />
      </UFormField>
      <UFormField
        name="consequences"
        :label="t(`${key}.consequences`)"
        required
      >
        <USelect
          v-model="form.consequences"
          :items="options"
          multiple
          class="w-full"
        />
      </UFormField>
      <UCheckbox
        v-for="flag in flags"
        :key="flag"
        v-model="form[flag]"
        :label="t(`${key}.${flag}`)"
      />
      <UFormField
        name="reason"
        :label="t(`${key}.reason`)"
        required
      >
        <UTextarea
          v-model="form.reason"
          class="w-full"
        />
      </UFormField>
      <ImansFormError :message="save.message" />
    </UForm>
  </ImansFormSlideover>
</template>
