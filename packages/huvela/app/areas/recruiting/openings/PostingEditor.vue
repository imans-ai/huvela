<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue';
import { HuvelaRegion, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';

interface Posting {
  id: string; audience: 'internal' | 'public'; version: number; publishedId: string | null;
  draft: { title: string; description: string; locale: string; noticeVersion: string; items?: { text: Record<string, string> }[]; rules?: { criterionId: string }[] };
  checklist: Record<string, string[]>;
  checklists: { version: string; items: { code: string; reference: string | null }[] }[];
}
const props = defineProps<{ openingId: string; criteria: readonly { id: string; name: string; kind: string }[] }>();
const { t, locale } = useI18n();
const key = 'huvela.recruiting.publication';
const base = '/api/huvela/ui/recruiting/postings';
const audience = ref<'internal' | 'public'>('internal');
const query = useHuvelaQuery<Posting[]>(base, { query: () => ({ openingId: props.openingId }) });
const command = useHuvelaCommand<Record<string, unknown>, { id: string }>('POST', base);
const active = computed(() => query.data?.find(row => row.audience === audience.value));
const form = reactive({ title: '', description: '', noticeVersion: '', question: '', requirement: undefined as string | undefined });
const confirmed = ref(false);
const draftLocale = computed(() => active.value?.draft.locale ?? locale.value.toLowerCase());
watch([active, audience], ([row]) => {
  Object.assign(form, { title: row?.draft.title ?? '', description: row?.draft.description ?? '', noticeVersion: row?.draft.noticeVersion ?? '',
    question: row?.draft.items?.[0]?.text[draftLocale.value] ?? '', requirement: row?.draft.rules?.[0]?.criterionId });
  confirmed.value = false;
}, { immediate: true });

async function run(action: 'save' | 'publish' | 'unpublish') {
  const row = active.value;
  const question = form.question.trim();
  const body = action === 'save'
    ? { openingId: props.openingId, audience: audience.value, content: {
        title: form.title, description: form.description, noticeVersion: form.noticeVersion, locale: draftLocale.value,
        items: question ? [{ id: 'requirement', type: 'yes_no', text: { [draftLocale.value]: question }, required: true }] : [],
        rules: question && form.requirement ? [{ item: 'requirement', criterionId: form.requirement, accepted: ['yes'] }] : [],
      } }
    : { id: row?.id, confirmations: row?.checklist };
  if (await command.run({ action, version: row?.version ?? 0, ...body })) await query.refresh();
}
</script>

<template>
  <HuvelaRegion :query="query">
    <template #default>
      <section class="flex flex-col gap-3">
        <h2>{{ t(`${key}.title`) }}</h2>
        <UButton
          variant="link"
          to="/huvela/recruiting/careers-preview"
          :label="t(`${key}.preview`)"
        />
        <USelect
          v-model="audience"
          :items="([{ value: 'internal', label: t(`${key}.internal`) }, { value: 'public', label: t(`${key}.public`) }] as const)"
        />
        <UFormField :label="t(`${key}.title`)">
          <UInput v-model="form.title" />
        </UFormField>
        <UFormField :label="t(`${key}.description`)">
          <UTextarea v-model="form.description" />
        </UFormField>
        <UFormField :label="t(`${key}.notice_version`)">
          <UInput v-model="form.noticeVersion" />
        </UFormField>
        <UFormField :label="t(`${key}.question`)">
          <UInput v-model="form.question" />
        </UFormField>
        <UFormField
          v-if="form.question"
          :label="t(`${key}.requirement`)"
        >
          <USelect
            v-model="form.requirement"
            :items="criteria.filter((item) => item.kind === 'requirement').map((item) => ({ value: item.id, label: item.name }))"
          />
        </UFormField>
        <UButton
          class="self-start"
          :loading="command.pending"
          :disabled="!(form.title.trim() && form.description.trim() && form.noticeVersion.trim())"
          :label="t(`${key}.save`)"
          @click="run('save')"
        />
        <template v-if="active">
          <ul
            v-for="list in active.checklists"
            :key="list.version"
            class="list-disc ps-5"
          >
            <li
              v-for="item in list.items"
              :key="item.code"
            >
              {{ t(item.code) }} <span v-if="item.reference">({{ item.reference }})</span>
            </li>
          </ul>
          <UCheckbox
            v-model="confirmed"
            :label="t(`${key}.confirm`)"
          />
          <div class="flex flex-wrap gap-3">
            <UButton
              :disabled="!confirmed"
              :loading="command.pending"
              :label="t(`${key}.publish`)"
              @click="run('publish')"
            />
            <UButton
              v-if="active.publishedId"
              variant="outline"
              :loading="command.pending"
              :label="t(`${key}.unpublish`)"
              @click="run('unpublish')"
            />
          </div>
        </template>
        <ImansFormError
          v-if="command.message"
          :message="command.message"
        />
      </section>
    </template>
  </HuvelaRegion>
</template>
