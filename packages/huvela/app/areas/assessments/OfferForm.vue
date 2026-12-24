<script setup lang="ts">
/**
 * A new campaign: an available instrument offered to colleagues added one by one, with the
 * professional who applies a supervised instrument. Each Person accepts or declines the offer
 * themself; the campaign shows totals only, and none below ten invited.
 */
import { computed, ref, watch } from 'vue';
import { PersonPicker } from '../people';
import { type InstrumentView, type ProfessionalView, localized } from './model';
import { useAssessmentAction } from './queries';

const props = defineProps<{ instruments: readonly InstrumentView[]; professionals: readonly ProfessionalView[] }>();
const emit = defineEmits<{ offered: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t, locale } = useI18n();
const command = useAssessmentAction<{ instrumentId: string; personIds: string[]; professionalId: string | null }, unknown>('POST', 'campaigns');
const instrumentId = ref('');
const professionalId = ref<string | undefined>(undefined);
const picked = ref<string | null>(null);
const people = ref<{ personId: string; name: string }[]>([]);
const formError = ref<string | null>(null);

const offerable = computed(() => props.instruments.filter(item => item.state === 'available' && item.origin !== 'external_result'));
const instrumentItems = computed(() => offerable.value.map(item => ({ value: item.id, label: localized(item.latest.name, locale.value) })));
const professionalItems = computed(() => props.professionals.filter(item => item.active).map(item => ({ value: item.id, label: item.name })));
const supervised = computed(() => offerable.value.find(item => item.id === instrumentId.value)?.latest.conditions.mode === 'supervised');

watch(open, (opened) => {
  if (!opened) return;
  instrumentId.value = offerable.value[0]?.id ?? '';
  professionalId.value = undefined;
  picked.value = null;
  people.value = [];
  formError.value = null;
});

function onPick(item: { personId: string; name: string } | null): void {
  if (item && !people.value.some(entry => entry.personId === item.personId)) people.value.push({ personId: item.personId, name: item.name });
  picked.value = null;
}

function remove(personId: string): void {
  people.value = people.value.filter(entry => entry.personId !== personId);
}

async function onSubmit(): Promise<void> {
  formError.value = null;
  if (!instrumentId.value || people.value.length === 0) {
    formError.value = t('huvela.assessments.offer.incomplete');
    return;
  }
  const done = await command.run({ instrumentId: instrumentId.value, personIds: people.value.map(entry => entry.personId), professionalId: professionalId.value ?? null });
  if (!done) {
    formError.value = command.message ?? null;
    return;
  }
  open.value = false;
  emit('offered');
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t('huvela.assessments.offer.title')"
    form-id="assessments-offer"
    :submit-label="t('huvela.assessments.offer.submit')"
    :loading="command.pending"
    :dirty="people.length > 0"
  >
    <template #intro>
      {{ t('huvela.assessments.offer.intro') }}
    </template>
    <form
      id="assessments-offer"
      class="flex flex-col gap-4"
      @submit.prevent="onSubmit"
    >
      <UFormField
        name="instrumentId"
        :label="t('huvela.assessments.offer.instrument')"
        required
      >
        <USelect
          v-model="instrumentId"
          class="w-full"
          :items="instrumentItems"
        />
      </UFormField>
      <UFormField
        v-if="supervised"
        name="professionalId"
        :label="t('huvela.assessments.offer.professional')"
        required
      >
        <USelect
          v-model="professionalId"
          class="w-full"
          :items="professionalItems"
        />
      </UFormField>
      <UFormField
        name="people"
        :label="t('huvela.assessments.offer.people')"
        :description="t('huvela.assessments.offer.people_help')"
      >
        <PersonPicker
          v-model="picked"
          :label="t('huvela.assessments.offer.people')"
          @select="onPick"
        />
      </UFormField>
      <ul
        v-if="people.length > 0"
        class="flex flex-col divide-y divide-default"
      >
        <li
          v-for="entry in people"
          :key="entry.personId"
          class="flex items-center justify-between gap-2 py-1"
        >
          <span>{{ entry.name }}</span>
          <ImansIconButton
            icon="i-lucide-x"
            :label="t('huvela.assessments.offer.remove', { name: entry.name })"
            @click="remove(entry.personId)"
          />
        </li>
      </ul>
      <p class="text-sm text-muted">
        {{ t('huvela.assessments.offer.count', { count: people.length }, people.length) }}
      </p>
      <ImansFormError :message="formError" />
    </form>
  </ImansFormSlideover>
</template>
