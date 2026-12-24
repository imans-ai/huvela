<script setup lang="ts">
/**
 * Creates or changes an obligation the Organization defines, in a slideover on the pattern of the
 * structure module's `LegalEntityForm`: what it is and to whom it is owed, what opens it (each month
 * or year, or a people event or a payroll run), the deadline rule counted from its anchor on the
 * Legal Entity's calendar, the lead time, the evidence that completes it and the dates it is active.
 * A new one applies at the Legal Entity the page shows; a change applies from the next occurrence,
 * and obligations already opened keep the rule they opened with. It is always waivable.
 */
import { computed, watch } from 'vue';
import { newIdempotencyKey, useSettingsCommands } from './queries';
import {
  COMPLETIONS, type DefinitionView, ORGANIZATION_TRIGGERS, anchorsFor, definitionFormInput, definitionFormSchema, definitionFormState,
} from './types';

const props = defineProps<{ legalEntityId: string; definition: DefinitionView | null; today: string }>();
const emit = defineEmits<{ saved: [definition: DefinitionView] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const editing = computed(() => props.definition !== null);
const form = useImansForm(definitionFormSchema(t), definitionFormState(props.today, props.definition));
let idempotencyKey = newIdempotencyKey();

watch(open, (opened) => {
  if (!opened) return;
  form.reset(definitionFormState(props.today, props.definition));
  idempotencyKey = newIdempotencyKey();
});

watch(() => form.state.trigger, (trigger) => {
  const allowed = anchorsFor(trigger);
  if (!allowed.includes(form.state.anchor)) form.state.anchor = allowed[0] ?? 'fact_date';
});

const commands = useSettingsCommands(() => props.definition?.id ?? null);
const command = computed(() => (editing.value ? commands.changeDefinition : commands.createDefinition));

const triggerItems = computed(() => ORGANIZATION_TRIGGERS.map(value => ({ value, label: t(`huvela.obligations.definitions.triggers.${value}`) })));
const monthItems = computed(() => Array.from({ length: 12 }, (_, index) => ({ value: index + 1, label: t(`huvela.obligations.definitions.months.${index + 1}`) })));
const anchorItems = computed(() => anchorsFor(form.state.trigger).map(value => ({ value, label: t(`huvela.obligations.definitions.anchors.${value}`) })));
const ruleItems = computed(() => (['relative', 'day_of_month', 'last_business_day'] as const).map(value => ({ value, label: t(`huvela.obligations.definitions.rule_kinds.${value}`) })));
const unitItems = computed(() => (['calendar_days', 'business_days'] as const).map(value => ({ value, label: t(`huvela.obligations.definitions.units.${value}`, { count: 2 }) })));
const directionItems = computed(() => (['after', 'before'] as const).map(value => ({ value, label: t(`huvela.obligations.definitions.directions.${value}`) })));
const dayKindItems = computed(() => (['labour', 'banking'] as const).map(value => ({ value, label: t(`huvela.obligations.definitions.day_kinds.${value}`) })));
const shiftItems = computed(() => (['none', 'earlier', 'later'] as const).map(value => ({ value, label: t(`huvela.obligations.definitions.shifts.${value}`) })));
const completionItems = computed(() => COMPLETIONS.map(value => ({ value, label: t(`huvela.obligations.register.completion.${value}`) })));

async function onSubmit() {
  const legalEntityIds = props.definition ? props.definition.legalEntityIds : [props.legalEntityId];
  const body = definitionFormInput(form.state, legalEntityIds);
  const saved = props.definition
    ? await commands.changeDefinition.run(body, { expectedVersion: props.definition.version })
    : await commands.createDefinition.run(body, { idempotencyKey });
  if (!saved) {
    const message = command.value.message ?? '';
    const named = command.value.fields.filter(field => field in form.state);
    form.clearErrors();
    if (named.length > 0) form.setServerErrors(Object.fromEntries(named.map(field => [field, message])));
    else form.formError.value = message;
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
    :title="editing ? t('huvela.obligations.definitions.form.edit_title') : t('huvela.obligations.definitions.form.create_title')"
    :form-id="form.id"
    :submit-label="editing ? t('huvela.obligations.definitions.form.save') : t('huvela.obligations.definitions.form.create')"
    :loading="command.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ editing ? t('huvela.obligations.definitions.form.edit_intro') : t('huvela.obligations.definitions.form.create_intro') }}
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
        :label="t('huvela.obligations.definitions.form.name')"
        required
      >
        <UInput
          v-model="form.state.name"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="code"
        :label="t('huvela.obligations.definitions.form.code')"
        :description="t('huvela.obligations.definitions.form.code_help')"
        required
      >
        <UInput
          v-model="form.state.code"
          class="w-full"
          :disabled="editing"
        />
      </UFormField>
      <UFormField
        name="counterparty"
        :label="t('huvela.obligations.definitions.form.counterparty')"
        :description="t('huvela.obligations.definitions.form.counterparty_help')"
        required
      >
        <UInput
          v-model="form.state.counterparty"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="trigger"
        :label="t('huvela.obligations.definitions.form.trigger')"
        required
      >
        <USelect
          v-model="form.state.trigger"
          class="w-full"
          :items="triggerItems"
        />
      </UFormField>
      <UFormField
        v-if="form.state.trigger === 'yearly'"
        name="recurrenceMonth"
        :label="t('huvela.obligations.definitions.form.recurrence_month')"
        required
      >
        <USelect
          v-model="form.state.recurrenceMonth"
          class="w-full"
          :items="monthItems"
        />
      </UFormField>
      <UFormField
        name="anchor"
        :label="t('huvela.obligations.definitions.form.anchor')"
        required
      >
        <USelect
          v-model="form.state.anchor"
          class="w-full"
          :items="anchorItems"
        />
      </UFormField>
      <UFormField
        name="ruleKind"
        :label="t('huvela.obligations.definitions.form.rule')"
        required
      >
        <USelect
          v-model="form.state.ruleKind"
          class="w-full"
          :items="ruleItems"
        />
      </UFormField>
      <div
        v-if="form.state.ruleKind === 'relative'"
        class="grid gap-4 @3xl:grid-cols-3"
      >
        <UFormField
          name="amount"
          :label="t('huvela.obligations.definitions.form.amount')"
          required
        >
          <UInputNumber
            v-model="form.state.amount"
            class="w-full"
            :min="0"
            :max="365"
          />
        </UFormField>
        <UFormField
          name="unit"
          :label="t('huvela.obligations.definitions.form.unit')"
          required
        >
          <USelect
            v-model="form.state.unit"
            class="w-full"
            :items="unitItems"
          />
        </UFormField>
        <UFormField
          name="direction"
          :label="t('huvela.obligations.definitions.form.direction')"
          required
        >
          <USelect
            v-model="form.state.direction"
            class="w-full"
            :items="directionItems"
          />
        </UFormField>
      </div>
      <div
        v-else
        class="grid gap-4 @3xl:grid-cols-2"
      >
        <UFormField
          v-if="form.state.ruleKind === 'day_of_month'"
          name="day"
          :label="t('huvela.obligations.definitions.form.day')"
          required
        >
          <UInputNumber
            v-model="form.state.day"
            class="w-full"
            :min="1"
            :max="31"
          />
        </UFormField>
        <UFormField
          name="months"
          :label="t('huvela.obligations.definitions.form.months')"
          :description="t('huvela.obligations.definitions.form.months_help')"
          required
        >
          <UInputNumber
            v-model="form.state.months"
            class="w-full"
            :min="0"
            :max="12"
          />
        </UFormField>
      </div>
      <div class="grid gap-4 @3xl:grid-cols-2">
        <UFormField
          name="dayKind"
          :label="t('huvela.obligations.definitions.form.day_kind')"
          required
        >
          <USelect
            v-model="form.state.dayKind"
            class="w-full"
            :items="dayKindItems"
          />
        </UFormField>
        <UFormField
          v-if="form.state.ruleKind !== 'last_business_day'"
          name="shift"
          :label="t('huvela.obligations.definitions.form.shift')"
          required
        >
          <USelect
            v-model="form.state.shift"
            class="w-full"
            :items="shiftItems"
          />
        </UFormField>
      </div>
      <UFormField
        name="leadDays"
        :label="t('huvela.obligations.definitions.form.lead_days')"
        :description="t('huvela.obligations.definitions.form.lead_days_help')"
        required
      >
        <UInputNumber
          v-model="form.state.leadDays"
          class="w-full"
          :min="0"
          :max="90"
        />
      </UFormField>
      <UFormField
        name="completion"
        :label="t('huvela.obligations.definitions.form.completion')"
        required
      >
        <USelect
          v-model="form.state.completion"
          class="w-full"
          :items="completionItems"
        />
      </UFormField>
      <UFormField
        name="legalReference"
        :label="t('huvela.obligations.definitions.form.legal_reference')"
      >
        <UInput
          v-model="form.state.legalReference"
          class="w-full"
        />
      </UFormField>
      <div class="grid gap-4 @3xl:grid-cols-2">
        <UFormField
          name="activeFrom"
          :label="t('huvela.obligations.definitions.form.active_from')"
          required
        >
          <UInput
            v-model="form.state.activeFrom"
            type="date"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="activeUntil"
          :label="t('huvela.obligations.definitions.form.active_until')"
        >
          <UInput
            v-model="form.state.activeUntil"
            type="date"
            class="w-full"
          />
        </UFormField>
      </div>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
