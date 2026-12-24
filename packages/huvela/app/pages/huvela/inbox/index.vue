<script setup lang="ts">
/**
 * The Inbox (ADR 0007): everything that waits for the viewer (approval steps, Tasks, Acceptances
 * and what areas add), and the History of what they already acted on.
 *
 * On a wide container it is a split view: on the left the Pending and History tabs, kind filters
 * with counts (`?kind=`), and the items in urgency groups (overdue, today, this week, later) under
 * sticky headers; on the right the item `?item=<kind>:<id>` names, drawn by its owner's pane (the
 * case view, the Task panel, the acceptance), so a copied URL reopens it. Items that need no input
 * get a checkbox, and the bulk bar approves the selection, each item through its owner's decision
 * route; the refused ones stay selected with their reason. `j` and `k` move, `Enter` opens, `x`
 * selects and `Esc` returns to the list.
 *
 * On a phone or a narrow container it shows one item at a time, with its place in the list,
 * one-tap approval where no input is needed, the next item after a decision, "All clear" when
 * nothing waits, and a switch to the grouped list. Acting is always the owner's; the list is the
 * twin of the pane, and every item is reachable from it alone.
 */
import { useElementSize, useEventListener } from '@vueuse/core';
import { computed, nextTick, onMounted, ref, shallowRef, useTemplateRef, watch, watchEffect } from 'vue';
import {
  INBOX_KINDS, INBOX_SPLIT_SIZE, type InboxHistoryItem, InboxFocus, InboxHistoryPane, InboxHistoryRow, type InboxItem, InboxItemPane,
  type InboxKind, InboxRow, URGENCY_ICONS, bulkSummary, groupByUrgency, inboxChanged, inboxRenderers, useInbox,
  useInboxApprover, useInboxHistory, useInboxSelection,
} from '../../../kernel/inbox';
import { HuvelaRegion } from '../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.inbox.nav.inbox' }],
  permission: 'huvela.self.use',
});

const { t } = useI18n();
const toast = useToast();

// The split view needs about 48 rem (the `@3xl` container); below it, one item at a time.
const WIDE_PX = 768;
const root = useTemplateRef<HTMLElement>('root');
const listEl = useTemplateRef<HTMLElement>('listEl');
const { width } = useElementSize(root);
const layout = computed(() => (width.value === 0 ? null : width.value >= WIDE_PX ? 'wide' : 'narrow'));
const narrowView = ref<'focus' | 'list'>('focus');

// The list the selection moves through is filled once the queries below are declared.
const shown = shallowRef<readonly { readonly id: string }[]>([]);
const selection = useInboxSelection(shown);

// More than a page waits only rarely: the cursors of the pages before the one shown.
const pendingCursors = ref<string[]>([]);
const historyCursors = ref<string[]>([]);
const pending = useInbox(() => selection.kind, () => pendingCursors.value[pendingCursors.value.length - 1], INBOX_SPLIT_SIZE);
const history = useInboxHistory(() => selection.kind, () => historyCursors.value[historyCursors.value.length - 1]);
watch(() => selection.kind, () => {
  pendingCursors.value = [];
  historyCursors.value = [];
});

const groups = computed(() => (pending.data ? groupByUrgency(pending.data.items, pending.data.today) : []));
const flat = computed<readonly InboxItem[]>(() => groups.value.flatMap(group => group.items));
const historyItems = computed<readonly InboxHistoryItem[]>(() => history.data?.items ?? []);
watchEffect(() => {
  shown.value = selection.tab === 'history' ? historyItems.value : flat.value;
});

const opened = computed(() => flat.value.find(item => item.id === selection.item) ?? null);
const openedHistory = computed(() => historyItems.value.find(item => item.id === selection.item) ?? null);
// On a phone the item shown is the one the URL names, else the first that waits.
const current = computed(() => opened.value ?? flat.value[0] ?? null);
const missing = computed(() => selection.item !== null && (selection.tab === 'history' ? !openedHistory.value && history.status === 'ready' : !opened.value && pending.status === 'ready'));

// Like a mail client, a wide Inbox opens on its first item when the URL names none.
watch([layout, flat, () => selection.tab], () => {
  if (layout.value !== 'wide' || selection.tab !== 'pending' || selection.item) return;
  const first = flat.value[0];
  if (first) selection.open(first.id);
}, { immediate: true });

const selectable = (item: InboxItem) => inboxRenderers.approvalOf(item) !== null;

// The kinds areas add are offered only while something of that kind waits (or it is the one shown).
const AREA_KINDS: readonly InboxKind[] = ['work', 'acknowledgement'];
const filters = computed(() => {
  const counts = pending.data?.counts;
  const kinds = INBOX_KINDS.filter(value => !AREA_KINDS.includes(value) || (counts?.[value] ?? 0) > 0 || selection.kind === value);
  return [
    { value: null, label: t('huvela.inbox.filters.all', { count: counts?.total ?? 0 }) },
    ...kinds.map(value => ({ value, label: t(`huvela.inbox.filters.${value}`, { count: counts?.[value] ?? 0 }) })),
  ];
});
const tabs = computed(() => [
  { label: t('huvela.inbox.tabs.pending'), value: 'pending', badge: pending.data?.counts.total ? { label: String(pending.data.counts.total), color: 'primary' as const, variant: 'subtle' as const } : undefined },
  { label: t('huvela.inbox.tabs.history'), value: 'history' },
]);

function setTab(value: string | number) {
  selection.setTab(value === 'history' ? 'history' : 'pending');
}

// Something may have been decided elsewhere since the badge was read: read it again.
onMounted(() => inboxChanged());

/** The owner's pane acted on the opened item: move on, then read the list and the badge again. */
async function acted() {
  selection.advance(selection.item ?? current.value?.id ?? null);
  inboxChanged();
  await pending.refresh();
}

const approver = useInboxApprover();
const focusRefusal = ref<string | null>(null);
watch(() => selection.item, () => {
  focusRefusal.value = null;
});

/** Approves the selection, each item through its owner, keeping the refused ones selected with their reason. */
async function bulk(action: string) {
  if (action !== 'approve') return;
  const chosen = flat.value.filter(item => selection.isChecked(item.id));
  const results = await approver.approve(chosen);
  const summary = bulkSummary(results);
  selection.settle(summary);
  if (summary.approved > 0) {
    toast.add({ title: t('huvela.inbox.bulk.approved', { count: summary.approved }), color: 'success', icon: 'i-lucide-check-check' });
  }
  if (summary.refused.length > 0) {
    toast.add({ title: t('huvela.inbox.bulk.failed', { count: summary.refused.length }), description: t('huvela.inbox.bulk.failed_help'), color: 'error', icon: 'i-lucide-circle-alert' });
  }
  const approved = new Set(results.filter(result => result.ok).map(result => result.id));
  if (selection.item && approved.has(selection.item)) {
    selection.open(flat.value.find(item => !approved.has(item.id))?.id ?? null);
  }
  inboxChanged();
  await pending.refresh();
}

/** One tap on a phone: approve the item shown and move to the next. */
async function approveOne(item: InboxItem) {
  const [result] = await approver.approve([item]);
  if (!result) return;
  if (!result.ok) {
    focusRefusal.value = result.reason;
    return;
  }
  toast.add({ title: t('huvela.inbox.focus.approved'), color: 'success', icon: 'i-lucide-check' });
  selection.advance(item.id);
  inboxChanged();
  await pending.refresh();
}

/** Moves to the page after the one shown. */
function pageAfter(cursors: string[], next: string | null) {
  if (next) cursors.push(next);
}

function openFromList(id: string) {
  selection.open(id);
  if (layout.value === 'narrow' && selection.tab === 'pending') narrowView.value = 'focus';
}

function focusRow(id: string | null) {
  void nextTick(() => {
    const container = listEl.value;
    if (!container) return;
    const row = id ? container.querySelector<HTMLElement>(`[data-inbox-row][data-id="${CSS.escape(id)}"]`) : null;
    const target = row ?? container.querySelector<HTMLElement>('[data-inbox-row]');
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: 'nearest' });
  });
}

function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.closest('[role="dialog"]') !== null;
}

// The keyboard twin of the pointer, on the wide split view.
useEventListener(import.meta.client ? document : null, 'keydown', (event: KeyboardEvent) => {
  if (layout.value !== 'wide' || event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || isTyping(event.target)) return;
  const key = event.key;
  if (key === 'j' || key === 'k') {
    event.preventDefault();
    focusRow(selection.move(key));
  }
  else if (key === 'Enter' && selection.cursor) {
    // A focused row or button opens by itself.
    if (event.target instanceof HTMLElement && event.target.closest('button, a, [role="button"]')) return;
    event.preventDefault();
    selection.open(selection.cursor);
  }
  else if (key === 'x' && selection.tab === 'pending') {
    const item = flat.value.find(entry => entry.id === (selection.cursor ?? selection.item));
    if (!item || !selectable(item)) return;
    event.preventDefault();
    selection.toggle(item.id);
  }
  else if (key === 'Escape') {
    focusRow(selection.cursor ?? selection.item);
  }
});

const allClear = computed(() => ({
  icon: 'i-lucide-circle-check-big',
  title: t('huvela.inbox.focus.all_clear.title'),
  description: t('huvela.inbox.focus.all_clear.description'),
  actionLabel: t('huvela.inbox.focus.all_clear.history'),
}));
const bulkActions = computed(() => [{ key: 'approve', label: t('huvela.inbox.bulk.approve'), icon: 'i-lucide-check-check', color: 'primary' as const }]);
const paneHeading = 'huvela-inbox-pane-heading';
</script>

<template>
  <ImansPage
    id="huvela-inbox"
    padding="none"
  >
    <div
      ref="root"
      class="flex min-h-0 flex-1"
      :class="layout === 'wide' ? '' : 'flex-col overflow-y-auto'"
    >
      <template v-if="layout === 'narrow' && selection.tab === 'pending' && narrowView === 'focus'">
        <HuvelaRegion
          :query="pending"
          :empty="allClear"
          @empty-action="setTab('history')"
        >
          <template #default>
            <InboxFocus
              :items="flat"
              :current="current"
              :approving="approver.pending"
              :refusal="focusRefusal"
              @open="(id) => selection.open(id)"
              @approve="approveOne"
              @acted="acted"
              @list="narrowView = 'list'"
              @history="setTab('history')"
            />
          </template>
        </HuvelaRegion>
      </template>

      <div
        v-else-if="layout === 'narrow' && selection.tab === 'history' && openedHistory"
        class="flex flex-col gap-4 p-4"
      >
        <div>
          <UButton
            :label="t('huvela.inbox.history.back')"
            icon="i-lucide-chevron-left"
            color="neutral"
            variant="outline"
            @click="selection.open(null)"
          />
        </div>
        <InboxHistoryPane
          :key="openedHistory.id"
          :item="openedHistory"
        />
      </div>

      <template v-else-if="layout">
        <section
          class="flex min-h-0 flex-col bg-default"
          :class="layout === 'wide' ? 'w-104 shrink-0 border-e border-default' : 'w-full'"
          :aria-label="t('huvela.inbox.page.list_label')"
        >
          <header class="flex shrink-0 flex-col gap-3 border-b border-default p-4">
            <div class="flex items-center gap-3">
              <UTabs
                :model-value="selection.tab"
                :items="tabs"
                :content="false"
                class="min-w-0 flex-1"
                @update:model-value="setTab"
              />
              <UButton
                v-if="layout === 'narrow' && selection.tab === 'pending'"
                :label="t('huvela.inbox.focus.one_at_a_time')"
                icon="i-lucide-square-stack"
                color="neutral"
                variant="outline"
                @click="narrowView = 'focus'"
              />
            </div>
            <div
              role="group"
              :aria-label="t('huvela.inbox.filters.label')"
              class="flex flex-wrap gap-2"
            >
              <UButton
                v-for="filter in filters"
                :key="filter.value ?? 'all'"
                :label="selection.tab === 'pending' ? filter.label : t(filter.value ? `huvela.inbox.kinds.${filter.value}` : 'huvela.inbox.filters.any')"
                :aria-pressed="selection.kind === filter.value"
                :color="selection.kind === filter.value ? 'primary' : 'neutral'"
                :variant="selection.kind === filter.value ? 'soft' : 'outline'"
                @click="selection.setKind(filter.value)"
              />
            </div>
          </header>

          <div
            ref="listEl"
            class="min-h-0 flex-1 overflow-y-auto"
          >
            <HuvelaRegion
              v-if="selection.tab === 'pending'"
              :query="pending"
              :empty="allClear"
              @empty-action="setTab('history')"
            >
              <template #default="{ data: page }">
                <p
                  class="sr-only"
                  aria-live="polite"
                >
                  {{ t('huvela.inbox.page.waiting', { count: page.counts.total }) }}
                </p>
                <UAlert
                  v-if="page.unavailable.length > 0"
                  color="warning"
                  variant="subtle"
                  icon="i-lucide-triangle-alert"
                  class="m-4"
                  :title="t('huvela.inbox.page.unavailable.title')"
                  :description="t('huvela.inbox.page.unavailable.description')"
                />
                <p
                  v-if="page.items.length === 0"
                  class="p-4 text-sm text-muted"
                >
                  {{ t('huvela.inbox.page.no_kind') }}
                </p>
                <section
                  v-for="group in groups"
                  :key="group.urgency"
                  :aria-labelledby="`huvela-inbox-group-${group.urgency}`"
                >
                  <h2
                    :id="`huvela-inbox-group-${group.urgency}`"
                    class="sticky top-0 z-10 flex items-center gap-2 border-b border-default bg-muted px-4 py-2 text-sm font-medium"
                    :class="group.urgency === 'overdue' ? 'text-error' : 'text-highlighted'"
                  >
                    <UIcon
                      :name="URGENCY_ICONS[group.urgency]"
                      class="size-4"
                      aria-hidden="true"
                    />
                    {{ t(`huvela.inbox.groups.${group.urgency}`) }}
                    <span class="text-muted tabular-nums">{{ group.items.length }}</span>
                  </h2>
                  <InboxRow
                    v-for="item in group.items"
                    :key="item.id"
                    :item="item"
                    :active="selection.item === item.id"
                    :cursor="selection.cursor === item.id && selection.item !== item.id"
                    :selectable="layout === 'wide' && selectable(item)"
                    :checked="selection.isChecked(item.id)"
                    :refusal="selection.refusals[item.id] ?? null"
                    @open="openFromList(item.id)"
                    @toggle="(value) => selection.toggle(item.id, value)"
                  />
                </section>
                <nav
                  v-if="pendingCursors.length > 0 || page.next"
                  :aria-label="t('huvela.inbox.page.pages')"
                  class="flex flex-col gap-3 p-4"
                >
                  <p
                    v-if="page.next"
                    class="text-sm text-muted"
                  >
                    {{ t('huvela.inbox.page.more', { count: page.items.length }) }}
                  </p>
                  <div class="flex flex-wrap justify-between gap-3">
                    <UButton
                      v-if="pendingCursors.length > 0"
                      :label="t('huvela.inbox.page.previous')"
                      icon="i-lucide-chevron-left"
                      color="neutral"
                      variant="outline"
                      @click="pendingCursors = pendingCursors.slice(0, -1)"
                    />
                    <UButton
                      v-if="page.next"
                      :label="t('huvela.inbox.page.next')"
                      trailing-icon="i-lucide-chevron-right"
                      color="neutral"
                      variant="outline"
                      class="ms-auto"
                      @click="pageAfter(pendingCursors, page.next)"
                    />
                  </div>
                </nav>
              </template>
            </HuvelaRegion>

            <HuvelaRegion
              v-else
              :query="history"
              :empty="{ icon: 'i-lucide-history', title: t('huvela.inbox.history.empty.title'), description: t('huvela.inbox.history.empty.description') }"
            >
              <template #default="{ data: page }">
                <UAlert
                  v-if="page.unavailable.length > 0"
                  color="warning"
                  variant="subtle"
                  icon="i-lucide-triangle-alert"
                  class="m-4"
                  :title="t('huvela.inbox.page.unavailable.title')"
                  :description="t('huvela.inbox.page.unavailable.description')"
                />
                <p
                  v-if="page.items.length === 0"
                  class="p-4 text-sm text-muted"
                >
                  {{ t('huvela.inbox.history.no_kind') }}
                </p>
                <InboxHistoryRow
                  v-for="item in page.items"
                  :key="item.id"
                  :item="item"
                  :active="selection.item === item.id"
                  :cursor="selection.cursor === item.id && selection.item !== item.id"
                  @open="openFromList(item.id)"
                />
                <nav
                  v-if="historyCursors.length > 0 || page.next"
                  :aria-label="t('huvela.inbox.page.pages')"
                  class="flex flex-wrap justify-between gap-3 p-4"
                >
                  <UButton
                    v-if="historyCursors.length > 0"
                    :label="t('huvela.inbox.history.newer')"
                    icon="i-lucide-chevron-left"
                    color="neutral"
                    variant="outline"
                    @click="historyCursors = historyCursors.slice(0, -1)"
                  />
                  <UButton
                    v-if="page.next"
                    :label="t('huvela.inbox.history.older')"
                    trailing-icon="i-lucide-chevron-right"
                    color="neutral"
                    variant="outline"
                    class="ms-auto"
                    @click="pageAfter(historyCursors, page.next)"
                  />
                </nav>
              </template>
            </HuvelaRegion>
          </div>

          <ImansBulkActionBar
            v-if="layout === 'wide' && selection.tab === 'pending'"
            :count="selection.checked.length"
            :actions="bulkActions"
            :loading="approver.pending"
            @action="bulk"
            @clear="selection.clear()"
          />
        </section>

        <section
          v-if="layout === 'wide'"
          class="min-w-0 flex-1 overflow-y-auto p-6"
          :aria-labelledby="(opened || openedHistory) ? paneHeading : undefined"
          :aria-label="(opened || openedHistory) ? undefined : t('huvela.inbox.page.pane_label')"
        >
          <InboxItemPane
            v-if="selection.tab === 'pending' && opened"
            :key="opened.id"
            :item="opened"
            :heading-id="paneHeading"
            hints
            @acted="acted"
          />
          <InboxHistoryPane
            v-else-if="selection.tab === 'history' && openedHistory"
            :key="openedHistory.id"
            :item="openedHistory"
            :heading-id="paneHeading"
          />
          <ImansEmptyState
            v-else-if="missing"
            icon="i-lucide-search-x"
            :heading-level="2"
            :title="t('huvela.inbox.pane.not_found.title')"
            :description="t('huvela.inbox.pane.not_found.description')"
            :action-label="t('huvela.inbox.pane.not_found.history')"
            action-icon="i-lucide-history"
            @action="setTab('history')"
          />
          <ImansEmptyState
            v-else
            icon="i-lucide-mouse-pointer-click"
            :heading-level="2"
            :title="selection.tab === 'pending' && flat.length === 0 ? t('huvela.inbox.focus.all_clear.title') : t('huvela.inbox.pane.empty.title')"
            :description="t('huvela.inbox.pane.empty.description')"
          />
        </section>
      </template>

      <div
        v-else
        class="flex w-full flex-col gap-3 p-4"
      >
        <USkeleton
          v-for="row in 4"
          :key="row"
          class="h-16 w-full"
        />
      </div>
    </div>
  </ImansPage>
</template>
