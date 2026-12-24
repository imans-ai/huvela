<script setup lang="ts">
/**
 * The Hand-off Package of each revision: its content hash and the hash it supersedes, whether it is
 * still being rendered, a download of the rendered file (refused unless the reader reaches everyone
 * it lists; the read is logged), how it left (dispatches) and the processor's refusals. Recording a dispatch or a refusal needs `huvela.payroll.exchange` (the processor's
 * profile holds it); a refusal opens the run's next revision. Huvela sends no mail.
 */
import { computed, reactive, ref, watch } from 'vue';
import { z } from 'zod';
import { HuvelaRegion, describeFailure, useHuvelaCommand, useScreensFetch } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';
import ReasonForm from '../runs/ReasonForm.vue';
import { PAYROLL_API, packageFileUrl, useRunPackages } from '../runs/queries';
import type { PackageFile, RunDetail } from '../runs/types';

const props = defineProps<{ run: RunDetail }>();
const emit = defineEmits<{ changed: [] }>();
const { t } = useI18n();
const dates = useTimeFormat();
const session = useImansSession();
const packages = useRunPackages(() => props.run.id);
const canExchange = computed(() => session.can('huvela.payroll.exchange') && (props.run.state === 'approved' || props.run.state === 'handed_off'));
const dispatchOpen = ref(false);
const refusalOpen = ref(false);
const dispatchState = reactive({ channel: 'outside' as 'read_link' | 'download' | 'outside', recipient: '', note: '' });
const dispatch = useHuvelaCommand<Record<string, unknown>, unknown>('POST', () => `${PAYROLL_API}/runs/${props.run.id}/dispatches`);
const refusal = useHuvelaCommand<Record<string, unknown>, unknown>('POST', () => `${PAYROLL_API}/runs/${props.run.id}/refusals`);
const dispatchSchema = z.object({ recipient: z.string().trim().min(1).max(160) });
const fetcher = useScreensFetch();
const download = reactive<{ pending: string | null; message: string | null }>({ pending: null, message: null });
const channelItems = computed(() => (['read_link', 'download', 'outside'] as const).map(value => ({ value, label: t(`huvela.payroll.handoff.channels.${value}`) })));

watch(dispatchOpen, (opened) => {
  if (opened) Object.assign(dispatchState, { channel: 'outside', recipient: props.run.engagement.processorName ?? '', note: '' });
});

/** Downloads a rendered package as the file the processor receives. */
async function downloadPackage(packageId: string) {
  download.pending = packageId;
  download.message = null;
  try {
    const file = await fetcher(packageFileUrl(packageId)) as PackageFile;
    const url = URL.createObjectURL(new Blob([file.html], { type: 'text/html' }));
    const anchor = Object.assign(document.createElement('a'), { href: url, download: file.name });
    anchor.click();
    URL.revokeObjectURL(url);
  }
  catch (error) {
    const failure = describeFailure(error);
    download.message = t(failure.i18nKey, { ...failure.params });
  }
  finally {
    download.pending = null;
  }
}

async function onDispatch() {
  if (await dispatch.run({ runId: props.run.id, ...dispatchState, note: dispatchState.note.trim() || null })) {
    dispatchOpen.value = false;
    await packages.refresh();
    emit('changed');
  }
}

async function submitRefusal(reason: string): Promise<string | null> {
  if (!(await refusal.run({ runId: props.run.id, reason }))) return refusal.message ?? '';
  await packages.refresh();
  emit('changed');
  return null;
}
</script>

<template>
  <section class="flex flex-col gap-4">
    <ImansSectionHeader
      :title="t('huvela.payroll.handoff.title')"
      :description="t('huvela.payroll.handoff.description')"
    >
      <template #actions>
        <div
          v-if="canExchange"
          class="flex flex-wrap gap-2"
        >
          <UButton
            v-if="run.state === 'approved'"
            icon="i-lucide-send"
            :label="t('huvela.payroll.handoff.record_dispatch')"
            @click="dispatchOpen = true"
          />
          <UButton
            color="neutral"
            variant="outline"
            icon="i-lucide-undo-2"
            :label="t('huvela.payroll.handoff.record_refusal')"
            @click="refusalOpen = true"
          />
        </div>
      </template>
    </ImansSectionHeader>
    <HuvelaRegion
      :query="packages"
      :empty="{ icon: 'i-lucide-package', title: t('huvela.payroll.handoff.empty_title'), description: t('huvela.payroll.handoff.empty_description') }"
    >
      <template #default="{ data }">
        <p
          v-if="data.packages.length === 0"
          class="text-sm text-muted"
        >
          {{ t('huvela.payroll.handoff.empty_description') }}
        </p>
        <ul class="flex flex-col gap-3">
          <li
            v-for="pkg in data.packages"
            :key="pkg.id"
          >
            <UCard>
              <div class="flex flex-col gap-2">
                <div class="flex flex-wrap items-center gap-2">
                  <span class="font-medium">{{ t('huvela.payroll.runs.revision', { revision: pkg.revision }) }}</span>
                  <UBadge
                    variant="subtle"
                    :color="pkg.state === 'ready' ? 'success' : 'neutral'"
                    :label="t(`huvela.payroll.handoff.states.${pkg.state}`)"
                  />
                  <UBadge
                    v-if="pkg.refused"
                    variant="subtle"
                    color="warning"
                    :label="t('huvela.payroll.handoff.refused')"
                  />
                </div>
                <span class="text-sm text-muted">{{ t('huvela.payroll.handoff.hash', { hash: pkg.contentHash.slice(0, 12) }) }}</span>
                <span
                  v-if="pkg.supersedesHash"
                  class="text-sm text-muted"
                >{{ t('huvela.payroll.handoff.supersedes', { hash: pkg.supersedesHash.slice(0, 12) }) }}</span>
                <ul class="flex flex-col gap-1 text-sm">
                  <li
                    v-for="item in pkg.dispatches"
                    :key="item.id"
                  >
                    {{ t('huvela.payroll.handoff.dispatched', { channel: t(`huvela.payroll.handoff.channels.${item.channel}`), recipient: item.recipient, at: dates.instant(item.at) }) }}
                  </li>
                </ul>
                <div
                  v-if="pkg.state === 'ready' && session.can('huvela.payroll.exchange')"
                  class="flex flex-col gap-1"
                >
                  <div>
                    <UButton
                      color="neutral"
                      variant="outline"
                      icon="i-lucide-download"
                      :loading="download.pending === pkg.id"
                      :label="t('huvela.payroll.handoff.download')"
                      @click="downloadPackage(pkg.id)"
                    />
                  </div>
                  <p
                    v-if="download.message"
                    class="text-sm text-error"
                  >
                    {{ download.message }}
                  </p>
                </div>
              </div>
            </UCard>
          </li>
        </ul>
        <div
          v-if="data.refusals.length > 0"
          class="flex flex-col gap-2"
        >
          <h3 class="font-medium">
            {{ t('huvela.payroll.handoff.refusals') }}
          </h3>
          <ul class="flex flex-col gap-1 text-sm">
            <li
              v-for="item in data.refusals"
              :key="item.id"
            >
              {{ t('huvela.payroll.handoff.refusal_line', { revision: item.revision, at: dates.instant(item.at) }) }}
              <span v-if="item.reason"> — {{ item.reason }}</span>
            </li>
          </ul>
        </div>
      </template>
    </HuvelaRegion>
    <ImansFormSlideover
      v-model:open="dispatchOpen"
      :title="t('huvela.payroll.handoff.dispatch_title')"
      form-id="payroll-dispatch"
      :submit-label="t('huvela.payroll.handoff.record_dispatch')"
      :loading="dispatch.pending"
      :dirty="dispatchState.note !== ''"
    >
      <template #intro>
        {{ t('huvela.payroll.handoff.dispatch_intro') }}
      </template>
      <UForm
        id="payroll-dispatch"
        :schema="dispatchSchema"
        :state="dispatchState"
        class="flex flex-col gap-4"
        @submit="onDispatch"
      >
        <UFormField
          name="channel"
          :label="t('huvela.payroll.handoff.channel')"
          required
        >
          <USelect
            v-model="dispatchState.channel"
            class="w-full"
            :items="channelItems"
          />
        </UFormField>
        <UFormField
          name="recipient"
          :label="t('huvela.payroll.handoff.recipient')"
          required
        >
          <UInput
            v-model="dispatchState.recipient"
            class="w-full"
            maxlength="160"
          />
        </UFormField>
        <UFormField
          name="note"
          :label="t('huvela.payroll.fields.note')"
        >
          <UTextarea
            v-model="dispatchState.note"
            class="w-full"
            :rows="2"
          />
        </UFormField>
        <ImansFormError :message="dispatch.message ?? ''" />
      </UForm>
    </ImansFormSlideover>
    <ReasonForm
      v-model:open="refusalOpen"
      :title="t('huvela.payroll.handoff.refusal_title')"
      :intro="t('huvela.payroll.handoff.refusal_intro')"
      :label="t('huvela.payroll.fields.reason')"
      :submit-label="t('huvela.payroll.handoff.record_refusal')"
      :submit="submitRefusal"
    />
  </section>
</template>
