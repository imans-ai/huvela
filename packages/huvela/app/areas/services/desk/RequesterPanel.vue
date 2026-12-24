<script setup lang="ts">
/**
 * The requester panel beside a request in the Desk lens: the person and, only when the agent's
 * Grant covers them for employment, the relationship the request was made under (kind, Registration
 * Number, Legal Entity, Establishment, Job, manager, away today); their other requests the agent
 * could open; and the rows other areas let an agent see. What the Grant does not cover is a stated
 * absence, never a guess. One column; it sits in the request's facts column.
 */
import { HuvelaRegion } from '../../../kernel/screens';
import { ServiceBulletins, serviceText } from '../offer';
import { deskServiceName, deskStateColor, localDate } from '../requests/labels';
import { useRequesterPanel } from './worklist-queries';
import ContactPreferenceForm from './ContactPreferenceForm.vue';

const props = defineProps<{ requestId: string }>();

const { t, locale } = useI18n();
const panel = useRequesterPanel(() => props.requestId);
const KEY = 'huvela.services.worklist.panel';
const translate = (key: string, params?: Record<string, unknown>) => (params ? t(key, params) : t(key));
</script>

<template>
  <section
    class="flex flex-col gap-3"
    :aria-label="t(`${KEY}.title`)"
  >
    <ImansSectionHeader :title="t(`${KEY}.title`)" />
    <HuvelaRegion :query="panel">
      <template #default="{ data }">
        <ServiceBulletins :bulletins="data.bulletins" />
        <ContactPreferenceForm
          v-if="data.employment"
          :request-id="requestId"
          :preference="data.contactPreference"
          @saved="panel.refresh()"
        />
        <dl class="flex flex-col gap-3 text-sm">
          <div>
            <dt class="text-muted">
              {{ t(`${KEY}.person`) }}
            </dt>
            <dd class="flex flex-wrap items-center gap-2 text-highlighted">
              {{ data.name }}
              <UBadge
                v-if="data.employment?.away"
                color="neutral"
                variant="outline"
                icon="i-lucide-plane"
                :label="t(`${KEY}.away`)"
              />
            </dd>
          </div>
          <template v-if="data.employment">
            <div>
              <dt class="text-muted">
                {{ t(`${KEY}.relationship`) }}
              </dt>
              <dd>
                {{ data.employment.legalEntityName }}<template v-if="data.employment.registrationNumber">
                  · {{ t(`${KEY}.registration`, { number: data.employment.registrationNumber }) }}
                </template>
              </dd>
            </div>
            <div>
              <dt class="text-muted">
                {{ t(`${KEY}.establishment`) }}
              </dt>
              <dd>{{ data.employment.establishmentName ?? '—' }}</dd>
            </div>
            <div>
              <dt class="text-muted">
                {{ t(`${KEY}.job`) }}
              </dt>
              <dd>{{ data.employment.jobTitle ?? '—' }}</dd>
            </div>
            <div>
              <dt class="text-muted">
                {{ t(`${KEY}.manager`) }}
              </dt>
              <dd>{{ data.employment.managerName ?? '—' }}</dd>
            </div>
          </template>
          <p
            v-else
            class="text-muted"
          >
            {{ t(`${KEY}.not_covered`) }}
          </p>
        </dl>
        <div class="mt-4 flex flex-col gap-2">
          <h3 class="text-sm font-medium text-highlighted">
            {{ t(`${KEY}.other_requests`) }}
          </h3>
          <ul
            v-if="data.requests.length > 0"
            role="list"
            class="flex flex-col divide-y divide-default"
          >
            <li
              v-for="item in data.requests"
              :key="item.id"
            >
              <NuxtLink
                :to="`/huvela/services/requests/${item.id}`"
                class="flex min-h-12 flex-col gap-1 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <span class="font-medium text-highlighted">{{ deskServiceName(item.labels, locale, t) }}</span>
                <span class="flex flex-wrap items-center gap-2 text-muted">
                  {{ item.protocol }} · {{ item.deskName }} · {{ localDate(item.submittedAt, locale) }}
                  <UBadge
                    :color="deskStateColor(item.state)"
                    variant="subtle"
                    :label="t(`huvela.services.requests.desk_states.${item.state}`)"
                  />
                </span>
              </NuxtLink>
            </li>
          </ul>
          <p
            v-else
            class="text-sm text-muted"
          >
            {{ t(`${KEY}.no_other_requests`) }}
          </p>
        </div>
        <div
          v-for="source in data.sources"
          :key="source.sourceId"
          class="mt-4 flex flex-col gap-2"
        >
          <h3 class="text-sm font-medium text-highlighted">
            {{ t(source.labelKey) }}
          </h3>
          <ul
            role="list"
            class="flex flex-col gap-1 text-sm"
          >
            <li
              v-for="row in source.rows"
              :key="row.id"
            >
              <NuxtLink
                :to="row.to"
                class="text-highlighted hover:underline"
              >
                {{ serviceText(row.title, translate) }}<template v-if="row.reference">
                  · {{ row.reference }}
                </template>
              </NuxtLink>
            </li>
          </ul>
        </div>
      </template>
    </HuvelaRegion>
  </section>
</template>
