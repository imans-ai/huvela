<script setup lang="ts">
/**
 * The read of a retained record (`/huvela/people/retained?person=`): once a former worker's
 * operational window has run, their record leaves search, lists and the Person Record, and is read
 * by id only, here, by a holder of `huvela.people.retained_read` who says why. The reason goes to
 * the access log with the read. Nothing here lists retained records.
 *
 * Phone: the reason, then the relationships as a list; one column throughout.
 */
import { computed, ref } from 'vue';
import { useStructureChoices } from '../../../kernel/structure';
import { useTimeFormat } from '../../../kernel/time';
import { type RetainedRecord, type RetainedRelationship, useRetainedRecord } from '../../../areas/people';

definePageMeta({
  layout: 'shell',
  section: 'people',
  breadcrumb: [{ labelKey: 'huvela.people.nav.people', to: '/huvela/people' }, { labelKey: 'huvela.people.identity_lifecycle.retained.breadcrumb' }],
  permission: 'huvela.people.retained_read',
});

const { t } = useI18n();
const route = useRoute();
const format = useTimeFormat();
const choices = useStructureChoices();

const personId = computed(() => String(Array.isArray(route.query.person) ? route.query.person[0] ?? '' : route.query.person ?? ''));
const read = useRetainedRecord(personId);
const reason = ref('');
const record = ref<RetainedRecord | null>(null);

async function open() {
  const answer = await read.run({ reason: reason.value.trim() });
  if (answer) record.value = answer;
}

const entityName = (id: string) => choices.data?.legalEntities.find(entity => entity.id === id)?.name ?? t('huvela.people.identity_lifecycle.merge.unknown_entity');
function periodOf(relationship: RetainedRelationship): string {
  if (!relationship.start) return '';
  return relationship.end
    ? t('huvela.people.identity_lifecycle.merge.period_ended', { start: format.date(relationship.start), end: format.date(relationship.end) })
    : t('huvela.people.identity_lifecycle.merge.period_open', { start: format.date(relationship.start) });
}
</script>

<template>
  <ImansPage
    id="huvela-people-retained"
    width="semi"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-archive"
        :title="t('huvela.people.identity_lifecycle.retained.title')"
        :description="t('huvela.people.identity_lifecycle.retained.description')"
      />
    </template>
    <div class="flex flex-col gap-6">
      <UCard v-if="!record">
        <form
          class="flex flex-col gap-4"
          @submit.prevent="open"
        >
          <UFormField
            :label="t('huvela.people.identity_lifecycle.retained.reason')"
            :description="t('huvela.people.identity_lifecycle.retained.reason_help')"
            required
          >
            <UTextarea
              v-model="reason"
              :rows="3"
              class="w-full"
            />
          </UFormField>
          <ImansFormError :message="read.message" />
          <div>
            <UButton
              type="submit"
              :label="t('huvela.people.identity_lifecycle.retained.open')"
              icon="i-lucide-lock-open"
              :disabled="reason.trim() === ''"
              :loading="read.pending"
            />
          </div>
        </form>
      </UCard>
      <template v-else>
        <section class="flex flex-col gap-3">
          <ImansSectionHeader
            :title="record.person.displayName ?? t('huvela.people.identity_lifecycle.retained.no_name')"
            :description="t('huvela.people.identity_lifecycle.retained.logged')"
          />
          <dl class="flex flex-col">
            <div class="flex flex-col gap-1 border-b border-default py-3">
              <dt class="text-sm text-muted">
                {{ t('huvela.people.identity_lifecycle.merge.person_code') }}
              </dt>
              <dd class="text-highlighted tabular-nums">
                {{ record.person.personCode ?? t('huvela.people.identity_lifecycle.merge.none') }}
              </dd>
            </div>
            <div
              v-if="record.stage.lastDay"
              class="flex flex-col gap-1 border-b border-default py-3"
            >
              <dt class="text-sm text-muted">
                {{ t('huvela.people.identity_lifecycle.retained.last_day') }}
              </dt>
              <dd class="text-highlighted">
                {{ format.date(record.stage.lastDay) }}
              </dd>
            </div>
          </dl>
        </section>
        <section class="flex flex-col gap-3">
          <ImansSectionHeader :title="t('huvela.people.identity_lifecycle.merge.relationships')" />
          <ul class="flex flex-col">
            <li
              v-for="relationship in record.relationships"
              :key="relationship.id"
              class="flex min-h-16 flex-col justify-center border-b border-default py-3 last:border-b-0"
            >
              <span class="font-medium text-highlighted">{{ entityName(relationship.legalEntityId) }}</span>
              <span class="text-sm text-muted">
                <template v-if="relationship.kind">{{ t(`huvela.people.relationships_core.kinds.${relationship.kind}`) }} · </template>{{ periodOf(relationship) }}
                <template v-if="relationship.registrationNumber"> · {{ t('huvela.people.identity_lifecycle.retained.number', { number: relationship.registrationNumber }) }}</template>
              </span>
            </li>
          </ul>
        </section>
      </template>
    </div>
  </ImansPage>
</template>
