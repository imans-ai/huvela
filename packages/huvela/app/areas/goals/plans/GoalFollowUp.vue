<script setup lang="ts">
import { ref } from 'vue';
import { useHuvelaCommand } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';

interface Comment { id: string; text: string | null; createdAt: string; mayRetract: boolean; version: number }
interface Initiative { id: string; title: string; state: 'open' | 'done' | 'dropped'; version: number; responsibleRelationshipId: string | null; dueOn: string | null }
const props = defineProps<{ goalId: string; comments: Comment[]; initiatives: Initiative[]; mayComment: boolean; mayEdit: boolean }>();
const emit = defineEmits<{ changed: [] }>();
const { t } = useI18n();
const format = useTimeFormat();
const ns = 'huvela.goals_programme';
const base = '/api/huvela/ui/goals/follow-up';
const post = useHuvelaCommand<{ goalId: string; text: string }, { id: string }>('POST', `${base}/comments`);
const retract = useHuvelaCommand<{ goalId: string; commentId: string }, { id: string }>('POST', `${base}/retract`);
const save = useHuvelaCommand<{ goalId: string; title: string; id?: string; state?: Initiative['state']; dueOn?: string | null; responsibleRelationshipId?: string | null }, { id: string }>('POST', `${base}/initiatives`);
const text = ref('');
const title = ref('');
const open = ref(false);
const formId = useId();

async function submitComment() {
  if (!text.value.trim()) return;
  if (await post.run({ goalId: props.goalId, text: text.value }, { idempotencyKey: crypto.randomUUID() })) {
    text.value = '';
    emit('changed');
  }
}

async function withdraw(item: Comment) {
  if (await retract.run({ goalId: props.goalId, commentId: item.id }, { expectedVersion: item.version })) emit('changed');
}

async function saveInitiative(item?: Initiative, state?: Initiative['state']) {
  if (!item && !title.value.trim()) return;
  const saved = item
    ? await save.run({ goalId: props.goalId, id: item.id, title: item.title, state, responsibleRelationshipId: item.responsibleRelationshipId, dueOn: item.dueOn }, { expectedVersion: item.version })
    : await save.run({ goalId: props.goalId, title: title.value }, { idempotencyKey: crypto.randomUUID() });
  if (!saved) return;
  title.value = '';
  open.value = false;
  emit('changed');
}
</script>

<template>
  <section class="flex flex-col gap-3">
    <ImansSectionHeader
      :title="t(`${ns}.initiatives`)"
      :description="t('huvela.goals_rituals.initiativeHelp')"
      :level="3"
    />
    <ul
      v-if="initiatives.length"
      class="flex flex-col gap-2"
    >
      <li
        v-for="item in initiatives"
        :key="item.id"
        class="flex flex-wrap items-center gap-2 rounded-md border border-default p-3"
      >
        <span class="grow">{{ item.title }}<span
          v-if="item.dueOn"
          class="text-sm text-muted"
        > · {{ format.date(item.dueOn) }}</span></span>
        <template v-if="mayEdit && item.state === 'open'">
          <UButton
            variant="outline"
            :label="t(`${ns}.done`)"
            :disabled="save.pending"
            @click="saveInitiative(item, 'done')"
          />
          <UButton
            variant="ghost"
            :label="t(`${ns}.dropped`)"
            :disabled="save.pending"
            @click="saveInitiative(item, 'dropped')"
          />
        </template>
        <UBadge
          v-else-if="item.state !== 'open'"
          variant="subtle"
          :label="t(`${ns}.${item.state}`)"
        />
      </li>
    </ul>
    <ImansFormError
      v-if="!open && save.message"
      :message="save.message"
    />
    <UButton
      v-if="mayEdit"
      class="self-start"
      variant="outline"
      :label="t(`${ns}.newInitiative`)"
      @click="open = true"
    />
    <ImansFormSlideover
      v-model:open="open"
      :title="t(`${ns}.newInitiative`)"
      :form-id="formId"
      :loading="save.pending"
      :dirty="!!title.trim()"
    >
      <form
        :id="formId"
        class="flex flex-col gap-3"
        @submit.prevent="saveInitiative()"
      >
        <UFormField
          :label="t('huvela.goals_rituals.initiative')"
          :help="t('huvela.goals_rituals.narrativeHelp')"
          required
        >
          <UInput
            v-model="title"
            required
            :maxlength="250"
            class="w-full"
          />
        </UFormField>
        <ImansFormError
          v-if="save.message"
          :message="save.message"
        />
      </form>
    </ImansFormSlideover>
  </section>
  <section class="flex flex-col gap-3">
    <ImansSectionHeader
      :title="t(`${ns}.comments`)"
      :level="3"
    />
    <ul
      v-if="comments.length"
      class="flex flex-col gap-2"
    >
      <li
        v-for="item in comments"
        :key="item.id"
        class="flex flex-col gap-2 rounded-md border border-default p-3"
      >
        <p class="text-sm text-muted">
          {{ format.instant(item.createdAt) }}
        </p>
        <p class="whitespace-pre-wrap">
          {{ item.text ?? t(`${ns}.retracted`) }}
        </p>
        <UButton
          v-if="item.mayRetract"
          class="self-start"
          variant="ghost"
          :label="t(`${ns}.retract`)"
          :disabled="retract.pending"
          @click="withdraw(item)"
        />
      </li>
    </ul>
    <form
      v-if="mayComment"
      class="flex flex-col gap-2"
      @submit.prevent="submitComment"
    >
      <UFormField
        :label="t(`${ns}.post`)"
        :help="t('huvela.goals_rituals.narrativeHelp')"
      >
        <UTextarea
          v-model="text"
          :maxlength="2000"
          class="w-full"
        />
      </UFormField>
      <ImansFormError
        v-if="post.message || retract.message"
        :message="post.message ?? retract.message ?? ''"
      />
      <UButton
        class="self-start"
        type="submit"
        :label="t(`${ns}.post`)"
        :loading="post.pending"
        :disabled="!text.trim()"
      />
    </form>
  </section>
</template>
