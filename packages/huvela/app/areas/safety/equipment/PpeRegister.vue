<script setup lang="ts">
import { computed, ref } from 'vue';
import { HuvelaRegion, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';
import { StructurePicker } from '../../../kernel/structure';

type Item = { id: string; type: string; details: { manufacturer: string; model: string; sizes: string[]; certificate: { number: string } | null } };
type Pick = { relationshipId: string; label: string | null; type: string; state: string; dueOn: string; size: string | null };
const props = defineProps<{ view: 'catalog' | 'issue' | 'pick' }>();
const { t } = useI18n();
const entity = ref('');
const site = ref('');
const date = ref('');
const relationshipId = ref('');
const itemId = ref('');
const quantity = ref(1);
const size = ref('');
const guidance = ref('');
const exceptionReason = ref('');
const saved = ref(false);
const catalog = useHuvelaQuery<{ items: Item[] }, Item[]>('/api/huvela/ui/safety/ppe-items', { query: () => ({ legalEntityId: entity.value }), select: data => data.items, isEmpty: rows => rows.length === 0 });
const picks = useHuvelaQuery<Pick[]>('/api/huvela/ui/safety/ppe-pick-list', { query: () => ({ establishmentId: site.value, asOf: date.value }), isEmpty: rows => rows.length === 0 });
const items = computed(() => (catalog.data ?? []).map(item => ({ label: `${item.details.manufacturer} · ${item.details.model}`, value: item.id })));
const write = useHuvelaCommand<Record<string, unknown>, { id: string }>('POST', '/api/huvela/ui/safety/ppe-issue');
async function submit() {
  saved.value = Boolean(await write.run({ relationshipId: relationshipId.value, itemId: itemId.value, quantity: Number(quantity.value), size: size.value || undefined, issuedOn: date.value, reason: 'first', guidance: guidance.value, exceptionReason: exceptionReason.value || undefined }));
}
</script>

<template>
  <section class="flex flex-col gap-4">
    <div
      v-if="props.view === 'catalog'"
      class="flex flex-wrap gap-2"
    >
      <UButton
        to="/huvela/safety/equipment/issue"
        :label="t('huvela.safety.ppe.issue')"
      />
      <UButton
        to="/huvela/safety/equipment/pick-list"
        variant="outline"
        :label="t('huvela.safety.ppe.pick')"
      />
    </div>
    <StructurePicker
      v-if="props.view !== 'pick'"
      v-model="entity"
      kind="legal_entity"
      name="legalEntityId"
      :label="t('huvela.safety.ppe.entity')"
    />
    <StructurePicker
      v-else
      v-model="site"
      kind="establishment"
      name="establishmentId"
      :label="t('huvela.safety.ppe.site')"
    />
    <UFormField
      v-if="props.view !== 'catalog'"
      :label="t('huvela.safety.ppe.date')"
    >
      <UInput
        v-model="date"
        type="date"
      />
    </UFormField>
    <HuvelaRegion
      v-if="props.view === 'catalog' && entity"
      :query="catalog"
      :empty="{ icon: 'i-lucide-hard-hat', title: t('huvela.safety.ppe.empty') }"
    >
      <template #default="{ data }">
        <ul class="space-y-2">
          <li
            v-for="item in data"
            :key="item.id"
            class="rounded-lg border border-default p-4"
          >
            <p class="font-medium">
              {{ item.details.manufacturer }} · {{ item.details.model }}
            </p>
            <p>{{ item.type }} · {{ item.details.certificate?.number || t('huvela.safety.ppe.unknown') }}</p>
          </li>
        </ul>
      </template>
    </HuvelaRegion>
    <HuvelaRegion
      v-if="props.view === 'pick' && site && date"
      :query="picks"
      :empty="{ icon: 'i-lucide-list-checks', title: t('huvela.safety.ppe.empty') }"
    >
      <template #default="{ data }">
        <ul class="space-y-2">
          <li
            v-for="row in data"
            :key="`${row.relationshipId}:${row.type}`"
            class="rounded-lg border border-default p-4"
          >
            <p class="font-medium">
              {{ row.type }} · {{ t(`huvela.safety.ppe.${row.state}`) }}
            </p>
            <p>{{ row.size || '—' }} · {{ row.dueOn }}</p>
            <p class="text-muted">
              {{ row.label ?? '—' }}
            </p>
          </li>
        </ul>
      </template>
    </HuvelaRegion>
    <HuvelaRegion
      v-if="props.view === 'issue' && entity"
      :query="catalog"
      :empty="{ icon: 'i-lucide-hard-hat', title: t('huvela.safety.ppe.empty') }"
    >
      <form
        class="flex flex-col gap-4"
        @submit.prevent="submit"
      >
        <UFormField :label="t('huvela.safety.ppe.relationship')">
          <UInput
            v-model="relationshipId"
            required
          />
        </UFormField>
        <UFormField :label="t('huvela.safety.ppe.equipment')">
          <USelect
            v-model="itemId"
            :items="items"
          />
        </UFormField>
        <UFormField :label="t('huvela.safety.ppe.quantity')">
          <UInput
            v-model="quantity"
            type="number"
            :min="1"
            required
          />
        </UFormField>
        <UFormField :label="t('huvela.safety.ppe.size')">
          <UInput v-model="size" />
        </UFormField>
        <UFormField :label="t('huvela.safety.ppe.guidance')">
          <UTextarea
            v-model="guidance"
            required
          />
        </UFormField>
        <UFormField :label="t('huvela.safety.ppe.exception')">
          <UTextarea v-model="exceptionReason" />
        </UFormField>
        <UAlert
          v-if="write.message"
          color="error"
          :title="write.message"
        />
        <UAlert
          v-if="saved"
          color="success"
          :title="t('huvela.safety.ppe.recorded')"
        />
        <UButton
          type="submit"
          class="self-start"
          :disabled="!date || !itemId"
          :label="t('huvela.safety.ppe.issue')"
        />
      </form>
    </HuvelaRegion>
  </section>
</template>
