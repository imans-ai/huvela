<script setup lang="ts">
/**
 * The notice a reader gets before opening a confirmation-required announcement, on the feed card,
 * the Home card, the Inbox item, the notification and the top of the full view. Its wording follows
 * the flag stamped on the reader's own request at publication, never the current setting: they see
 * whether I opened and confirmed it, or only whether I confirmed it.
 */
const props = withDefaults(defineProps<{
  shared: boolean;
  /** A Policy Document is linked: they also see whether I accepted it. */
  policyLinked?: boolean;
  /** One quiet line (cards), or an alert (the full view and the interstitial). */
  compact?: boolean;
}>(), { policyLinked: false, compact: false });

const { t } = useI18n();
const text = () => [
  t(props.shared ? 'huvela.intranet.announcements.notice.shared' : 'huvela.intranet.announcements.notice.confirmed_only'),
  ...(props.policyLinked ? [t('huvela.intranet.announcements.notice.policy')] : []),
].join(' ');
</script>

<template>
  <span
    v-if="compact"
    class="flex items-start gap-2 text-sm text-muted"
  >
    <UIcon
      name="i-lucide-eye"
      class="mt-0.5 size-4 shrink-0"
      aria-hidden="true"
    />
    <span>{{ text() }}</span>
  </span>
  <UAlert
    v-else
    icon="i-lucide-eye"
    color="info"
    variant="subtle"
    :title="text()"
  />
</template>
