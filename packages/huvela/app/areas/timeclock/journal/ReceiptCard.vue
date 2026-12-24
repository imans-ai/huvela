<script setup lang="ts">
/**
 * One Punch Receipt: what was recorded and when, in the punch's legal zone, on which Recorder and
 * with which sequence number, the Recorder's classification label and its statement (a managerial
 * Recorder's confirmation is not a statutory receipt), the annotations, and the HTML file to keep.
 * Shown at once after a punch and in the lists of receipts.
 */
import { computed } from 'vue';
import { RecorderBadge } from '../recorders';
import { hoursMinutes, localDateLabel, offsetLabel } from './clock';
import { receiptFileName, receiptHtml } from './receipt-html';
import { receiptLabels, receiptNotice, receiptTitle } from './receipt-labels';
import type { ReceiptView } from './types';

const props = withDefaults(defineProps<{
  receipt: ReceiptView;
  /** The large form shown right after a punch. */
  emphasis?: boolean;
}>(), { emphasis: false });

const { t, locale } = useI18n();

const title = computed(() => receiptTitle(t, props.receipt));
const notice = computed(() => receiptNotice(t, props.receipt));
const dateText = computed(() => localDateLabel(props.receipt.localDate, locale.value));

function download(): void {
  const html = receiptHtml(props.receipt, receiptLabels(t, locale.value, props.receipt), locale.value);
  const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = receiptFileName(props.receipt);
  link.click();
  URL.revokeObjectURL(url);
}
</script>

<template>
  <article
    class="flex flex-col gap-3 rounded-md border border-default bg-default p-4"
    :aria-label="t('huvela.timeclock.journal.receipt.aria', { time: hoursMinutes(receipt.localTime), date: dateText })"
  >
    <div class="flex flex-wrap items-start justify-between gap-2">
      <div class="min-w-0">
        <p class="text-sm text-muted">
          {{ title }}
        </p>
        <p
          class="font-heading font-medium text-highlighted"
          :class="emphasis ? 'text-3xl' : 'text-xl'"
        >
          {{ receipt.localTime }}
        </p>
        <p class="text-sm text-muted">
          {{ dateText }} · {{ receipt.timeZone }} ({{ offsetLabel(receipt.offsetSeconds) }})
        </p>
      </div>
      <RecorderBadge :classification="receipt.recorder.classification" />
    </div>
    <dl class="grid grid-cols-1 gap-1 text-sm @3xl:grid-cols-2">
      <div>
        <dt class="inline text-muted">
          {{ t('huvela.timeclock.journal.receipt.fields.recorder') }}:
        </dt>
        <dd class="inline">
          {{ receipt.recorder.name }}
        </dd>
      </div>
      <div>
        <dt class="inline text-muted">
          {{ t('huvela.timeclock.journal.receipt.fields.sequence') }}:
        </dt>
        <dd class="inline">
          {{ receipt.sequence }}
        </dd>
      </div>
      <div>
        <dt class="inline text-muted">
          {{ t('huvela.timeclock.journal.receipt.fields.method') }}:
        </dt>
        <dd class="inline">
          {{ receipt.collector ? t(`huvela.timeclock.journal.collectors.${receipt.collector}`) : '—' }}
        </dd>
      </div>
      <div class="min-w-0">
        <dt class="inline text-muted">
          {{ t('huvela.timeclock.journal.receipt.fields.hash') }}:
        </dt>
        <dd class="inline break-all font-mono text-xs">
          {{ receipt.hash.slice(0, 16) }}…
        </dd>
      </div>
    </dl>
    <div
      v-if="receipt.annotations.length > 0"
      class="flex flex-wrap gap-2"
    >
      <UBadge
        v-for="annotation in receipt.annotations"
        :key="annotation"
        :label="t(`huvela.timeclock.journal.annotations.${annotation}`)"
        color="neutral"
        variant="outline"
      />
    </div>
    <p class="text-xs text-muted">
      {{ notice }}
    </p>
    <div>
      <UButton
        :label="t('huvela.timeclock.journal.receipt.download')"
        icon="i-lucide-download"
        variant="outline"
        color="neutral"
        @click="download"
      />
    </div>
  </article>
</template>
