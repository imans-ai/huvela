<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { HuvelaRegion, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';

interface Question { id?: string; kind: 'rating' | 'text'; text: string; anchors: string | null }
interface Kit { id: string; version: number; latest: number; name: string; locale: string; guidance: string | null; active: boolean; questions: Question[] }
interface Checklist { legalEntityId: string; pack: string; checklistVersion: string; status: string; name: string; itemKeys: readonly string[] }

const { t } = useI18n();
const key = 'huvela.recruiting.evaluation';
const path = '/api/huvela/ui/recruiting/interview-kits';
const kits = useHuvelaQuery<Kit[]>(path);
const saveKit = useHuvelaCommand<Partial<Kit> & { checklist: Pick<Checklist, 'legalEntityId' | 'pack' | 'checklistVersion'> }, Kit>('POST', path);
const checklists = useHuvelaQuery<Checklist[]>('/api/huvela/ui/recruiting/publication-checklist', { isEmpty: rows => rows.length === 0 });
const legalEntityId = ref<string>();
const checklist = computed(() => checklists.data?.find(item => item.legalEntityId === legalEntityId.value));
const confirmed = ref(false);
watch(legalEntityId, () => {
  confirmed.value = false;
});
const open = ref(false);
const draft = ref<Partial<Kit>>({});
const questions = ref<Question[]>([]);
const kinds = ['rating', 'text'] as const;

function edit(kit?: Kit) {
  confirmed.value = false;
  draft.value = kit ? { ...kit } : { name: '', locale: 'pt-br', guidance: '', active: true };
  questions.value = kit ? kit.questions.map(question => ({ ...question })) : [{ kind: 'rating', text: '', anchors: '' }];
  open.value = true;
}

async function save() {
  if (!confirmed.value || !checklist.value) return;
  const { legalEntityId, pack, checklistVersion } = checklist.value;
  if (await saveKit.run({ ...draft.value, questions: questions.value, checklist: { legalEntityId, pack, checklistVersion } }, { expectedVersion: draft.value.version })) {
    open.value = false;
    await kits.refresh();
  }
}
</script>

<template>
  <section class="flex flex-col gap-3">
    <ImansSectionHeader :title="t(`${key}.kits`)" />
    <UButton
      v-if="!open"
      icon="i-lucide-plus"
      :label="t(`${key}.newKit`)"
      @click="edit()"
    />
    <HuvelaRegion :query="kits">
      <template #default="{ data }">
        <ul class="divide-y divide-default">
          <li
            v-for="item in data"
            :key="item.id"
            class="flex flex-wrap items-center justify-between gap-2 py-2"
          >
            <span>{{ item.name }} · {{ t(`${key}.kitVersion`, { number: item.latest }) }}</span>
            <UButton
              variant="outline"
              :label="t(`${key}.editKit`)"
              @click="edit(item)"
            />
          </li>
        </ul>
      </template>
    </HuvelaRegion>
    <form
      v-if="open"
      class="flex flex-col gap-3"
      @submit.prevent="save"
    >
      <UFormField
        :label="t(`${key}.kit`)"
        required
      >
        <UInput
          v-model="draft.name"
          required
          :maxlength="120"
        />
      </UFormField>
      <UFormField :label="t(`${key}.kitLocale`)">
        <USelect
          v-model="draft.locale"
          :items="[{ value: 'pt-br', label: 'Português (Brasil)' }, { value: 'en', label: 'English' }, { value: 'es', label: 'Español' }]"
        />
      </UFormField>
      <UFormField :label="t(`${key}.guidance`)">
        <UTextarea
          :model-value="draft.guidance ?? undefined"
          :maxlength="4000"
          class="w-full"
          @update:model-value="draft.guidance = $event ?? null"
        />
      </UFormField>
      <UCheckbox
        v-model="draft.active"
        :label="t(`${key}.kitActive`)"
      />
      <fieldset
        v-for="(question, index) in questions"
        :key="question.id ?? index"
        class="flex flex-col gap-2"
      >
        <legend>{{ t(`${key}.kitQuestion`, { number: index + 1 }) }}</legend>
        <UFormField :label="t(`${key}.questionKind`)">
          <USelect
            v-model="question.kind"
            :disabled="Boolean(question.id)"
            :items="kinds.map((value) => ({ value, label: t(`${key}.questionKinds.${value}`) }))"
          />
        </UFormField>
        <UFormField
          :label="t(`${key}.questionText`)"
          required
        >
          <UInput
            v-model="question.text"
            required
            :maxlength="500"
          />
        </UFormField>
        <UFormField
          v-if="question.kind === 'rating'"
          :label="t(`${key}.anchors`)"
        >
          <UTextarea
            :model-value="question.anchors ?? undefined"
            :maxlength="4000"
            class="w-full"
            @update:model-value="question.anchors = $event ?? null"
          />
        </UFormField>
        <UButton
          variant="ghost"
          :label="t(`${key}.removeQuestion`)"
          @click="questions.splice(index, 1)"
        />
      </fieldset>
      <HuvelaRegion :query="checklists">
        <template #default="{ data }">
          <UFormField :label="t('huvela.recruiting.publication.legal_entity')">
            <USelect
              v-model="legalEntityId"
              :items="data.map((item) => ({ value: item.legalEntityId, label: item.name }))"
            />
          </UFormField>
        </template>
      </HuvelaRegion>
      <fieldset
        v-if="checklist"
        class="flex flex-col gap-2"
      >
        <legend>{{ t('huvela.recruiting.publication.title') }}</legend>
        <p v-if="checklist.status === 'specialist_validation_pending'">
          {{ t('huvela.recruiting.publication.brazil_pending') }}
        </p>
        <ul class="list-disc ps-5">
          <li
            v-for="item in checklist.itemKeys"
            :key="item"
          >
            {{ t(item) }}
          </li>
        </ul>
        <UCheckbox
          v-model="confirmed"
          :label="t('huvela.recruiting.publication.confirm')"
        />
      </fieldset>
      <ImansFormError :message="saveKit.message" />
      <div class="flex flex-wrap gap-2">
        <UButton
          variant="outline"
          :label="t(`${key}.addQuestion`)"
          :disabled="questions.length >= 40"
          @click="questions.push({ kind: 'rating', text: '', anchors: '' })"
        />
        <UButton
          variant="ghost"
          :label="t(`${key}.cancelEdit`)"
          @click="open = false"
        />
        <UButton
          type="submit"
          :loading="saveKit.pending"
          :disabled="!checklist || !confirmed || !questions.some((question) => question.kind === 'rating')"
          :label="t(`${key}.saveKit`)"
        />
      </div>
    </form>
  </section>
</template>
