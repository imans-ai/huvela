<script setup lang="ts">
import { z } from 'zod';
import { useExternalParties } from '../people';
import { HuvelaRegion, useHuvelaCommand, useHuvelaQuery } from '../../kernel/screens';
import { StructurePicker, useStructureChoices } from '../../kernel/structure';

const { t } = useI18n();
const key = 'huvela.occupational_health.custody';
const session = useImansSession();
const structure = useStructureChoices();
const entity = ref('');
watch(() => structure.data?.legalEntities[0]?.id, (first) => {
  if (first && !entity.value) entity.value = first;
}, { immediate: true });
const clinics = session.can('huvela.people.manage') ? useExternalParties({ text: '', role: 'occupational_clinic', includeArchived: false }) : undefined;
const clinicChoices = computed(() => clinics?.data?.parties.map(party => ({ value: party.id, label: party.name })) ?? []);
const path = '/api/huvela/ui/occupational-health/custody';
type Row = { id: string; clinicId: string | null; custodian: string; contact: string; from: string; to: string | null; successor: string | null; handoverId: string | null; version: number };
const records = useHuvelaQuery<{ items: Row[] }>(path, { query: () => ({ legalEntityId: entity.value }) });
const command = useHuvelaCommand<Record<string, unknown>, { id: string }>('POST', path);
const text = z.string().trim().min(1).max(200);
const schema = z.object({ kind: z.enum(['clinic', 'physician']), clinicId: z.string(), physician: z.string(), contact: text,
  from: z.iso.date(), to: z.union([z.literal(''), z.iso.date()]), successor: z.string().trim().max(200), handoverId: z.union([z.literal(''), z.uuid()]) })
  .refine(form => form.kind === 'clinic' ? z.uuid().safeParse(form.clinicId).success : text.safeParse(form.physician).success, { path: ['kind'] });
const form = reactive<z.infer<typeof schema>>({ kind: 'physician', clinicId: '', physician: '', contact: '', from: '', to: '', successor: '', handoverId: '' });
const selected = ref<Row>();
const editEntity = ref('');
const idempotencyKey = ref('');
const open = ref(false);
function edit(row?: Row) {
  selected.value = row;
  editEntity.value = entity.value;
  idempotencyKey.value = crypto.randomUUID();
  Object.assign(form, { kind: row?.clinicId ? 'clinic' : 'physician', clinicId: row?.clinicId ?? '', physician: row?.clinicId ? '' : row?.custodian ?? '', contact: row?.contact ?? '',
    from: row?.from ?? '', to: row?.to ?? '', successor: row?.successor ?? '', handoverId: row?.handoverId ?? '' });
  open.value = true;
}
async function submit() {
  const row = selected.value;
  const custodian = form.kind === 'clinic' ? { kind: 'clinic', clinicId: form.clinicId } : { kind: 'physician', name: form.physician };
  if (!await command.run({ id: row?.id, legalEntityId: editEntity.value, custodian, contact: form.contact, from: form.from, to: form.to || null,
    successor: form.successor || null, handoverId: form.handoverId || null }, row ? { expectedVersion: row.version } : { idempotencyKey: idempotencyKey.value })) return;
  open.value = false;
  await records.refresh();
}
</script>

<template>
  <ImansSectionHeader
    :title="t(`${key}.title`)"
    :description="t(`${key}.help`)"
  />
  <HuvelaRegion
    :query="structure"
    :empty="{ icon: 'i-lucide-building-2', title: t(`${key}.empty`) }"
  >
    <template #default>
      <StructurePicker
        v-model="entity"
        kind="legal_entity"
        name="legalEntityId"
        :label="t('huvela.obligations.definitions.legal_entity')"
      />
      <HuvelaRegion
        v-if="entity"
        :query="records"
        :empty="{ icon: 'i-lucide-archive', title: t(`${key}.empty`) }"
      >
        <template #default="{ data: custody }">
          <p
            v-if="!custody.items.length"
            class="text-muted"
          >
            {{ t(`${key}.empty`) }}
          </p>
          <ul
            v-else
            class="divide-y divide-default"
          >
            <li
              v-for="row in custody.items"
              :key="row.id"
              class="flex flex-wrap justify-between gap-3 py-2"
            >
              <div>
                <p>{{ row.custodian }} · {{ row.contact }}</p><p class="text-muted">
                  {{ row.from }}<template v-if="row.to">
                    – {{ row.to }}
                  </template>
                </p>
              </div>
              <UButton
                v-if="!row.clinicId || clinics"
                size="sm"
                variant="outline"
                :label="t(`${key}.edit`)"
                @click="edit(row)"
              />
            </li>
          </ul>
          <UButton
            variant="outline"
            size="sm"
            :label="t(`${key}.add`)"
            @click="edit()"
          />
        </template>
      </HuvelaRegion>
    </template>
  </HuvelaRegion>
  <ImansFormSlideover
    v-model:open="open"
    :title="t(`${key}.${selected ? 'edit' : 'add'}`)"
    form-id="medical-record-custody"
    :loading="command.pending"
  >
    <UForm
      id="medical-record-custody"
      :schema="schema"
      :state="form"
      class="flex flex-col gap-4"
      @submit="submit"
    >
      <UFormField
        name="kind"
        :label="t(`${key}.custodian`)"
        required
      >
        <USelect
          v-model="form.kind"
          :items="[{ value: 'physician', label: t(`${key}.physician`) }, ...(clinics ? [{ value: 'clinic', label: t(`${key}.clinic`) }] : [])]"
        />
      </UFormField>
      <UFormField
        v-if="form.kind === 'clinic'"
        name="clinicId"
        :label="t(`${key}.clinic`)"
        required
      >
        <USelect
          v-model="form.clinicId"
          :items="clinicChoices"
        />
      </UFormField>
      <UFormField
        v-else
        name="physician"
        :label="t(`${key}.physician`)"
        required
      >
        <UInput v-model="form.physician" />
      </UFormField>
      <UFormField
        name="contact"
        :label="t(`${key}.contact`)"
        required
      >
        <UInput v-model="form.contact" />
      </UFormField>
      <UFormField
        name="from"
        :label="t(`${key}.from`)"
        required
      >
        <UInput
          v-model="form.from"
          type="date"
        />
      </UFormField>
      <UFormField
        name="to"
        :label="t(`${key}.to`)"
      >
        <UInput
          v-model="form.to"
          type="date"
        />
      </UFormField>
      <UFormField
        name="successor"
        :label="t(`${key}.successor`)"
      >
        <UInput v-model="form.successor" />
      </UFormField>
      <UFormField
        name="handoverId"
        :label="t(`${key}.handover`)"
      >
        <UInput v-model="form.handoverId" />
      </UFormField>
      <ImansFormError :message="command.message" />
    </UForm>
  </ImansFormSlideover>
</template>
