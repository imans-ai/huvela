/**
 * The `nav` module's own Home cards. Their server halves are in `server/kernel/nav`.
 */
import { defineHomeCard } from '../screens';
import ForYouCard from './ForYouCard.vue';
import SearchCard from './SearchCard.vue';
import WelcomeCard from './WelcomeCard.vue';

/** What the server sends the welcome card (`nav.welcome`). */
export interface WelcomeData {
  /** The Organization's name, or the demo group's on a demonstration Organization. */
  readonly name: string;
  readonly viewerName: string | null;
  /** A demonstration Organization: every person and company is fictional. */
  readonly demo: boolean;
}

export const navHomeCards = [
  defineHomeCard({ id: 'nav.welcome', component: WelcomeCard, width: 'full' }),
  defineHomeCard({ id: 'nav.search', component: SearchCard }),
  defineHomeCard({ id: 'nav.for-you-now', component: ForYouCard }),
];
