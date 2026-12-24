<script setup lang="ts">
import { z } from 'zod';
import { useCriterionOptions } from '../../kernel/audience';
import { CATEGORIES, KINDS, type ManagedProgramme, useWellbeingCommand, useWellbeingList } from './queries';

const props = defineProps<{ programme: ManagedProgramme | null }>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { required: true });
const { t } = useI18n();
const providers = useWellbeingList<{ id: string; name: string }>('providers');
const providerItems = computed(() => (providers.data ?? []).map(({ id, name }) => ({ value: id, label: name })));
const criteria = useCriterionOptions();
const dimensions = ['legal_entity', 'establishment', 'unit', 'relationship_kind'] as const;
const relationships = ['employee', 'intern', 'officer', 'contractor', 'external_worker'];
const schema = z.object({ title: z.string().trim().min(1), description: z.string().trim().min(1), startsOn: z.iso.date(), endsOn: z.iso.date() });
const p = props.programme;
const form = reactive({
  title: p?.title ?? '', description: p?.description ?? '', providerId: p?.providerId ?? '',
  startsOn: p?.startsOn ?? '', endsOn: p?.endsOn ?? '', link: p?.link ?? '', capacity: p?.capacity ?? 10,
  category: p?.category ?? 'physical_activity', kind: p?.kind ?? 'information',
});
const target = reactive<Record<typeof dimensions[number], string[]>>({ legal_entity: [], establishment: [], unit: [], relationship_kind: [] });
const categoryItems = CATEGORIES.map(value => ({ value, label: t(`huvela.wellbeing.categories.${value}`) }));
const kindItems = computed(() => KINDS.filter(kind => kind === 'information' || (kind === 'enrolment') === (CATEGORIES.indexOf(form.category) < 4))
  .map(value => ({ value, label: t(`huvela.wellbeing.kinds.${value}`) })));
const save = useWellbeingCommand<Record<string, unknown>>('manage');
const key = globalThis.crypto.randomUUID();
const retarget = ref(!p);
const choices = (kind: typeof dimensions[number]) => kind === 'relationship_kind'
  ? relationships.map(value => ({ value, label: t(`huvela.wellbeing.relationships.${value}`) }))
  : [...(criteria.value.items[kind] ?? [])];
watch(() => form.category, () => {
  form.kind = 'information';
});

async function submit() {
  const group = dimensions.flatMap(kind => target[kind].length ? [{ kind, values: target[kind], ...(kind === 'unit' ? { descendants: false } : {}) }] : []);
  const result = await save.run({
    ...form, programmeId: p?.id, link: form.link || null, capacity: form.kind === 'enrolment' ? form.capacity : null,
    audience: retarget.value ? { groups: [group] } : undefined,
  }, p ? { expectedVersion: p.version } : { idempotencyKey: key });
  if (result) emit('saved');
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t(p ? 'huvela.wellbeing.edit' : 'huvela.wellbeing.create')"
    form-id="wellbeing-programme-form"
    :submit-label="t('huvela.wellbeing.save')"
    :loading="save.pending"
  >
    <UForm
      id="wellbeing-programme-form"
      :schema="schema"
      :state="form"
      class="space-y-4"
      @submit="submit"
    >
      <ImansFormError
        v-if="save.message"
        :message="save.message"
      />
      <UFormField
        name="title"
        :label="t('huvela.wellbeing.fields.title')"
        required
      >
        <UInput
          v-model="form.title"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="description"
        :label="t('huvela.wellbeing.fields.description')"
        required
      >
        <UTextarea
          v-model="form.description"
          class="w-full"
        />
      </UFormField>
      <UFormField :label="t('huvela.wellbeing.fields.category')">
        <USelect
          v-model="form.category"
          :items="categoryItems"
          :disabled="!!p"
          class="w-full"
        />
      </UFormField>
      <UFormField :label="t('huvela.wellbeing.fields.kind')">
        <USelect
          v-model="form.kind"
          :items="kindItems"
          :disabled="!!p"
          class="w-full"
        />
      </UFormField>
      <UFormField
        :label="t('huvela.wellbeing.fields.provider')"
        :description="providers.message"
        required
      >
        <USelectMenu
          v-model="form.providerId"
          :items="providerItems"
          value-key="value"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="startsOn"
        :label="t('huvela.wellbeing.fields.starts')"
        required
      >
        <UInput
          v-model="form.startsOn"
          type="date"
        />
      </UFormField>
      <UFormField
        name="endsOn"
        :label="t('huvela.wellbeing.fields.ends')"
        required
      >
        <UInput
          v-model="form.endsOn"
          type="date"
          :disabled="p?.kind === 'enrolment'"
        />
      </UFormField>
      <UFormField
        v-if="form.kind === 'enrolment'"
        :label="t('huvela.wellbeing.fields.capacity')"
      >
        <UInput
          v-model.number="form.capacity"
          type="number"
          min="1"
          :disabled="!!p"
        />
      </UFormField>
      <UFormField
        :label="t('huvela.wellbeing.fields.link')"
        :required="form.kind === 'confidential_service'"
      >
        <UInput
          v-model="form.link"
          type="url"
          class="w-full"
        />
      </UFormField>
      <USwitch
        v-if="p && p.interest === 'none'"
        v-model="retarget"
        :label="t('huvela.wellbeing.change_audience')"
      />
      <template v-if="retarget">
        <ImansSectionHeader
          :title="t('huvela.wellbeing.fields.audience')"
          :description="t('huvela.wellbeing.audience_help')"
        />
        <UFormField
          v-for="kind in dimensions"
          :key="kind"
          :label="t(`huvela.wellbeing.dimensions.${kind}`)"
        >
          <USelectMenu
            v-model="target[kind]"
            :items="choices(kind)"
            value-key="value"
            multiple
            class="w-full"
          />
        </UFormField>
      </template>
    </UForm>
  </ImansFormSlideover>
</template>
