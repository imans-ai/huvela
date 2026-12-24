<script setup lang="ts">
/**
 * A Collective Absence draft, in a slideover: the Legal Entity, the scope (the whole entity, one
 * Establishment, or one unit with the units below it), the name, the type and up to three periods.
 * Saving keeps a draft and opens nothing: the detail page previews each member and sends it for
 * approval. On a phone the slideover takes the full width and the periods stack.
 */
import { computed, watch } from 'vue';
import { z } from 'zod';
import { UnitPicker } from '../../../org';
import { StructurePicker } from '../../../../kernel/structure';
import { newIdempotencyKey, showFailure } from '../../absences/failure';
import { typeName, useAbsenceTypes } from '../../types';
import { useSaveCollective } from './queries';
import type { CollectiveDetail, CollectiveResult, CollectiveScope } from './types';

interface PeriodState {
  startsOn: string;
  endsOn: string;
}

interface CollectiveState {
  legalEntityId: string;
  scopeKind: CollectiveScope;
  establishmentId: string;
  unitId: string | null;
  name: string;
  typeCode: string;
  periods: PeriodState[];
  note: string;
}

const props = defineProps<{ collective?: CollectiveDetail | null }>();
const emit = defineEmits<{ saved: [result: CollectiveResult] }>();
const open = defineModel<boolean>('open', { default: false });

const { t, locale } = useI18n();
const KEY = 'huvela.time_off_collective.form';

/** The categories a shutdown may be recorded under (the server refuses the others). */
const CATEGORIES: readonly string[] = ['vacation', 'compensatory', 'unpaid', 'other'];
const MAX_PERIODS = 3;

const schema = z.object({
  legalEntityId: z.string().min(1),
  scopeKind: z.enum(['legal_entity', 'establishments', 'units']),
  establishmentId: z.string(),
  unitId: z.string().nullable(),
  name: z.string().trim().min(1).max(120),
  typeCode: z.string().trim().min(1).max(80),
  periods: z.array(z.object({ startsOn: z.string().min(1), endsOn: z.string().min(1) })).min(1).max(MAX_PERIODS),
  note: z.string().max(2000),
});

const initial = (): CollectiveState => {
  const value = props.collective;
  return {
    legalEntityId: value?.legalEntityId ?? '',
    scopeKind: value?.scopeKind ?? 'establishments',
    establishmentId: value?.scopeKind === 'establishments' ? value.scope[0]?.id ?? '' : '',
    unitId: value?.scopeKind === 'units' ? value.scope[0]?.id ?? null : null,
    name: value?.name ?? '',
    typeCode: value?.typeCode ?? '',
    periods: value ? value.periods.map(period => ({ startsOn: period.startsOn, endsOn: period.endsOn })) : [{ startsOn: '', endsOn: '' }],
    note: value?.note ?? '',
  };
};

const form = useImansForm(schema, initial());
const command = useSaveCollective();
let key = newIdempotencyKey();

watch(open, (opened) => {
  if (!opened) return;
  form.reset(initial());
  key = newIdempotencyKey();
});

const firstDay = computed(() => form.state.periods[0]?.startsOn || null);
const types = useAbsenceTypes(() => form.state.legalEntityId, firstDay);
const typeItems = computed(() => (types.data?.types ?? [])
  .filter(type => type.active && !type.attributes.protected && type.attributes.unit !== 'hours' && CATEGORIES.includes(type.attributes.category))
  .map(type => ({ value: type.code, label: typeName(type, locale.value, t) })));
const scopeItems = computed(() => (['legal_entity', 'establishments', 'units'] as const).map(value => ({ value, label: t(`huvela.time_off_collective.scopes.${value}`) })));

function addPeriod() {
  if (form.state.periods.length < MAX_PERIODS) form.state.periods.push({ startsOn: '', endsOn: '' });
}

function removePeriod(index: number) {
  if (form.state.periods.length > 1) form.state.periods.splice(index, 1);
}

async function onSubmit() {
  const state = form.state;
  const scopeId = state.scopeKind === 'establishments' ? state.establishmentId : state.scopeKind === 'units' ? state.unitId : null;
  const original = props.collective?.scopeKind === state.scopeKind ? props.collective.scope : [];
  const scopeIds = scopeId && scopeId === original[0]?.id ? original.map(item => item.id) : scopeId ? [scopeId] : [];
  const saved = await command.run({
    id: props.collective?.id ?? null,
    legalEntityId: state.legalEntityId,
    scopeKind: state.scopeKind,
    scopeIds,
    name: state.name.trim(),
    typeCode: state.typeCode,
    periods: state.periods.map(period => ({ startsOn: period.startsOn, endsOn: period.endsOn })),
    note: state.note.trim() || null,
  }, props.collective ? { expectedVersion: props.collective.version } : { idempotencyKey: key });
  if (!saved) {
    showFailure(form, command, Object.keys(state));
    return;
  }
  form.markSaved();
  open.value = false;
  emit('saved', saved);
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="collective ? t(`${KEY}.edit_title`) : t(`${KEY}.new_title`)"
    :form-id="form.id"
    :submit-label="t(`${KEY}.save`)"
    :loading="command.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t(`${KEY}.intro`) }}
    </template>
    <UForm
      :id="form.id"
      :ref="form.id"
      :schema="form.schema"
      :state="form.state"
      class="flex flex-col gap-4"
      @submit="onSubmit"
    >
      <UFormField
        name="name"
        :label="t(`${KEY}.name`)"
        :description="t(`${KEY}.name_help`)"
        required
      >
        <UInput
          v-model="form.state.name"
          class="w-full"
        />
      </UFormField>
      <StructurePicker
        v-model="form.state.legalEntityId"
        kind="legal_entity"
        name="legalEntityId"
        :label="t(`${KEY}.legal_entity`)"
        required
      />
      <UFormField
        name="scopeKind"
        :label="t(`${KEY}.scope`)"
        required
      >
        <URadioGroup
          v-model="form.state.scopeKind"
          :items="scopeItems"
        />
      </UFormField>
      <StructurePicker
        v-if="form.state.scopeKind === 'establishments'"
        v-model="form.state.establishmentId"
        kind="establishment"
        name="establishmentId"
        :legal-entity-id="form.state.legalEntityId || null"
        :label="t(`${KEY}.establishment`)"
        required
      />
      <UFormField
        v-else-if="form.state.scopeKind === 'units'"
        name="unitId"
        :label="t(`${KEY}.unit`)"
        :description="t(`${KEY}.unit_help`)"
        required
      >
        <UnitPicker
          v-model="form.state.unitId"
          name="unitId"
          :on="firstDay ?? ''"
          :legal-entity-id="form.state.legalEntityId || null"
        />
      </UFormField>
      <UFormField
        name="typeCode"
        :label="t(`${KEY}.type`)"
        :description="t(`${KEY}.type_help`)"
        required
      >
        <USelectMenu
          v-model="form.state.typeCode"
          class="w-full"
          value-key="value"
          :items="typeItems"
          :placeholder="t(`${KEY}.type_placeholder`)"
        />
      </UFormField>
      <fieldset class="flex flex-col gap-3">
        <legend class="mb-1 text-sm font-medium text-highlighted">
          {{ t(`${KEY}.periods`) }}
        </legend>
        <p class="text-sm text-muted">
          {{ t(`${KEY}.periods_help`) }}
        </p>
        <div
          v-for="(item, index) in form.state.periods"
          :key="index"
          class="grid gap-3 @3xl:grid-cols-[1fr_1fr_auto] @3xl:items-end"
        >
          <UFormField
            :name="`periods.${index}.startsOn`"
            :label="t(`${KEY}.starts_on`, { number: index + 1 })"
            required
          >
            <UInput
              v-model="item.startsOn"
              type="date"
              class="w-full"
            />
          </UFormField>
          <UFormField
            :name="`periods.${index}.endsOn`"
            :label="t(`${KEY}.ends_on`, { number: index + 1 })"
            required
          >
            <UInput
              v-model="item.endsOn"
              type="date"
              class="w-full"
            />
          </UFormField>
          <UButton
            v-if="form.state.periods.length > 1"
            :label="t(`${KEY}.remove_period`)"
            :aria-label="t(`${KEY}.remove_period_named`, { number: index + 1 })"
            icon="i-lucide-trash-2"
            color="neutral"
            variant="ghost"
            @click="removePeriod(index)"
          />
        </div>
        <div v-if="form.state.periods.length < MAX_PERIODS">
          <UButton
            :label="t(`${KEY}.add_period`)"
            icon="i-lucide-plus"
            color="neutral"
            variant="outline"
            @click="addPeriod"
          />
        </div>
      </fieldset>
      <UFormField
        name="note"
        :label="t(`${KEY}.note`)"
      >
        <UTextarea
          v-model="form.state.note"
          class="w-full"
          :rows="3"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
