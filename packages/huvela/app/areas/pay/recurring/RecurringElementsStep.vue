<script setup lang="ts">
/**
 * The contractual elements step of the Movement form (the hire's draft included): the whole set of
 * contractual Recurring Pay Elements after the Movement, each a Pay Element changed by Movements
 * with its terms. Leaving an element out ends it on the Movement's date; adding one starts it. The
 * server refuses an element changed by commands, a kind the element does not allow and an element
 * listed twice, each on its field; this step only shapes the input. Props and model as every
 * Movement step.
 */
import { computed, reactive, ref, watch } from 'vue';
import { usePayElements } from '../elements/queries';
import type { PayElementRow } from '../elements/types';
import RecurringTermsFields from './RecurringTermsFields.vue';
import { type RecurringFact, type TermsState, termsOf, termsState } from './types';

const props = defineProps<{ legalEntityId: string; effectiveDate: string; personId: string }>();
const model = defineModel<RecurringFact | undefined>();

const { t, locale } = useI18n();
const elements = usePayElements(() => props.legalEntityId || null);

/** Pay Elements a Movement may carry: recurring, changed by Movements, in use. */
const offered = computed(() => (elements.data ?? []).filter(row => row.changeChannel === 'movement' && row.recurrence !== 'one_off' && !row.archived));
const byId = computed(() => new Map((elements.data ?? []).map(row => [row.id, row])));
const nameOf = (row: PayElementRow | undefined, fallback: string) => (row ? row.names[locale.value] ?? (row.labelKey ? t(row.labelKey) : row.code) : fallback);

interface Row {
  readonly key: number;
  elementId: string;
  terms: TermsState;
}

let next = 0;
const rows = reactive<Row[]>((model.value?.elements ?? []).map(item => ({ key: next++, elementId: item.elementId, terms: termsState(item.terms, item.terms.kind) })));
const adding = ref<string | undefined>(undefined);

const addItems = computed(() => offered.value
  .filter(row => !rows.some(item => item.elementId === row.id))
  .map(row => ({ value: row.id, label: nameOf(row, row.code) })));

function add() {
  const element = adding.value ? byId.value.get(adding.value) : undefined;
  if (!element) return;
  rows.push({ key: next++, elementId: element.id, terms: termsState(null, element.calculationKinds[0] ?? 'fixed_amount') });
  adding.value = undefined;
}

function remove(key: number) {
  const index = rows.findIndex(row => row.key === key);
  if (index >= 0) rows.splice(index, 1);
}

watch(rows, () => {
  model.value = { elements: rows.map(row => ({ elementId: row.elementId, terms: termsOf(row.terms) })) };
}, { immediate: true, deep: true });
</script>

<template>
  <fieldset class="flex flex-col gap-4">
    <legend class="mb-2 text-sm font-medium text-highlighted">
      {{ t('huvela.pay.recurring.group') }}
    </legend>
    <p class="text-sm text-muted">
      {{ t('huvela.pay.recurring.step.intro') }}
    </p>
    <p
      v-if="rows.length === 0"
      class="text-sm text-muted"
    >
      {{ t('huvela.pay.recurring.step.none') }}
    </p>
    <div
      v-for="(row, index) in rows"
      :key="row.key"
      class="flex flex-col gap-4 rounded-md border border-default p-4"
    >
      <div class="flex items-start justify-between gap-2">
        <UFormField
          :name="`pay.recurring.elements.${index}.elementId`"
          :label="t('huvela.pay.recurring.fields.element')"
        >
          <span class="font-medium text-highlighted">{{ nameOf(byId.get(row.elementId), t('huvela.pay.recurring.step.unknown_element')) }}</span>
        </UFormField>
        <UButton
          :label="t('huvela.pay.recurring.step.remove')"
          :aria-label="t('huvela.pay.recurring.step.remove_named', { name: nameOf(byId.get(row.elementId), '') })"
          icon="i-lucide-x"
          color="neutral"
          variant="ghost"
          @click="remove(row.key)"
        />
      </div>
      <RecurringTermsFields
        v-model="row.terms"
        :allowed="byId.get(row.elementId)?.calculationKinds ?? [row.terms.kind]"
        :name="`pay.recurring.elements.${index}.terms`"
      />
    </div>
    <div
      v-if="addItems.length > 0"
      class="flex flex-col gap-2 @md:flex-row @md:items-end"
    >
      <UFormField
        class="grow"
        name="pay.recurring.add"
        :label="t('huvela.pay.recurring.step.add_label')"
      >
        <USelect
          v-model="adding"
          class="w-full"
          :items="addItems"
          :placeholder="t('huvela.pay.recurring.step.add_placeholder')"
        />
      </UFormField>
      <UButton
        :label="t('huvela.pay.recurring.step.add')"
        icon="i-lucide-plus"
        color="neutral"
        variant="outline"
        :disabled="!adding"
        @click="add"
      />
    </div>
  </fieldset>
</template>
