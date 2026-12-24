<script setup lang="ts">
/**
 * Publishing a route from the flow editor, in a slideover: first what the draft changes against the
 * version in force (or against the default route, for a new variant), as a before-and-after pane,
 * then why, then the existing command, which checks the whole route and makes a new immutable
 * version. Cases already open keep the version they started with.
 */
import { computed, watch } from 'vue';
import { z } from 'zod';
import { useHuvelaCommand } from '../screens';
import { DiffPane, changedTotal, diffGroups } from '../visual';
import { type RequestTypeRoutes, type RouteState, type RouteVersionRow, publishInput } from './forms';
import { type RouteSnapshot, routeDiff } from './route-flow';
import { useRouteWords } from './words';

const props = defineProps<{
  requestType: RequestTypeRoutes;
  /** The variant to add a version to; `null` for a new variant. */
  variant: string | null;
  /** The variant's current number, 0 for a new one. */
  version: number;
  draft: RouteState;
  /** What the draft is compared with, and its name in the pane. */
  previous: RouteSnapshot;
  previousLabel: string;
}>();
const emit = defineEmits<{ saved: [version: RouteVersionRow] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const words = useRouteWords();
const noteSchema = z.object({ note: z.string().trim().max(500) });
const form = useImansForm(noteSchema, { note: '' });

watch(open, (opened) => {
  if (opened) form.reset({ note: '' });
});

const input = computed(() => publishInput(props.requestType.key, props.variant, { ...props.draft, note: form.state.note }, props.requestType.facts));
const groups = computed(() => routeDiff(props.previous, input.value, words));
const changes = computed(() => changedTotal(diffGroups(groups.value)));

const command = useHuvelaCommand<ReturnType<typeof publishInput>, RouteVersionRow>('POST', '/api/huvela/ui/approvals/routes');

async function onSubmit() {
  const saved = await command.run(input.value, { expectedVersion: props.version });
  if (!saved) {
    form.formError.value = command.message ?? '';
    return;
  }
  form.markSaved();
  open.value = false;
  emit('saved', saved);
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t('huvela.approvals.flow.publish_title')"
    :form-id="form.id"
    :submit-label="t('huvela.approvals.editor.submit')"
    :loading="command.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.approvals.flow.publish_intro') }}
    </template>
    <UForm
      :id="form.id"
      :ref="form.id"
      :schema="form.schema"
      :state="form.state"
      class="flex flex-col gap-6"
      @submit="onSubmit"
    >
      <ImansFormSection
        :title="t('huvela.approvals.flow.publish_changes')"
        :description="t('huvela.approvals.flow.publish_count', { count: changes }, changes)"
      >
        <DiffPane
          :groups="groups"
          :before-label="previousLabel"
          :after-label="t('huvela.approvals.flow.diff.after', { number: version + 1 })"
        />
      </ImansFormSection>
      <UFormField
        name="note"
        :label="t('huvela.approvals.editor.note')"
        :hint="t('huvela.approvals.editor.optional')"
      >
        <UTextarea
          v-model="form.state.note"
          class="w-full"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
