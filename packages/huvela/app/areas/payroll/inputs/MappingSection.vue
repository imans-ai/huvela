<script setup lang="ts">
/**
 * Payroll settings › Input Mapping: for one Legal Entity, which Pay Element each fact type a source
 * returns becomes (the default by code is shown until the Organization sets one). An unmapped fact
 * blocks a run.
 */
import { computed, ref } from 'vue';
import { HuvelaRegion, useHuvelaCommand } from '../../../kernel/screens';
import { StructurePicker } from '../../../kernel/structure';
import { usePayElements } from '../../pay';
import { PAYROLL_API, useInputMappings } from '../runs/queries';
import type { MappingRow } from '../runs/types';

const { t, locale } = useI18n();
const legalEntityId = ref('');
const mappings = useInputMappings(legalEntityId);
const elements = usePayElements(null);
const save = useHuvelaCommand<Record<string, unknown>, unknown>('POST', `${PAYROLL_API}/mappings`);
const elementItems = computed(() => (elements.data ?? []).filter(item => !item.archived).map(item => ({ value: item.id, label: item.names[locale.value] ?? (item.labelKey ? t(item.labelKey) : item.code) })));

async function choose(row: MappingRow, elementId: string) {
  if (await save.run({ legalEntityId: legalEntityId.value, factType: row.factType, qualifier: row.qualifier, elementId })) await mappings.refresh();
}
</script>

<template>
  <section class="flex flex-col gap-4">
    <ImansSectionHeader
      :title="t('huvela.payroll.mapping.title')"
      :description="t('huvela.payroll.mapping.description')"
    />
    <StructurePicker
      v-model="legalEntityId"
      kind="legal_entity"
      name="legalEntityId"
      :label="t('huvela.payroll.fields.legal_entity')"
    />
    <HuvelaRegion
      v-if="legalEntityId"
      :query="mappings"
      :empty="{ icon: 'i-lucide-git-merge', title: t('huvela.payroll.mapping.empty_title'), description: t('huvela.payroll.mapping.empty_description') }"
    >
      <template #default="{ data }">
        <ul class="flex flex-col gap-2">
          <li
            v-for="row in data"
            :key="`${row.factType}:${row.qualifier}`"
            class="flex flex-col gap-1 @3xl:flex-row @3xl:items-center @3xl:justify-between"
          >
            <div class="flex flex-col">
              <span class="text-sm font-medium">{{ row.factLabelKey ? t(row.factLabelKey) : row.factType }}</span>
              <span class="text-sm text-muted">{{ t(`huvela.payroll.mapping.origins.${row.origin}`) }}</span>
            </div>
            <USelect
              :model-value="row.elementId ?? undefined"
              class="w-64"
              :items="elementItems"
              :placeholder="t('huvela.payroll.mapping.choose')"
              @update:model-value="(value: string) => choose(row, value)"
            />
          </li>
        </ul>
        <ImansFormError :message="save.message ?? ''" />
      </template>
    </HuvelaRegion>
  </section>
</template>
