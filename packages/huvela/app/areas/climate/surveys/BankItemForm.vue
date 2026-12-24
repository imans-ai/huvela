<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue';
import { z } from 'zod';
import { type BankItemView, SURVEY_LOCALES, localized } from './model';
import { useClimateCommand } from './queries';

const props = defineProps<{ item: BankItemView | null; themes: readonly BankItemView[] }>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { required: true });
const { t, locale } = useI18n();
const types = ['scale', 'nps', 'single_choice', 'multi_choice'] as const;
const localizedText = (max: number) => z.record(z.string(), z.string().trim().max(max));
const schema = z.object({
  theme: z.string().regex(/^[a-z][a-z0-9_]{1,39}$/),
  themeName: localizedText(200),
  type: z.enum(types),
  polarity: z.enum(['positive', 'negative']),
  text: localizedText(1000).refine(value => Object.values(value).some(Boolean)),
  options: z.array(z.object({ id: z.string(), text: localizedText(500) })).max(20),
  active: z.boolean(),
});
type Form = z.input<typeof schema>;
const state = reactive<Form>({ theme: '', themeName: {}, type: 'scale', polarity: 'positive', text: {}, options: [], active: true });
const save = useClimateCommand<Form & { key?: string }, BankItemView>('POST', 'bank');
const idempotency = ref('');
const initial = ref('');
const newTheme = ref(false);
const readOnly = computed(() => props.item?.origin === 'shipped');
const choice = computed(() => state.type === 'single_choice' || state.type === 'multi_choice');
const themeItems = computed(() => [...new Map(props.themes.map(item => [item.theme, item])).values()].map(item => ({
  value: item.theme,
  label: localized(item.themeName, locale.value) || t(`huvela.climate.surveys.themes.${item.theme}`),
})));

watch(open, (opened) => {
  if (!opened) return;
  const item = props.item;
  Object.assign(state, {
    theme: item?.theme ?? themeItems.value[0]?.value ?? '',
    themeName: { ...item?.themeName },
    type: item?.type ?? 'scale',
    polarity: item?.polarity ?? 'positive',
    text: { ...item?.text },
    options: item?.options.map(option => ({ id: option.id, text: { ...option.text } })) ?? [],
    active: item?.active ?? true,
  });
  newTheme.value = false;
  idempotency.value = crypto.randomUUID();
  initial.value = JSON.stringify(state);
});

function toggleTheme(value: boolean) {
  newTheme.value = value;
  state.theme = value ? '' : themeItems.value[0]?.value ?? '';
  state.themeName = {};
}

async function submit() {
  if (readOnly.value) return;
  const item = props.item;
  const knownTheme = props.themes.find(row => row.theme === state.theme);
  const result = await save.run({
    ...state,
    ...(item ? { key: item.key } : {}),
    themeName: item || newTheme.value ? state.themeName : { ...knownTheme?.themeName },
    polarity: state.type === 'nps' ? 'positive' : state.polarity,
    options: choice.value ? state.options.map((option, index) => ({ ...option, id: item ? option.id : `option_${index + 1}` })) : [],
  }, item?.version ? { expectedVersion: item.version } : { idempotencyKey: idempotency.value });
  if (!result) return;
  open.value = false;
  emit('saved');
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t(`huvela.climate.bank.${readOnly ? 'view' : item ? 'correct' : 'add'}`)"
    form-id="bank-item-form"
    :submit-label="t('huvela.climate.surveys.save')"
    :loading="save.pending"
    :dirty="!readOnly && JSON.stringify(state) !== initial"
    :submit-disabled="readOnly"
    :require-dirty="!!item"
  >
    <template #intro>
      {{ t('huvela.climate.bank.help') }}
    </template>
    <UForm
      id="bank-item-form"
      :schema="schema"
      :state="state"
      class="flex flex-col gap-4"
      @submit="submit"
    >
      <ImansFormError
        v-if="save.message"
        :message="save.message"
      />
      <template v-if="!item">
        <USwitch
          :model-value="newTheme"
          :label="t('huvela.climate.bank.new_theme')"
          @update:model-value="toggleTheme"
        />
        <UFormField
          name="theme"
          :label="t('huvela.climate.bank.theme')"
        >
          <UInput
            v-if="newTheme"
            v-model="state.theme"
            maxlength="40"
          />
          <USelect
            v-else
            v-model="state.theme"
            :items="themeItems"
          />
        </UFormField>
        <UFormField
          v-for="language in newTheme ? SURVEY_LOCALES : []"
          :key="language"
          :label="t('huvela.climate.surveys.fields.title_in', { language: t(`huvela.climate.surveys.locales.${language}`) })"
        >
          <UInput
            v-model="state.themeName[language]"
            maxlength="200"
          />
        </UFormField>
      </template>
      <p
        v-else
        class="text-sm text-muted"
      >
        {{ t('huvela.climate.bank.revision', { number: item.revision }) }}
      </p>
      <UFormField
        name="type"
        :label="t('huvela.climate.surveys.fields.kind')"
      >
        <USelect
          v-model="state.type"
          :disabled="!!item"
          :items="types.map(value => ({ value, label: t(`huvela.climate.bank.${value}`) }))"
        />
      </UFormField>
      <USwitch
        v-if="state.type !== 'nps'"
        :model-value="state.polarity === 'negative'"
        :disabled="!!item"
        :label="t('huvela.climate.bank.negative')"
        @update:model-value="state.polarity = $event ? 'negative' : 'positive'"
      />
      <UFormField
        v-for="language in SURVEY_LOCALES"
        :key="language"
        name="text"
        :label="t('huvela.climate.bank.question_in', { language: t(`huvela.climate.surveys.locales.${language}`) })"
      >
        <UTextarea
          v-model="state.text[language]"
          :readonly="readOnly"
          maxlength="1000"
          class="w-full"
        />
      </UFormField>
      <template v-if="choice">
        <fieldset
          v-for="(option, index) in state.options"
          :key="index"
          class="flex flex-col gap-2"
        >
          <legend class="font-medium">
            {{ t('huvela.climate.bank.option', { number: index + 1 }) }}
          </legend>
          <UFormField
            v-for="language in SURVEY_LOCALES"
            :key="language"
            :label="t(`huvela.climate.surveys.locales.${language}`)"
          >
            <UInput
              v-model="option.text[language]"
              :readonly="!!item"
              maxlength="500"
            />
          </UFormField>
          <UButton
            v-if="!item"
            type="button"
            variant="ghost"
            :label="t('huvela.climate.surveys.remove')"
            @click="state.options.splice(index, 1)"
          />
        </fieldset>
        <UButton
          v-if="!item"
          type="button"
          variant="outline"
          :disabled="state.options.length >= 20"
          :label="t('huvela.climate.bank.add_option')"
          @click="state.options.push({ id: '', text: {} })"
        />
      </template>
      <USwitch
        v-if="!readOnly"
        v-model="state.active"
        :label="t('huvela.climate.bank.active')"
      />
    </UForm>
  </ImansFormSlideover>
</template>
