import { defineHomeCard } from '../../../kernel/screens';
import ArticlesReviewCard from './ArticlesReviewCard.vue';

export const homeCards = [defineHomeCard({ id: 'services.articles-review', component: ArticlesReviewCard })];
export { default as ArticleLinks } from './ArticleLinks.vue';
export { default as ArticleReader } from './ArticleReader.vue';
export { default as ArticleManagement } from './ArticleManagement.vue';
export { default as ArticleEditor } from './ArticleEditor.vue';
export { useManage as useManageArticles } from './queries';
