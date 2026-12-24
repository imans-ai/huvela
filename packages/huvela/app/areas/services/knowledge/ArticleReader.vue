<script setup lang="ts">
import { HuvelaRegion } from '../../../kernel/screens';
import { type ArticleDetail, KEY, useArticle, useArticleFeedback } from './queries';

const props = defineProps<{ articleKey: string }>();
const { t, locale, d } = useI18n();
const article = useArticle(() => ({ key: props.articleKey, locale: locale.value }));
const { feedback, answered } = useArticleFeedback();
const comment = ref('');
const feedbackVersion = ref('');
const answeredVersion = ref('');

async function respond(data: ArticleDetail, helpful: boolean) {
  if (await feedback.run({ key: data.key, locale: data.locale, versionId: data.versionId, helpful, comment: comment.value })) {
    feedbackVersion.value = data.versionId;
    comment.value = '';
  }
}

async function mark(data: ArticleDetail) {
  if (await answered.run({ key: data.key, locale: data.locale, versionId: data.versionId })) answeredVersion.value = data.versionId;
}
</script>

<template>
  <HuvelaRegion
    :query="article"
    :not-found="{ title: t(`${KEY}.unavailable`) }"
  >
    <template #default="{ data }">
      <div class="flex flex-col gap-6">
        <article class="flex flex-col gap-3">
          <h2
            :lang="data.locale"
            class="font-heading text-xl font-medium"
          >
            {{ data.title }}
          </h2>
          <p class="text-sm text-muted">
            {{ t(`${KEY}.reviewed_on`, { date: d(new Date(data.lastReviewedAt), 'short'), version: data.revision }) }}
          </p>
          <p
            v-if="data.fallback"
            class="text-sm text-muted"
          >
            {{ t(`${KEY}.fallback`, { locale: new Intl.DisplayNames([locale], { type: 'language' }).of(data.locale) ?? data.locale }) }}
          </p>
          <UAlert
            v-if="data.policyChangedAt"
            color="warning"
            variant="subtle"
            :description="t(`${KEY}.policy_changed`, { date: d(new Date(data.policyChangedAt), 'short') })"
          />
          <!-- The server emits only escaped text and the Article format's allowed tags and links. -->
          <!-- eslint-disable vue/no-v-html -->
          <div
            :lang="data.locale"
            class="space-y-3 break-words [&_a]:text-primary [&_a]:underline [&_h2]:font-semibold [&_h3]:font-medium [&_ol]:list-decimal [&_ol]:ps-5 [&_ul]:list-disc [&_ul]:ps-5"
            v-html="data.html"
          />
          <!-- eslint-enable vue/no-v-html -->
          <ul
            v-if="data.policyLinks.length"
            class="flex flex-col gap-2"
          >
            <li
              v-for="policy in data.policyLinks"
              :key="policy.href"
            >
              <UButton
                :to="policy.href"
                :label="policy.title ?? t(`${KEY}.policy`)"
                variant="outline"
                class="min-h-16"
              />
            </li>
          </ul>
        </article>
        <section class="flex flex-col gap-3 print:hidden">
          <UButton
            :label="t(`${KEY}.answered`)"
            :disabled="answeredVersion === data.versionId"
            :loading="answered.pending"
            class="min-h-16 @3xl:self-start"
            @click="mark(data)"
          />
          <p
            v-if="answeredVersion === data.versionId || feedbackVersion === data.versionId"
            role="status"
          >
            {{ t(`${KEY}.thanks`) }}
          </p>
          <template v-if="feedbackVersion !== data.versionId">
            <UFormField :label="t(`${KEY}.comment`)">
              <UTextarea
                v-model="comment"
                :maxlength="1000"
                class="w-full"
              />
            </UFormField>
            <p>{{ t(`${KEY}.helpful`) }}</p>
            <div class="flex flex-col gap-2 @3xl:flex-row">
              <UButton
                v-for="helpful in [true, false]"
                :key="String(helpful)"
                :label="t(`${KEY}.${helpful ? 'yes' : 'no'}`)"
                :disabled="feedback.pending"
                variant="outline"
                class="min-h-16 justify-center"
                @click="respond(data, helpful)"
              />
            </div>
          </template>
          <ImansFormError
            v-if="feedback.message || answered.message"
            :message="feedback.message ?? answered.message ?? ''"
          />
        </section>
      </div>
    </template>
  </HuvelaRegion>
</template>
