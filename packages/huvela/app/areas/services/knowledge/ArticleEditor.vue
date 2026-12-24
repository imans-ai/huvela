<script setup lang="ts">
import { type ManagedArticle, KEY, useArticleEditor } from './queries';

const props = defineProps<{ article?: ManagedArticle; initialLocale?: string }>();
const emit = defineEmits<{ saved: [key: string] }>();
const { t, locale: uiLocale } = useI18n();
const key = ref(props.article?.key ?? '');
const desk = ref('');
const locale = ref(props.initialLocale ?? props.article?.editions[0]?.locale ?? uiLocale.value);
const active = computed(() => props.article?.editions.find(edition => edition.locale === locale.value));
const title = ref('');
const summary = ref('');
const body = ref('');
const changeNote = ref('');
const keywords = ref('');
const reviewBy = ref('');
const validUntil = ref('');
const emailWarning = ref(false);
const showSettings = ref(false);
const confirmRetire = ref(false);
const readers = ref<ManagedArticle['readers']>('everyone');
const stages = ref<string[]>([]);
const category = ref('');
const services = ref('');
const policies = ref('');
const featured = ref(false);
const audience = ref('');
const failure = ref('');
const commands = useArticleEditor();
const toast = useToast();
const writer = computed(() => !props.article?.retired);
const canSetVisibility = computed(() => !props.article?.published || props.article.canPublish);
const options = computed(() => [...new Set(['pt-br', 'en', 'es', ...(props.article?.editions.map(edition => edition.locale) ?? [])])].map(value => ({ value, label: new Intl.DisplayNames([uiLocale.value], { type: 'language' }).of(value) ?? value })));
const stageOptions = computed(() => ['worker', 'pre_hire', 'former'].map(value => ({ value, label: t(`${KEY}.stages.${value}`) })));
const readerOptions = computed(() => (['everyone', 'managers', 'desk'] as const).map(value => ({ value, label: t(`${KEY}.readers.${value}`) })));
const split = (value: string) => value.split(',').map(item => item.trim()).filter(Boolean);
const optionsForWrite = () => ({ expectedVersion: props.article?.version ?? 0 });
const editionRef = () => ({ key: key.value, locale: locale.value });

watch(active, (edition) => {
  title.value = edition?.title ?? '';
  summary.value = edition?.summary ?? '';
  body.value = edition?.body ?? '';
  changeNote.value = edition?.changeNote ?? '';
  keywords.value = edition?.keywords.join(', ') ?? '';
  reviewBy.value = edition?.reviewBy ?? '';
  validUntil.value = edition?.validUntil ?? '';
}, { immediate: true });

watch(() => props.article, (item) => {
  readers.value = item?.readers ?? 'everyone';
  stages.value = item?.stages ?? ['worker'];
  category.value = item?.category ?? '';
  services.value = item?.serviceKeys.join(', ') ?? '';
  policies.value = item?.policyIds.join(', ') ?? '';
  featured.value = item?.featured ?? false;
}, { immediate: true });

async function save() {
  failure.value = '';
  const result = await commands.draft.run({ ...editionRef(), ...(props.article ? {} : { desk: desk.value }), title: title.value, summary: summary.value, body: body.value, changeNote: changeNote.value, keywords: split(keywords.value) }, optionsForWrite());
  if (result) {
    emailWarning.value = result.emailWarning ?? false;
    if (emailWarning.value) toast.add({ title: t(`${KEY}.email_warning`), color: 'warning' });
    emit('saved', key.value);
  }
  else failure.value = commands.draft.message ?? '';
}

async function lifecycle(action: 'submit' | 'publish' | 'retire') {
  failure.value = '';
  const options = optionsForWrite();
  const result = action === 'publish'
    ? await commands.publish.run({ ...editionRef(), reviewBy: reviewBy.value, validUntil: validUntil.value || null }, options)
    : action === 'submit'
      ? await commands.submit.run(editionRef(), options)
      : await commands.retire.run({ key: key.value }, options);
  if (result) {
    confirmRetire.value = false;
    emit('saved', key.value);
  }
  else failure.value = commands[action].message ?? '';
}

async function saveSettings() {
  failure.value = '';
  let definition: unknown;
  try {
    if (audience.value.trim()) definition = JSON.parse(audience.value);
  }
  catch {
    failure.value = t(`${KEY}.errors.audience`);
    return;
  }
  const result = await commands.settings.run({ key: key.value, readers: readers.value, stages: stages.value, category: category.value || null, serviceKeys: split(services.value), policyIds: split(policies.value), featured: featured.value, ...(definition === undefined ? {} : { audience: definition }) }, optionsForWrite());
  if (result) emit('saved', key.value);
  else failure.value = commands.settings.message ?? '';
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <ImansFormError
      v-if="failure"
      :message="failure"
    />
    <UAlert
      v-if="emailWarning"
      color="warning"
      variant="subtle"
      :description="t(`${KEY}.email_warning`)"
    />
    <form
      class="flex flex-col gap-4"
      @submit.prevent="save"
    >
      <template v-if="!article">
        <UFormField :label="t(`${KEY}.key`)">
          <UInput
            v-model="key"
            required
            pattern="[a-z0-9][a-z0-9_-]{0,79}"
            class="w-full"
          />
        </UFormField>
        <UFormField :label="t(`${KEY}.desk`)">
          <UInput
            v-model="desk"
            required
            class="w-full"
          />
        </UFormField>
      </template>
      <UFormField :label="t(`${KEY}.language`)">
        <USelect
          v-model="locale"
          :items="options"
          class="w-full"
        />
      </UFormField>
      <UBadge
        v-if="active || article?.retired"
        color="neutral"
        class="self-start"
        :label="t(`${KEY}.states.${article?.retired ? 'retired' : active?.state}`)"
      />
      <UFormField :label="t(`${KEY}.heading`)">
        <UInput
          v-model="title"
          :readonly="!writer"
          :maxlength="160"
          required
          class="w-full"
        />
      </UFormField>
      <UFormField :label="t(`${KEY}.summary`)">
        <UInput
          v-model="summary"
          :readonly="!writer"
          :maxlength="200"
          class="w-full"
        />
      </UFormField>
      <UFormField
        :label="t(`${KEY}.body`)"
        :description="t(`${KEY}.body_hint`)"
      >
        <UTextarea
          v-model="body"
          :readonly="!writer"
          :rows="10"
          :maxlength="30000"
          class="w-full"
        />
      </UFormField>
      <UFormField :label="t(`${KEY}.keywords`)">
        <UInput
          v-model="keywords"
          :readonly="!writer"
          class="w-full"
        />
      </UFormField>
      <UFormField :label="t(`${KEY}.change_note`)">
        <UInput
          v-model="changeNote"
          :readonly="!writer"
          :maxlength="500"
          class="w-full"
        />
      </UFormField>
      <div
        v-if="writer"
        class="flex flex-wrap gap-2"
      >
        <UButton
          type="submit"
          :loading="commands.draft.pending"
          :label="t(`${KEY}.save`)"
        />
        <UButton
          v-if="active?.state === 'draft'"
          variant="outline"
          :loading="commands.submit.pending"
          :label="t(`${KEY}.submit`)"
          @click="lifecycle('submit')"
        />
      </div>
    </form>
    <form
      v-if="writer && active?.state === 'in_review' && article?.canPublish"
      class="flex flex-col gap-3 border-t border-default pt-4"
      @submit.prevent="lifecycle('publish')"
    >
      <UFormField :label="t(`${KEY}.review_by`)">
        <UInput
          v-model="reviewBy"
          type="date"
          required
          class="w-full"
        />
      </UFormField>
      <UFormField :label="t(`${KEY}.valid_until`)">
        <UInput
          v-model="validUntil"
          type="date"
          class="w-full"
        />
      </UFormField>
      <UButton
        type="submit"
        class="self-start"
        :loading="commands.publish.pending"
        :label="t(`${KEY}.publish`)"
      />
    </form>
    <template v-if="writer && article">
      <div class="flex flex-wrap gap-2">
        <UButton
          v-if="canSetVisibility"
          :aria-expanded="showSettings"
          variant="outline"
          :label="t(`${KEY}.settings`)"
          @click="showSettings = !showSettings"
        />
        <UButton
          color="error"
          variant="outline"
          :label="t(`${KEY}.retire`)"
          @click="confirmRetire = true"
        />
      </div>
      <div
        v-if="confirmRetire"
        class="flex flex-wrap items-center gap-2"
      >
        <p>{{ t(`${KEY}.retire_confirm`) }}</p>
        <UButton
          color="error"
          :loading="commands.retire.pending"
          :label="t(`${KEY}.retire`)"
          @click="lifecycle('retire')"
        />
        <UButton
          variant="outline"
          :label="t(`${KEY}.cancel`)"
          @click="confirmRetire = false"
        />
      </div>
      <form
        v-if="showSettings && canSetVisibility"
        class="flex flex-col gap-4"
        @submit.prevent="saveSettings"
      >
        <UFormField :label="t(`${KEY}.readers.label`)">
          <USelect
            v-model="readers"
            :items="readerOptions"
            class="w-full"
          />
        </UFormField>
        <UFormField :label="t(`${KEY}.stages.label`)">
          <USelectMenu
            v-model="stages"
            :items="stageOptions"
            value-key="value"
            multiple
            class="w-full"
          />
        </UFormField>
        <UFormField :label="t(`${KEY}.category`)">
          <UInput
            v-model="category"
            class="w-full"
          />
        </UFormField>
        <UFormField :label="t(`${KEY}.service_keys`)">
          <UInput
            v-model="services"
            class="w-full"
          />
        </UFormField>
        <UFormField :label="t(`${KEY}.policy_ids`)">
          <UInput
            v-model="policies"
            class="w-full"
          />
        </UFormField>
        <UFormField
          :label="t(`${KEY}.audience`)"
          :description="t(`${KEY}.audience_hint`)"
        >
          <UTextarea
            v-model="audience"
            class="w-full"
          />
        </UFormField>
        <UCheckbox
          v-model="featured"
          :label="t(`${KEY}.featured`)"
        />
        <UButton
          type="submit"
          class="self-start"
          :loading="commands.settings.pending"
          :label="t(`${KEY}.save_settings`)"
        />
      </form>
    </template>
  </div>
</template>
