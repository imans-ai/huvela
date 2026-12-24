<script setup lang="ts">
import { computed, ref } from 'vue';
import { type DefinitionView, type QuestionView, QuestionnaireRenderer } from '../../../kernel/questionnaire';
import { HuvelaRegion, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';

interface Posting {
  versionId: string;
  title: string;
  description: string;
  locale: string;
  noticeVersion: string;
  publishedAt: string;
  location?: string;
  requirements?: string;
  benefits?: string;
  items?: (QuestionView & { hidden?: boolean })[];
  eligibility?: { status: string; reason?: string; exceptionPath?: string };
}

const props = defineProps<{ preview?: boolean }>();
const emit = defineEmits<{ applied: [] }>();
const { t } = useI18n();
const key = 'huvela.recruiting.publication';
const base = '/api/huvela/ui/recruiting';
const query = useHuvelaQuery<Posting[]>(() => `${base}/${props.preview ? 'careers-preview' : 'internal-postings'}`, { isEmpty: items => items.length === 0 });
const apply = useHuvelaCommand<{ postingVersionId: string; answers: Record<string, unknown> }, { id: string }>('POST', `${base}/apply`);
const selected = ref<string | null>(null);
const done = ref<string[]>([]);
const feed = computed(() => `data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify(query.data ?? []))}`);

function definition(posting: Posting): DefinitionView {
  return {
    key: posting.versionId,
    title: { [posting.locale]: posting.title },
    items: (posting.items ?? []).filter(item => !item.hidden),
  };
}

async function submit(posting: Posting, answers: Record<string, unknown>) {
  if (props.preview || posting.eligibility?.status !== 'eligible') return;
  if (!await apply.run({ postingVersionId: posting.versionId, answers }, { idempotencyKey: crypto.randomUUID() })) return;
  done.value.push(posting.versionId);
  selected.value = null;
  emit('applied');
}
</script>

<template>
  <HuvelaRegion
    :query="query"
    :empty="{ icon: 'i-lucide-door-open', title: t(`${key}.empty`) }"
  >
    <template #default="{ data }">
      <UButton
        v-if="preview"
        :href="feed"
        download="careers.json"
        variant="outline"
        :label="t(`${key}.feed`)"
      />
      <ul class="divide-y divide-default">
        <li
          v-for="posting in data"
          :key="posting.versionId"
          class="flex min-h-16 flex-col gap-3 py-4"
        >
          <h2>{{ posting.title }}</h2>
          <p v-if="posting.location">
            {{ posting.location }}
          </p>
          <p class="whitespace-pre-line">
            {{ posting.description }}
          </p>
          <p v-if="posting.requirements">
            {{ posting.requirements }}
          </p>
          <p v-if="posting.benefits">
            {{ posting.benefits }}
          </p>
          <template v-if="posting.eligibility?.status === 'not_eligible'">
            <p>{{ posting.eligibility.reason }}</p>
            <p>{{ posting.eligibility.exceptionPath }}</p>
          </template>
          <p v-else-if="done.includes(posting.versionId)">
            {{ t(`${key}.applied`) }}
          </p>
          <template v-else>
            <UButton
              v-if="selected !== posting.versionId"
              class="self-start"
              variant="outline"
              :label="t(`${key}.${preview ? 'preview_form' : 'apply'}`)"
              @click="selected = posting.versionId"
            />
            <template v-else>
              <p v-if="!preview">
                {{ t(`${key}.manager_notice`) }}
              </p>
              <p>{{ t(`${key}.notice`, { version: posting.noticeVersion }) }}</p>
              <QuestionnaireRenderer
                v-if="definition(posting).items.length"
                :key="posting.versionId"
                :definition="definition(posting)"
                :pending="apply.pending || preview"
                @submit="submit(posting, $event)"
              />
              <UButton
                v-else-if="!preview"
                class="self-start"
                :loading="apply.pending"
                :label="t(`${key}.apply`)"
                @click="submit(posting, {})"
              />
              <ImansFormError
                v-if="apply.message"
                :message="apply.message"
              />
            </template>
          </template>
        </li>
      </ul>
    </template>
  </HuvelaRegion>
</template>
