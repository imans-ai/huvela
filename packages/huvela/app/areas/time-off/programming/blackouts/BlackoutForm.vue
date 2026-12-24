<script setup lang="ts">
/**
 * A Blackout Period, in a slideover: the Legal Entity, the scope (the whole entity, one
 * Establishment, or one unit with the units below it), the name, the dates, whether it blocks or
 * only warns, the categories it is about (none: every type) and the people it never applies to. The
 * intro says the rule: a block refuses worker requests of types that are not protected; it never
 * stops HR recording, employer programming or a protected type.
 */
import { computed, ref, watch } from 'vue';
import { z } from 'zod';
import { UnitPicker } from '../../../org';
import { PersonPicker } from '../../../people';
import { StructurePicker } from '../../../../kernel/structure';
import { newIdempotencyKey, showFailure } from '../../absences/failure';
import { type AbsenceCategory, typeName, useAbsenceTypes } from '../../types';
import { useSaveBlackout } from './queries';
import type { BlackoutEffect, BlackoutScope, BlackoutView } from './types';

interface Exception {
  relationshipId: string;
  personName: string | null;
}

interface BlackoutState {
  legalEntityId: string;
  scopeKind: BlackoutScope;
  establishmentId: string;
  unitId: string | null;
  name: string;
  startsOn: string;
  endsOn: string;
  effect: BlackoutEffect;
  categories: AbsenceCategory[];
  typeCodes: string[];
}

const props = defineProps<{ blackout?: BlackoutView | null }>();
const emit = defineEmits<{ saved: [result: BlackoutView] }>();
const open = defineModel<boolean>('open', { default: false });

const { t, locale } = useI18n();
const KEY = 'huvela.time_off_collective.blackouts.form';

const CATEGORIES = [
  'vacation', 'sickness', 'work_accident', 'parental', 'bereavement', 'family_care', 'civic_duty',
  'study', 'unpaid', 'unjustified', 'disciplinary_suspension', 'contract_suspension', 'compensatory', 'other',
] as const satisfies readonly AbsenceCategory[];

const schema = z.object({
  legalEntityId: z.string().min(1),
  scopeKind: z.enum(['legal_entity', 'establishment', 'unit']),
  establishmentId: z.string(),
  unitId: z.string().nullable(),
  name: z.string().trim().min(1).max(120),
  startsOn: z.string().min(1),
  endsOn: z.string().min(1),
  effect: z.enum(['warn', 'block']),
  categories: z.array(z.enum(CATEGORIES)),
  typeCodes: z.array(z.string()),
});

const initial = (): BlackoutState => {
  const value = props.blackout;
  return {
    legalEntityId: value?.legalEntityId ?? '',
    scopeKind: value?.scopeKind ?? 'unit',
    establishmentId: value?.scopeKind === 'establishment' ? value.scopeId : '',
    unitId: value?.scopeKind === 'unit' ? value.scopeId : null,
    name: value?.name ?? '',
    startsOn: value?.startsOn ?? '',
    endsOn: value?.endsOn ?? '',
    effect: value?.effect ?? 'warn',
    categories: [...(value?.categories ?? [])],
    typeCodes: [...(value?.typeCodes ?? [])],
  };
};

const form = useImansForm(schema, initial());
const command = useSaveBlackout();
const exceptions = ref<Exception[]>([]);
const pickedPerson = ref<string | null>(null);
let key = newIdempotencyKey();

watch(open, (opened) => {
  if (!opened) return;
  form.reset(initial());
  exceptions.value = (props.blackout?.exceptions ?? []).map(item => ({ ...item }));
  pickedPerson.value = null;
  key = newIdempotencyKey();
});

const scopeItems = computed(() => (['legal_entity', 'establishment', 'unit'] as const).map(value => ({ value, label: t(`huvela.time_off_collective.blackouts.scopes.${value}`) })));
const effectItems = computed(() => (['warn', 'block'] as const).map(value => ({ value, label: t(`huvela.time_off_collective.blackouts.effects.${value}`), description: t(`huvela.time_off_collective.blackouts.effects.${value}_help`) })));
const categoryItems = computed(() => CATEGORIES.map(value => ({ value, label: t(`huvela.time_off.categories.${value}`) })));
const types = useAbsenceTypes(() => form.state.legalEntityId, () => form.state.startsOn || null);
const typeItems = computed(() => (types.data?.types ?? [])
  .filter(type => type.active && !type.attributes.protected)
  .map(type => ({ value: type.code, label: typeName(type, locale.value, key => t(key)) })));

function addException(item: { readonly relationshipId: string | null; readonly name: string } | null) {
  if (!item?.relationshipId || exceptions.value.some(entry => entry.relationshipId === item.relationshipId)) return;
  exceptions.value.push({ relationshipId: item.relationshipId, personName: item.name });
  pickedPerson.value = null;
}

function removeException(relationshipId: string) {
  exceptions.value = exceptions.value.filter(entry => entry.relationshipId !== relationshipId);
}

async function onSubmit() {
  const state = form.state;
  const scopeId = state.scopeKind === 'establishment' ? state.establishmentId || null : state.scopeKind === 'unit' ? state.unitId : null;
  const saved = await command.run({
    id: props.blackout?.id ?? null,
    legalEntityId: state.legalEntityId,
    scopeKind: state.scopeKind,
    scopeId,
    name: state.name.trim(),
    startsOn: state.startsOn,
    endsOn: state.endsOn,
    effect: state.effect,
    categories: [...state.categories],
    typeCodes: [...state.typeCodes],
    exceptions: exceptions.value.map(entry => entry.relationshipId),
  }, props.blackout ? { expectedVersion: props.blackout.version } : { idempotencyKey: key });
  if (!saved) {
    showFailure(form, command, [...Object.keys(state), 'scopeId', 'exceptions']);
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
    :title="blackout ? t(`${KEY}.edit_title`) : t(`${KEY}.new_title`)"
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
        v-if="form.state.scopeKind === 'establishment'"
        v-model="form.state.establishmentId"
        kind="establishment"
        name="establishmentId"
        :legal-entity-id="form.state.legalEntityId || null"
        :label="t(`${KEY}.establishment`)"
        required
      />
      <UFormField
        v-else-if="form.state.scopeKind === 'unit'"
        name="unitId"
        :label="t(`${KEY}.unit`)"
        :description="t(`${KEY}.unit_help`)"
        required
      >
        <UnitPicker
          v-model="form.state.unitId"
          name="unitId"
          :on="form.state.startsOn"
          :legal-entity-id="form.state.legalEntityId || null"
        />
      </UFormField>
      <div class="grid gap-3 @3xl:grid-cols-2">
        <UFormField
          name="startsOn"
          :label="t(`${KEY}.starts_on`)"
          required
        >
          <UInput
            v-model="form.state.startsOn"
            type="date"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="endsOn"
          :label="t(`${KEY}.ends_on`)"
          required
        >
          <UInput
            v-model="form.state.endsOn"
            type="date"
            class="w-full"
          />
        </UFormField>
      </div>
      <UFormField
        name="effect"
        :label="t(`${KEY}.effect`)"
        required
      >
        <URadioGroup
          v-model="form.state.effect"
          :items="effectItems"
        />
      </UFormField>
      <UFormField
        name="categories"
        :label="t(`${KEY}.categories`)"
        :description="t(`${KEY}.categories_help`)"
      >
        <USelectMenu
          v-model="form.state.categories"
          class="w-full"
          value-key="value"
          multiple
          :items="categoryItems"
          :placeholder="t(`${KEY}.categories_placeholder`)"
        />
      </UFormField>
      <UFormField
        name="typeCodes"
        :label="t('huvela.time_off_collective.form.type')"
      >
        <USelectMenu
          v-model="form.state.typeCodes"
          class="w-full"
          value-key="value"
          multiple
          :items="typeItems"
          :placeholder="t('huvela.time_off_collective.form.type_placeholder')"
        />
      </UFormField>
      <UFormField
        name="exceptions"
        :label="t(`${KEY}.exceptions`)"
        :description="t(`${KEY}.exceptions_help`)"
      >
        <div class="flex flex-col gap-2">
          <ul
            v-if="exceptions.length > 0"
            class="flex flex-col gap-2"
          >
            <li
              v-for="entry in exceptions"
              :key="entry.relationshipId"
              class="flex items-center justify-between gap-2"
            >
              <span>{{ entry.personName ?? t(`${KEY}.exception_hidden`) }}</span>
              <UButton
                :label="t(`${KEY}.remove_exception`)"
                :aria-label="t(`${KEY}.remove_exception_named`, { name: entry.personName ?? t(`${KEY}.exception_hidden`) })"
                color="neutral"
                variant="ghost"
                @click="removeException(entry.relationshipId)"
              />
            </li>
          </ul>
          <PersonPicker
            v-model="pickedPerson"
            :label="t(`${KEY}.add_exception`)"
            :placeholder="t(`${KEY}.add_exception`)"
            @select="addException"
          />
        </div>
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
