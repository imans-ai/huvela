<script setup lang="ts">
/**
 * Surveys (`/huvela/climate/surveys`): every Survey with its kind, state, latest revision and
 * estimated minutes; a row opens its editor. A new Survey starts from a shipped template (general
 * climate, pulse, eNPS), each with the fixed note that a climate survey is not a psychosocial risk
 * assessment (and the notes the Organization's countries add, NR-1 in Brazil), or from nothing for
 * a custom form.
 */
import { computed, ref } from 'vue';
import { HuvelaRegion, HuvelaTable } from '../../../kernel/screens';
import { useStartSuggestionBox } from '../rounds/listening';
import { type SurveyListItem, type SurveyView, type TemplateKey, localized } from './model';
import { useClimateCommand, useSurveyTemplates, useSurveys } from './queries';

const { t, locale } = useI18n();
const session = useImansSession();
const router = useRouter();
const canManage = computed(() => session.can('huvela.climate.manage'));
const list = useSurveys();
const templates = useSurveyTemplates();

const formOpen = ref(false);
const choice = ref<TemplateKey | 'custom'>('general_climate');
const formError = ref<string | null>(null);
const create = useClimateCommand<{ template?: TemplateKey; kind?: 'custom'; content?: unknown }, SurveyView>('POST', 'surveys');
const boxOpen = ref(false);
const hrContact = ref('');
const ethicsAddress = ref('');
const startBox = useStartSuggestionBox();

async function startListening() {
  const result = await startBox.run({ hrContact: hrContact.value, ethicsAddress: ethicsAddress.value });
  if (!result) return;
  boxOpen.value = false;
  await router.push(`/huvela/climate/surveys/${result.surveyId}`);
}
let idempotencyKey = crypto.randomUUID();

/** The fixed note and the notes the Organization's countries add, the same for every template. */
const notes = computed(() => [
  'huvela.climate.surveys.templates.not_psychosocial',
  ...(templates.data?.[0]?.countryNoteKeys ?? []),
]);

const choices = computed(() => [
  ...(templates.data ?? []).map(template => ({
    value: template.key as TemplateKey | 'custom',
    label: t(`${template.labelKey}.name`),
    description: `${t(`${template.labelKey}.description`)} ${t('huvela.climate.surveys.minutes', { count: template.minutes }, template.minutes)}`,
  })),
  { value: 'custom' as const, label: t('huvela.climate.surveys.templates.custom.name'), description: t('huvela.climate.surveys.templates.custom.description') },
]);

function openCreate(): void {
  choice.value = 'general_climate';
  formError.value = null;
  idempotencyKey = crypto.randomUUID();
  formOpen.value = true;
}

const EMPTY_TITLE = { 'pt-br': 'Novo formulário', 'en': 'New form', 'es': 'Nuevo formulario' };

async function onCreate(): Promise<void> {
  const input = choice.value === 'custom'
    ? { kind: 'custom' as const, content: { title: EMPTY_TITLE, purpose: {}, locales: ['pt-br'], elements: [] } }
    : { template: choice.value };
  const created = await create.run(input, { idempotencyKey });
  if (!created) {
    formError.value = create.message ?? null;
    return;
  }
  formOpen.value = false;
  await router.push(`/huvela/climate/surveys/${created.id}`);
}

const stateColor = (state: SurveyListItem['state']) => (state === 'published' ? 'success' : state === 'archived' ? 'neutral' : 'warning');

const columns = computed(() => [
  { id: 'title', header: t('huvela.climate.surveys.fields.title') },
  { id: 'kind', header: t('huvela.climate.surveys.fields.kind') },
  { id: 'state', header: t('huvela.climate.surveys.fields.state') },
  { id: 'revision', header: t('huvela.climate.surveys.fields.revision') },
  { id: 'minutes', header: t('huvela.climate.surveys.fields.minutes') },
]);
</script>

<template>
  <div class="flex flex-col gap-4">
    <ImansToolbar>
      <template #actions>
        <UButton
          v-if="canManage"
          :label="t('huvela.climate.surveys.new')"
          icon="i-lucide-plus"
          color="primary"
          @click="openCreate"
        />
        <UButton
          v-if="canManage"
          color="neutral"
          variant="outline"
          :label="t('huvela.climate.listening.start')"
          @click="boxOpen = true"
        />
      </template>
    </ImansToolbar>
    <HuvelaRegion
      :query="list"
      :empty="{ icon: 'i-lucide-clipboard-list', title: t('huvela.climate.surveys.empty.title'), description: t('huvela.climate.surveys.empty.description') }"
    >
      <template #default="{ data: rows }">
        <HuvelaTable
          :data="rows"
          :caption="t('huvela.climate.nav.surveys')"
        >
          <template #table>
            <UTable
              :data="[...rows]"
              :columns="columns"
              :caption="t('huvela.climate.nav.surveys')"
            >
              <template #title-cell="{ row }">
                <NuxtLink
                  :to="`/huvela/climate/surveys/${row.original.id}`"
                  class="font-medium text-highlighted hover:underline"
                >
                  {{ localized(row.original.title, locale) }}
                </NuxtLink>
              </template>
              <template #kind-cell="{ row }">
                {{ t(`huvela.climate.surveys.kinds.${row.original.kind}`) }}
              </template>
              <template #state-cell="{ row }">
                <div class="flex flex-wrap gap-1">
                  <UBadge
                    :label="t(`huvela.climate.surveys.states.${row.original.state}`)"
                    :color="stateColor(row.original.state)"
                    variant="subtle"
                  />
                  <UBadge
                    v-if="row.original.state === 'published' && row.original.changed"
                    :label="t('huvela.climate.surveys.unpublished_changes')"
                    color="neutral"
                    variant="outline"
                  />
                </div>
              </template>
              <template #revision-cell="{ row }">
                {{ row.original.latestRevision ?? '—' }}
              </template>
              <template #minutes-cell="{ row }">
                {{ t('huvela.climate.surveys.minutes', { count: row.original.minutes }, row.original.minutes) }}
              </template>
            </UTable>
          </template>
          <template #card="{ row }">
            <NuxtLink
              :to="`/huvela/climate/surveys/${row.id}`"
              class="flex min-h-16 flex-col gap-1"
            >
              <span class="font-medium text-highlighted">{{ localized(row.title, locale) }}</span>
              <span class="text-sm text-muted">
                {{ t(`huvela.climate.surveys.kinds.${row.kind}`) }} · {{ t(`huvela.climate.surveys.states.${row.state}`) }} · {{ t('huvela.climate.surveys.minutes', { count: row.minutes }, row.minutes) }}
              </span>
            </NuxtLink>
          </template>
        </HuvelaTable>
      </template>
    </HuvelaRegion>

    <ImansFormSlideover
      v-model:open="boxOpen"
      :title="t('huvela.climate.listening.start')"
      :submit-label="t('huvela.climate.listening.start')"
      form-id="climate-box-start"
      :loading="startBox.pending"
      :dirty="Boolean(hrContact || ethicsAddress)"
    >
      <template #intro>
        {{ t('huvela.climate.listening.start_intro') }}
      </template>
      <form
        id="climate-box-start"
        class="flex flex-col gap-4"
        @submit.prevent="startListening"
      >
        <ImansFormError
          v-if="startBox.message"
          :message="startBox.message"
        />
        <UFormField :label="t('huvela.climate.listening.hr_contact')">
          <UInput
            v-model="hrContact"
            :maxlength="300"
            class="w-full"
          />
        </UFormField>
        <UFormField :label="t('huvela.climate.listening.ethics_address')">
          <UInput
            v-model="ethicsAddress"
            :maxlength="300"
            class="w-full"
          />
        </UFormField>
      </form>
    </ImansFormSlideover>

    <ImansFormSlideover
      v-model:open="formOpen"
      :title="t('huvela.climate.surveys.new')"
      form-id="climate-survey-new"
      :submit-label="t('huvela.climate.surveys.create')"
      :loading="create.pending"
      :dirty="false"
    >
      <template #intro>
        {{ t('huvela.climate.surveys.new_intro') }}
      </template>
      <form
        id="climate-survey-new"
        class="flex flex-col gap-4"
        @submit.prevent="onCreate"
      >
        <ImansFormError
          v-if="formError"
          :message="formError"
        />
        <URadioGroup
          v-model="choice"
          :items="choices"
          :legend="t('huvela.climate.surveys.start_from')"
        />
        <UAlert
          v-for="note in notes"
          :key="note"
          color="neutral"
          variant="subtle"
          icon="i-lucide-info"
          :description="t(note)"
        />
      </form>
    </ImansFormSlideover>
  </div>
</template>
