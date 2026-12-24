<script setup lang="ts">
import { computed, ref } from 'vue';
import { HuvelaRegion, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';

type Outcome = 'achieved' | 'partially_achieved' | 'missed';
type Action = 'self' | 'review' | 'respond' | 'reopen';
type Factor = 'within_control' | 'external' | 'mixed';
type Choice = { id: string; state: 'done' | 'dropped' | 'copy'; successorId?: string };
interface ClosingView {
  version: number;
  selfCloses: boolean;
  openInitiatives: { id: string; title: string }[];
  can: Record<Action, boolean>;
  watched: boolean;
  result: {
    version: number;
    final: boolean;
    outcome: Outcome | null;
    contested: boolean;
    assessment: {
      self: { proposedOutcome: Outcome; note: Record<'worked' | 'didNotWork' | 'learned', string>; factors: { kind: Factor; text: string }[] } | null;
      review: { comment: string } | null;
      response: { text: string } | null;
    };
  } | null;
}

const props = defineProps<{ goalId: string }>();
const emit = defineEmits<{ changed: [] }>();
const { t } = useI18n();
const toast = useToast();
const ns = 'huvela.goals.closing';
const base = () => `/api/huvela/ui/goals/goals/${props.goalId}`;
const closing = useHuvelaQuery<ClosingView>(() => `${base()}/closing`);
const self = useHuvelaCommand<{ proposedOutcome: Outcome; note: { worked: string; didNotWork: string; learned: string }; factors: { kind: Factor; text: string }[]; initiatives: Choice[] }, { goalVersion: number }>('POST', () => `${base()}/self-assessment`);
const review = useHuvelaCommand<{ outcome: Outcome; comment: string; initiatives: Choice[] }, { goalVersion: number }>('POST', () => `${base()}/review`);
const respond = useHuvelaCommand<{ text: string }, { goalVersion: number }>('POST', () => `${base()}/response`);
const reopen = useHuvelaCommand<{ reason: string }, { goalVersion: number }>('POST', () => `${base()}/reopen`);
const commands = { self, review, respond, reopen };
const actions = ['self', 'review', 'respond', 'reopen'] as const;
const open = ref(false);
const action = ref<Action>('self');
const version = ref(0);
const outcome = ref<Outcome>();
const note = ref({ worked: '', didNotWork: '', learned: '' });
const factors = ref<{ kind: Factor; text: string }[]>([]);
const choices = ref<Record<string, Choice['state'] | undefined>>({});
const successors = ref<Record<string, string>>({});
const pendingInitiatives = computed(() => action.value === 'review' || (action.value === 'self' && closing.data?.selfCloses) ? closing.data?.openInitiatives ?? [] : []);
const choicesItems = computed(() => (['done', 'dropped', 'copy'] as const).map(value => ({ value, label: t(`huvela.goals_programme.${value}`) })));
const message = ref('');
const outcomeItems = computed(() => (['achieved', 'partially_achieved', 'missed'] as const).map(value => ({ value, label: t(`${ns}.outcomes.${value}`) })));
const factorItems = computed(() => (['within_control', 'external', 'mixed'] as const).map(value => ({ value, label: t(`${ns}.factors.${value}`) })));
const command = computed(() => commands[action.value]);
const formId = useId();

function start(next: Action, data: ClosingView) {
  action.value = next;
  version.value = data.version;
  outcome.value = undefined;
  note.value = { worked: '', didNotWork: '', learned: '' };
  factors.value = [];
  choices.value = {};
  successors.value = {};
  message.value = '';
  open.value = true;
}

const valid = computed(() => pendingInitiatives.value.every(({ id }) => choices.value[id] && (choices.value[id] !== 'copy' || successors.value[id]?.trim())) && (action.value === 'self'
  ? !!outcome.value && Object.values(note.value).every(value => value.trim()) && factors.value.every(factor => factor.text.trim())
  : !!message.value.trim() && (action.value !== 'review' || !!outcome.value)));

async function submit() {
  if (!valid.value) return;
  const options = { expectedVersion: version.value };
  const initiatives = pendingInitiatives.value.flatMap(({ id }) => {
    const state = choices.value[id];
    return state ? [{ id, state, ...(state === 'copy' ? { successorId: successors.value[id]?.trim() } : {}) }] : [];
  });
  const saved = action.value === 'self' && outcome.value
    ? await self.run({ proposedOutcome: outcome.value, note: note.value, factors: factors.value, initiatives }, options)
    : action.value === 'review' && outcome.value
      ? await review.run({ outcome: outcome.value, comment: message.value, initiatives }, options)
      : action.value === 'respond'
        ? await respond.run({ text: message.value }, options)
        : await reopen.run({ reason: message.value }, options);
  if (!saved) return;
  open.value = false;
  toast.add({ title: t(`${ns}.saved`), color: 'success' });
  await closing.refresh();
  emit('changed');
}
</script>

<template>
  <HuvelaRegion
    v-if="closing.status !== 'not-found'"
    :query="closing"
  >
    <template #default="{ data }">
      <section
        v-if="data.result || actions.some((item) => data.can[item])"
        class="flex flex-col gap-4"
      >
        <ImansSectionHeader
          :title="t(`${ns}.title`)"
          :level="3"
        />
        <template v-if="data.result">
          <p>{{ t(`${ns}.${data.result.final ? 'sealed' : 'provisional'}`, { version: data.result.version }) }}</p>
          <p>
            {{ t(`${ns}.outcomes.${data.result.outcome ?? 'none'}`) }}<template v-if="data.result.contested">
              · {{ t(`${ns}.contested`) }}
            </template>
          </p>
          <div
            v-if="data.result.assessment.self"
            class="flex flex-col gap-2"
          >
            <p>{{ t(`${ns}.actions.self`) }} · {{ t(`${ns}.outcomes.${data.result.assessment.self.proposedOutcome}`) }}</p>
            <p
              v-for="(value, key) in data.result.assessment.self.note"
              :key="key"
              class="whitespace-pre-line"
            >
              {{ t(`${ns}.fields.${key}`) }}: {{ value }}
            </p>
            <p
              v-for="(factor, index) in data.result.assessment.self.factors"
              :key="index"
              class="whitespace-pre-line"
            >
              {{ t(`${ns}.factors.${factor.kind}`) }}: {{ factor.text }}
            </p>
          </div>
          <p
            v-if="data.result.assessment.review"
            class="whitespace-pre-line"
          >
            {{ t(`${ns}.actions.review`) }}: {{ data.result.assessment.review.comment }}
          </p>
          <p
            v-if="data.result.assessment.response"
            class="whitespace-pre-line"
          >
            {{ t(`${ns}.actions.respond`) }}: {{ data.result.assessment.response.text }}
          </p>
        </template>
        <div class="flex flex-wrap gap-2">
          <UButton
            v-for="item in actions.filter((item) => data.can[item])"
            :key="item"
            :label="t(`${ns}.actions.${item}`)"
            color="neutral"
            variant="outline"
            @click="start(item, data)"
          />
        </div>
        <ImansFormSlideover
          v-model:open="open"
          :title="t(`${ns}.actions.${action}`)"
          :form-id="formId"
          :loading="command.pending"
          :submit-label="t(`${ns}.actions.${action}`)"
          :dirty="!!outcome || !!message || factors.length > 0 || Object.values(note).some(Boolean)"
        >
          <template #intro>
            {{ t(`${ns}.help.${action}`) }}
          </template>
          <form
            :id="formId"
            class="flex flex-col gap-4"
            @submit.prevent="submit"
          >
            <UAlert
              v-if="action === 'reopen' && data.watched"
              color="warning"
              :description="t(`${ns}.watched`)"
            />
            <UFormField
              v-if="action === 'self' || action === 'review'"
              :label="t(`${ns}.fields.outcome`)"
              required
            >
              <USelect
                v-model="outcome"
                :items="outcomeItems"
                class="w-full"
              />
            </UFormField>
            <template v-if="action === 'self'">
              <UFormField
                v-for="(_, key) in note"
                :key="key"
                :label="t(`${ns}.fields.${key}`)"
                required
              >
                <UTextarea
                  v-model="note[key]"
                  :maxlength="2000"
                  class="w-full"
                />
              </UFormField>
              <div
                v-for="(factor, index) in factors"
                :key="index"
                class="flex flex-col gap-2"
              >
                <UFormField :label="t(`${ns}.fields.factor`)">
                  <USelect
                    v-model="factor.kind"
                    :items="factorItems"
                    class="w-full"
                  />
                </UFormField>
                <UFormField
                  :label="t(`${ns}.fields.comment`)"
                  required
                >
                  <UTextarea
                    v-model="factor.text"
                    :maxlength="2000"
                    class="w-full"
                  />
                </UFormField>
                <UButton
                  :label="t(`${ns}.remove_factor`)"
                  color="neutral"
                  variant="ghost"
                  @click="factors.splice(index, 1)"
                />
              </div>
              <UButton
                :label="t(`${ns}.add_factor`)"
                :disabled="factors.length >= 20"
                color="neutral"
                variant="outline"
                @click="factors.push({ kind: 'mixed', text: '' })"
              />
            </template>
            <UFormField
              v-else
              :label="t(`${ns}.fields.${action === 'reopen' ? 'reason' : 'comment'}`)"
              required
            >
              <UTextarea
                v-model="message"
                :maxlength="2000"
                class="w-full"
              />
            </UFormField>
            <fieldset
              v-if="pendingInitiatives.length"
              class="flex flex-col gap-3"
            >
              <legend class="font-medium">
                {{ t('huvela.goals_programme.disposition') }}
              </legend>
              <div
                v-for="item in pendingInitiatives"
                :key="item.id"
                class="flex flex-col gap-2"
              >
                <UFormField
                  :label="item.title"
                  required
                >
                  <USelect
                    v-model="choices[item.id]"
                    :items="choicesItems"
                    class="w-full"
                  />
                </UFormField>
                <UFormField
                  v-if="choices[item.id] === 'copy'"
                  :label="t('huvela.goals_programme.successor')"
                  required
                >
                  <UInput
                    v-model="successors[item.id]"
                    class="w-full"
                  />
                </UFormField>
              </div>
            </fieldset>
            <ImansFormError :message="command.message ?? ''" />
          </form>
        </ImansFormSlideover>
      </section>
    </template>
  </HuvelaRegion>
</template>
