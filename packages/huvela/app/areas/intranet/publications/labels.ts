/**
 * How the intranet's screens name things: a Space (the Company Space by its translated name), the
 * byline of a person (initials for someone who left, "a colleague" under a Visibility
 * Restriction), a language. Pure; the components pass `t`.
 */
import type { PersonLabel } from './types';

type Translate = (key: string) => string;

export function spaceName(space: { readonly name: string; readonly builtIn: boolean }, t: Translate): string {
  if (space.name === 'Welcome Space') return t('huvela.intranet.welcome.title');
  return space.builtIn ? t('huvela.intranet.spaces.company_name') : space.name;
}

export function bylineName(byline: PersonLabel | null, t: Translate): string | null {
  if (!byline) return null;
  if (byline.standing === 'restricted' || byline.name === null) return t('huvela.intranet.publications.byline.colleague');
  return byline.name;
}

export function localeName(locale: string, t: Translate): string {
  return t(`huvela.intranet.publications.locales.${locale}`);
}
