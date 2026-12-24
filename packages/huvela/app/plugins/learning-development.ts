import { defineComponent, h } from 'vue';
import { DevelopmentLearningPicker } from '../areas/learning';
import { registerDevelopmentPicker } from '../areas/performance';

export default defineNuxtPlugin(() => {
  registerDevelopmentPicker({ id: 'learning.course_picker', component: DevelopmentLearningPicker });
  registerDevelopmentPicker({ id: 'learning.certification_picker', component: defineComponent({
    setup: () => () => h(DevelopmentLearningPicker, { kind: 'certifications' }),
  }) });
});
