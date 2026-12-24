<script setup lang="ts">
import { computed, ref } from 'vue';
import { useAccess } from '../../../kernel/access';
import { HuvelaRegion } from '../../../kernel/screens';
import { type TalentAction, usePoolReview, useTalentAction, useTalentSearch } from './queries';

const { t, locale } = useI18n();
const { mayUse } = useAccess();
const canManage = computed(() => mayUse('huvela.recruiting.manage'));
const key = 'huvela.recruiting.talent.pool';
const search = ref('');
const rows = useTalentSearch(search);
const review = usePoolReview();
const open = ref(false);
const action = ref<TalentAction>('prospect');
const state = ref<Record<string, string>>({});
const version = ref<number>();
const attempt = ref('');
const error = ref<string>();
const command = useTalentAction(action);
const fields = {
  prospect: ['legalEntityId', 'origin', 'name', 'email', 'phone'],
  invite: ['legalEntityId', 'personId', 'prospectId'],
  notice: ['documentId', 'versionId'],
  consent: ['textDocumentId', 'textVersionId', 'evidenceDocumentId', 'expiresOn'],
  withdraw: ['reason'],
  suppress: ['legalEntityId', 'reason', 'email', 'phone'],
} as const;
const optional = new Set(['name', 'email', 'phone', 'expiresOn', 'reason', 'prospectId']);
const dates = (value: string) => new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(`${value}T00:00:00Z`));
const options = (items: readonly string[]) => items.map(value => ({ value, label: t(`${key}.${value}`) }));

function start(next: TalentAction, record?: { id: string; version: number }, initial?: Record<string, string>) {
  action.value = next;
  state.value = { ...(record ? { id: record.id } : {}), ...(next === 'prospect' ? { origin: 'sourced' } : {}), ...initial };
  version.value = record?.version;
  attempt.value = globalThis.crypto.randomUUID();
  error.value = undefined;
  open.value = true;
}

async function save() {
  const input = Object.fromEntries(Object.entries(state.value).filter(([, value]) => value.trim()));
  const saved = await command.run(input, { expectedVersion: version.value, idempotencyKey: attempt.value });
  if (!saved) {
    error.value = command.message;
    return;
  }
  open.value = false;
  await Promise.all([rows.refresh(), review.refresh()]);
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <ImansToolbar
      v-model:search="search"
      :search-placeholder="t(`${key}.search`)"
    />
    <div
      v-if="canManage"
      class="flex flex-wrap gap-2"
    >
      <UButton
        :label="t(`${key}.prospect`)"
        @click="start('prospect')"
      />
      <UButton
        color="neutral"
        variant="outline"
        :label="t(`${key}.invite`)"
        @click="start('invite')"
      />
      <UButton
        color="neutral"
        variant="outline"
        :label="t(`${key}.suppress`)"
        @click="start('suppress', undefined, { reason: 'objection' })"
      />
    </div>
    <HuvelaRegion
      :query="rows"
      :empty="{ icon: 'i-lucide-users', title: t(`${key}.empty`) }"
    >
      <template #default="{ data }">
        <ul class="grid gap-3 @3xl:grid-cols-2">
          <li
            v-for="row in data"
            :key="row.id"
            class="rounded-lg border border-default p-4"
          >
            <UButton
              v-if="row.name"
              :to="`/huvela/recruiting/talent/${row.personId}`"
              variant="link"
              :label="row.name"
            />
            <p v-else>
              {{ t(`${key}.identity_hidden`) }}
            </p>
            <p v-if="row.headline">
              {{ row.headline }}
            </p>
            <UBadge
              variant="soft"
              :label="t(`${key}.active`)"
            />
            <p v-if="row.expiresOn">
              {{ t(`${key}.expiry`, { date: dates(row.expiresOn) }) }}
            </p>
          </li>
        </ul>
      </template>
    </HuvelaRegion>
    <ImansSectionHeader :title="t(`${key}.review`)" />
    <HuvelaRegion
      :query="review"
      :empty="{ icon: 'i-lucide-list-checks', title: t(`${key}.review_empty`) }"
    >
      <template #default="{ data }">
        <ul class="flex flex-col gap-3">
          <li
            v-for="row in data.memberships"
            :key="row.id"
            class="flex flex-wrap items-center gap-2 rounded-lg border border-default p-4"
          >
            <span>{{ row.name ?? t(`${key}.identity_hidden`) }}</span>
            <UBadge
              variant="soft"
              :label="t(`${key}.${row.renewalDue ? 'renewal' : row.state}`)"
            />
            <UButton
              v-if="canManage && (row.state === 'invited' || row.renewalDue)"
              :label="t(`${key}.consent`)"
              @click="start('consent', row)"
            />
            <UButton
              v-if="canManage"
              color="neutral"
              variant="outline"
              :label="t(`${key}.withdraw`)"
              @click="start('withdraw', row)"
            />
          </li>
          <li
            v-for="row in data.prospects"
            :key="row.id"
            class="flex flex-wrap items-center gap-2 rounded-lg border border-default p-4"
          >
            <span>{{ row.name ?? t(`${key}.identity_hidden`) }}</span>
            <span>{{ row.silenceDueOn ? t(`${key}.silence_due`, { date: dates(row.silenceDueOn) }) : t(`${key}.notice_due`, { date: dates(row.noticeDueOn) }) }}</span>
            <UButton
              v-if="canManage && !row.noticeSentOn"
              :label="t(`${key}.notice`)"
              @click="start('notice', row)"
            />
            <UButton
              v-if="canManage && row.noticeSentOn"
              :label="t(`${key}.invite`)"
              @click="start('invite', undefined, { legalEntityId: row.legalEntityId, prospectId: row.id })"
            />
          </li>
        </ul>
      </template>
    </HuvelaRegion>
    <ImansFormSlideover
      v-model:open="open"
      :title="t(`${key}.${action}`)"
      form-id="recruiting-talent-action"
      :submit-label="t(`${key}.save`)"
      :loading="command.pending"
      :dirty="Object.values(state).some(Boolean)"
    >
      <template #intro>
        {{ t(`${key}.${action}_help`) }}
      </template>
      <form
        id="recruiting-talent-action"
        class="flex flex-col gap-4"
        @submit.prevent="save"
      >
        <UFormField
          v-for="field in fields[action]"
          :key="field"
          :name="field"
          :label="t(`${key}.fields.${field}`)"
          :required="!optional.has(field) || action === 'suppress' && field === 'reason'"
        >
          <USelect
            v-if="field === 'origin' || action === 'suppress' && field === 'reason'"
            v-model="state[field]"
            class="w-full"
            :items="options(field === 'origin' ? ['sourced', 'referred'] : ['objection', 'erasure'])"
          />
          <UInput
            v-else
            v-model="state[field]"
            class="w-full"
            :type="field === 'expiresOn' ? 'date' : field === 'email' ? 'email' : field === 'phone' ? 'tel' : 'text'"
            :required="!optional.has(field)"
          />
        </UFormField>
        <ImansFormError :message="error" />
      </form>
    </ImansFormSlideover>
  </div>
</template>
