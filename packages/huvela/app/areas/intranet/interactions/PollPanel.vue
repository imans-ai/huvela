<script setup lang="ts">
import { computed, ref } from 'vue';
import { HuvelaRegion, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';

interface Poll {
  question: string;
  options: string[];
  multiple: boolean;
  closed: boolean;
  version: number;
  mine: number[] | null;
  results: { voters: number; counts: number[] } | null;
}

const props = defineProps<{ publicationId: string; canEdit: boolean; canVote: boolean }>();
const { t } = useI18n();
const path = '/api/huvela/ui/intranet/poll';
const query = useHuvelaQuery<Poll | null>(path, { query: () => ({ publicationId: props.publicationId }) });
const vote = useHuvelaCommand<{ publicationId: string; choices: number[]; version: number }, Poll>('POST', path);
const save = useHuvelaCommand<{ publicationId: string; question: string; options: string[]; multiple: boolean; closesAt: string }, Poll>('PUT', path);
const selected = ref<number[]>([]);
const question = ref('');
const options = ref('');
const closesAt = ref('');
const multiple = ref(false);
const editing = ref(false);
const error = computed(() => vote.message ?? save.message);

function toggle(index: number, single: boolean) {
  selected.value = single ? [index] : selected.value.includes(index) ? selected.value.filter(item => item !== index) : [...selected.value, index];
}

async function cast(item: Poll) {
  if (await vote.run({ publicationId: props.publicationId, version: item.version, choices: selected.value })) await query.refresh();
}

async function create() {
  const close = new Date(closesAt.value);
  if (Number.isNaN(close.getTime())) return;
  if (await save.run({ publicationId: props.publicationId, question: question.value, options: options.value.split('\n'), multiple: multiple.value, closesAt: close.toISOString() }, { expectedVersion: 0 })) {
    editing.value = false;
    await query.refresh();
  }
}
</script>

<template>
  <HuvelaRegion
    v-if="query.data"
    :query="query"
  >
    <template #default="{ data }">
      <section
        v-if="data"
        class="flex flex-col gap-3"
        :aria-label="data.question"
      >
        <ImansSectionHeader :title="data.question" />
        <p class="text-sm text-muted">
          {{ t('huvela.intranet.boards.poll.notice') }}
        </p>
        <ul class="flex flex-col gap-2">
          <li
            v-for="(option, index) in data.options"
            :key="option"
            class="flex items-center gap-3"
          >
            <UButton
              v-if="canVote && !data.closed && !data.mine"
              :aria-pressed="selected.includes(index)"
              :variant="selected.includes(index) ? 'soft' : 'outline'"
              :label="option"
              @click="toggle(index, !data.multiple)"
            />
            <span v-else>{{ option }}<template v-if="data.results"> · {{ data.results.counts[index] }}</template></span>
          </li>
        </ul>
        <p
          v-if="data.mine && !data.results"
          class="text-sm text-muted"
        >
          {{ t('huvela.intranet.boards.poll.hidden') }}
        </p>
        <UButton
          v-if="canVote && !data.closed && !data.mine"
          class="self-start"
          :label="t('huvela.intranet.boards.poll.vote')"
          :loading="vote.pending"
          :disabled="!selected.length"
          @click="cast(data)"
        />
      </section>
    </template>
  </HuvelaRegion>
  <UButton
    v-if="canEdit && query.data === null && !editing"
    class="self-start"
    variant="outline"
    :label="t('huvela.intranet.boards.poll.create')"
    @click="editing = true"
  />
  <form
    v-if="editing"
    class="flex flex-col gap-3"
    @submit.prevent="create"
  >
    <UFormField :label="t('huvela.intranet.boards.poll.question')">
      <UInput
        v-model="question"
        required
        maxlength="240"
      />
    </UFormField>
    <UFormField :label="t('huvela.intranet.boards.poll.options')">
      <UTextarea
        v-model="options"
        required
      />
    </UFormField>
    <UCheckbox
      v-model="multiple"
      :label="t('huvela.intranet.boards.poll.multiple')"
    />
    <UFormField :label="t('huvela.intranet.boards.poll.closes')">
      <UInput
        v-model="closesAt"
        type="datetime-local"
        required
      />
    </UFormField>
    <UButton
      class="self-start"
      type="submit"
      :loading="save.pending"
      :label="t('huvela.intranet.boards.poll.create')"
    />
  </form>
  <UAlert
    v-if="error"
    color="error"
    :description="error"
  />
</template>
