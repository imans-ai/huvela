<script setup lang="ts">
/**
 * Creates or changes an Organization item at a Legal Entity, in a slideover on the pattern of the
 * structure module's `LegalEntityForm`: a one-off date, or a monthly or yearly rule (the Nth business
 * day, a day of the month moved to the business day before, or the last business day), the family,
 * the range it is active in, and, if it is not the family's cell of the matrix, who answers for it.
 */
import { computed, watch } from 'vue';
import { useHuvelaCommand } from '../screens';
import HolderFields from './HolderFields.vue';
import {
  type AgendaFamily, ITEM_KINDS, type OrganizationItemView, RULE_CHOICES, SCHEDULE_KINDS, organizationItemFormInput, organizationItemFormSchema,
  organizationItemFormState,
} from './types';

const props = defineProps<{ legalEntityId: string; item: OrganizationItemView | null; families: readonly AgendaFamily[]; today: string }>();
const emit = defineEmits<{ saved: [item: OrganizationItemView] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const editing = computed(() => props.item !== null);
const form = useImansForm(organizationItemFormSchema, organizationItemFormState(props.item, props.today));
let idempotencyKey = `agenda:${globalThis.crypto.randomUUID()}`;

watch(open, (opened) => {
  if (!opened) return;
  form.reset(organizationItemFormState(props.item, props.today));
  idempotencyKey = `agenda:${globalThis.crypto.randomUUID()}`;
});

const familyItems = computed(() => props.families.map(family => ({ value: family.code, label: t(family.labelKey) })));
const kindItems = computed(() => ITEM_KINDS.map(kind => ({ value: kind, label: t(`huvela.agenda.kinds.${kind}`) })));
const scheduleItems = computed(() => SCHEDULE_KINDS.map(kind => ({ value: kind, label: t(`huvela.agenda.settings.items.schedule_kinds.${kind}`) })));
const ruleItems = computed(() => RULE_CHOICES.map(choice => ({ value: choice, label: t(`huvela.agenda.settings.items.rule_choices.${choice}`) })));
const monthItems = computed(() => Array.from({ length: 12 }, (_, index) => ({ value: index + 1, label: t(`huvela.agenda.months.${index + 1}`) })));
const dayKindItems = computed(() => (['labour', 'banking'] as const).map(kind => ({ value: kind, label: t(`huvela.agenda.settings.items.day_kinds.${kind}`) })));
const responsibleItems = computed(() => (['matrix', 'profile', 'person', 'external'] as const).map(kind => ({ value: kind, label: t(`huvela.agenda.settings.items.responsible_kinds.${kind}`) })));

type Body = ReturnType<typeof organizationItemFormInput>;
const create = useHuvelaCommand<Body, OrganizationItemView>('POST', '/api/huvela/ui/agenda/organization-items');

async function onSubmit() {
  const body = organizationItemFormInput(form.state, { id: props.item?.id ?? null, legalEntityId: props.legalEntityId });
  const saved = props.item
    ? await create.run(body, { expectedVersion: props.item.version })
    : await create.run(body, { idempotencyKey });
  if (!saved) {
    const message = create.message ?? '';
    const named = create.fields.filter(field => field in form.state);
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
    :title="editing ? t('huvela.agenda.settings.items.edit_title') : t('huvela.agenda.settings.items.create_title')"
    :form-id="form.id"
    :submit-label="editing ? t('huvela.agenda.settings.save') : t('huvela.agenda.settings.create')"
    :loading="create.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.agenda.settings.items.form_intro') }}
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
        name="title"
        :label="t('huvela.agenda.settings.items.fields.title')"
        required
      >
        <UInput
          v-model="form.state.title"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="family"
        :label="t('huvela.agenda.settings.items.fields.family')"
        required
      >
        <USelect
          v-model="form.state.family"
          class="w-full"
          :items="familyItems"
        />
      </UFormField>
      <UFormField
        name="kind"
        :label="t('huvela.agenda.settings.items.fields.kind')"
        required
      >
        <USelect
          v-model="form.state.kind"
          class="w-full"
          :items="kindItems"
        />
      </UFormField>
      <UFormField
        name="scheduleKind"
        :label="t('huvela.agenda.settings.items.fields.schedule')"
        required
      >
        <URadioGroup
          v-model="form.state.scheduleKind"
          :items="scheduleItems"
        />
      </UFormField>
      <UFormField
        v-if="form.state.scheduleKind === 'once'"
        name="date"
        :label="t('huvela.agenda.settings.items.fields.date')"
        required
      >
        <UInput
          v-model="form.state.date"
          type="date"
          class="w-full"
        />
      </UFormField>
      <template v-else>
        <UFormField
          v-if="form.state.scheduleKind === 'yearly'"
          name="month"
          :label="t('huvela.agenda.settings.items.fields.month')"
          required
        >
          <USelect
            v-model="form.state.month"
            class="w-full"
            :items="monthItems"
          />
        </UFormField>
        <UFormField
          name="ruleChoice"
          :label="t('huvela.agenda.settings.items.fields.rule')"
          required
        >
          <USelect
            v-model="form.state.ruleChoice"
            class="w-full"
            :items="ruleItems"
          />
        </UFormField>
        <UFormField
          v-if="form.state.ruleChoice !== 'last_business_day'"
          name="day"
          :label="form.state.ruleChoice === 'business_day' ? t('huvela.agenda.settings.items.fields.business_day') : t('huvela.agenda.settings.items.fields.day')"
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
          name="dayKind"
          :label="t('huvela.agenda.settings.items.fields.day_kind')"
          :description="t('huvela.agenda.settings.items.fields.day_kind_help')"
          required
        >
          <USelect
            v-model="form.state.dayKind"
            class="w-full"
            :items="dayKindItems"
          />
        </UFormField>
      </template>
      <UFormField
        name="responsibleKind"
        :label="t('huvela.agenda.settings.items.fields.responsible')"
        required
      >
        <USelect
          v-model="form.state.responsibleKind"
          class="w-full"
          :items="responsibleItems"
        />
      </UFormField>
      <HolderFields
        v-model:profile="form.state.profile"
        v-model:person-id="form.state.personId"
        v-model:external="form.state.external"
        :kind="form.state.responsibleKind"
      />
      <UFormField
        name="activeFrom"
        :label="t('huvela.agenda.settings.items.fields.active_from')"
        required
      >
        <UInput
          v-model="form.state.activeFrom"
          type="date"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="activeTo"
        :label="t('huvela.agenda.settings.items.fields.active_to')"
        :description="t('huvela.agenda.settings.items.fields.active_to_help')"
      >
        <UInput
          v-model="form.state.activeTo"
          type="date"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="note"
        :label="t('huvela.agenda.settings.items.fields.note')"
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
