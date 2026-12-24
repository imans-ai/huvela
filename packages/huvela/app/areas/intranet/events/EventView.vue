<script setup lang="ts">
import { computed, ref } from 'vue';
import { imansSanitizeRichText } from '@imans/shell/app/utils/richText';
import { HuvelaRegion, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';
import EventForm from './EventForm.vue';
import { type EventDetail, endpoint } from './model';

const props = defineProps<{ id: string }>();
const { t, locale } = useI18n();
const key = 'huvela.intranet.events.';
const url = computed(() => `${endpoint}/${props.id}`);
const query = useHuvelaQuery<EventDetail>(() => url.value);
const editor = ref(false);
const postponing = ref(false);
const confirming = ref(false);
const noPhoto = ref<boolean | null>(null);
const rsvp = useHuvelaCommand<{ response: 'going' | 'not_going'; prefersNoPhoto: boolean }, unknown>('POST', () => `${url.value}/respond`);
const action = useHuvelaCommand<Record<string, never>, unknown>('POST', () => `${url.value}/${confirming.value ? 'cancel' : 'held'}`);
const label = (date: string, zone?: string) => new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeStyle: 'short', timeZone: zone }).format(new Date(date));
const civil = (date: string) => new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(`${date}T12:00:00Z`));
const lastDay = (date: string) => new Date(Date.parse(`${date}T12:00:00Z`) - 86400000).toISOString().slice(0, 10);

async function respond(response: 'going' | 'not_going', item: EventDetail) {
  if (await rsvp.run({ response, prefersNoPhoto: noPhoto.value ?? item.myPhotoPreference })) {
    noPhoto.value = null;
    await query.refresh();
  }
}
async function change(item: EventDetail) {
  if (await action.run({}, { expectedVersion: item.version })) {
    confirming.value = false;
    await query.refresh();
  }
}
</script>

<template>
  <HuvelaRegion :query="query">
    <template #default="{ data: item }">
      <article class="flex flex-col gap-4">
        <div class="flex flex-wrap items-center gap-2">
          <h2 class="text-xl font-semibold">
            {{ item.title }}
          </h2>
          <UBadge
            :label="t(`${key}status.${item.status}`)"
            color="neutral"
            variant="outline"
          />
        </div>
        <p v-if="item.allDay">
          {{ civil(item.from) }} — {{ civil(lastDay(item.to)) }} · {{ t(`${key}all_day`) }}
        </p>
        <template v-else>
          <p>{{ label(item.startsAt, item.zone) }} — {{ label(item.endsAt, item.zone) }} · {{ item.zone }}</p>
          <p class="text-muted">
            {{ t(`${key}your_time`) }}: {{ label(item.startsAt) }} — {{ label(item.endsAt) }}
          </p>
        </template>
        <UBadge
          v-if="item.offHours"
          :label="t(`${key}off_hours`)"
          variant="subtle"
          color="warning"
          class="self-start"
        />
        <p v-if="item.place">
          {{ item.place }}
        </p>
        <UButton
          v-if="item.link"
          :to="item.link"
          target="_blank"
          rel="noopener noreferrer"
          variant="outline"
          :label="t(`${key}link`)"
          class="self-start"
        />
        <!-- eslint-disable-next-line vue/no-v-html -- same allow-list as the Publication editor -->
        <div
          class="prose max-w-none"
          v-html="imansSanitizeRichText(item.bodyHtml)"
        />
        <UButton
          :href="`${url}/calendar`"
          download="event.ics"
          variant="outline"
          icon="i-lucide-download"
          :label="t(`${key}download`)"
          class="self-start"
        />
        <template v-if="item.rsvp !== 'none'">
          <h3 class="font-semibold">
            {{ t(`${key}rsvp_label`) }}
          </h3>
          <p>{{ t(`${key}going_count`, { count: item.counts.going }) }} · {{ t(`${key}waiting_count`, { count: item.counts.waitlisted }) }}</p>
          <div
            v-if="item.capacity !== null"
            class="flex flex-col gap-1"
          >
            <UProgress
              :model-value="item.counts.going"
              :max="item.capacity"
              :aria-label="t(`${key}capacity`)"
            />
            <p>{{ t(`${key}capacity`) }}: {{ item.capacity }}</p>
          </div>
          <p v-if="item.myResponse">
            {{ t(`${key}response.${item.myResponse}`) }}
          </p>
          <p v-if="item.photographyNotice">
            {{ item.photographyNotice }}
          </p>
          <div
            v-if="item.canRespond"
            class="flex flex-col items-start gap-2"
          >
            <UCheckbox
              v-if="item.photographyNotice"
              :model-value="noPhoto ?? item.myPhotoPreference"
              :label="t(`${key}no_photo`)"
              @update:model-value="(value) => noPhoto = value === true"
            />
            <div class="flex flex-wrap gap-2">
              <UButton
                :loading="rsvp.pending"
                :label="t(`${key}response.going`)"
                @click="respond('going', item)"
              />
              <UButton
                :disabled="rsvp.pending"
                color="neutral"
                variant="outline"
                :label="t(`${key}response.not_going`)"
                @click="respond('not_going', item)"
              />
            </div>
            <ImansFormError
              v-if="rsvp.message"
              :message="rsvp.message"
            />
          </div>
          <ul
            v-if="item.responses?.length"
            class="divide-y divide-default"
          >
            <li
              v-for="response in item.responses"
              :key="response.personId"
              class="py-2"
            >
              {{ response.name ?? t(`${key}private_name`) }} · {{ t(`${key}response.${response.state}`) }}<template v-if="response.prefersNoPhoto">
                · {{ t(`${key}no_photo`) }}
              </template>
            </li>
          </ul>
        </template>
        <div
          v-if="item.canManage && (item.status === 'scheduled' || item.status === 'postponed')"
          class="flex flex-wrap gap-2"
        >
          <template v-if="Date.parse(item.startsAt) > Date.now()">
            <UButton
              variant="outline"
              :label="t(`${key}edit`)"
              @click="editor = true"
            />
            <UButton
              variant="outline"
              :label="t(`${key}postpone`)"
              @click="postponing = true"
            />
            <UButton
              color="error"
              variant="outline"
              :label="t(`${key}cancel`)"
              @click="confirming = true"
            />
          </template>
          <UButton
            v-else-if="Date.parse(item.endsAt) <= Date.now()"
            variant="outline"
            :loading="action.pending"
            :label="t(`${key}hold`)"
            @click="change(item)"
          />
        </div>
        <ImansFormError
          v-if="action.message && !confirming"
          :message="action.message"
        />
      </article>
      <EventForm
        v-model:open="editor"
        :detail="item"
        @saved="query.refresh()"
      />
      <EventForm
        v-model:open="postponing"
        :detail="item"
        postpone
        @saved="query.refresh()"
      />
      <UModal
        v-model:open="confirming"
        :title="t(`${key}cancel`)"
      >
        <template #body>
          <p>{{ t(`${key}cancel_prompt`) }}</p>
          <ImansFormError
            v-if="action.message"
            :message="action.message"
          />
        </template>
        <template #footer>
          <UButton
            color="neutral"
            variant="outline"
            :label="t(`${key}back`)"
            @click="confirming = false"
          />
          <UButton
            color="error"
            :loading="action.pending"
            :label="t(`${key}cancel`)"
            @click="change(item)"
          />
        </template>
      </UModal>
    </template>
  </HuvelaRegion>
</template>
