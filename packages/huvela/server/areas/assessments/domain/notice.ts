/**
 * The notice a Person accepts before taking an assessment: what it is and is not, who can see the
 * result, how long it is kept, and that declining changes nothing. Accepting it is recorded on the
 * Application with the hash of exactly the text shown (`noticeHash`). The text is fixed per locale,
 * so the hash identifies what was read.
 */
import type { LocalizedText } from '../schema';

export const NOTICE_VERSION = 1;

export interface NoticeFacts {
  readonly instrumentName: LocalizedText;
  readonly validityMonths: number;
  /** A supervised Application: the professional who applies it also sees the result. */
  readonly supervised: boolean;
}

type Paragraphs = (facts: { readonly name: string; readonly months: number; readonly supervised: boolean }) => readonly string[];

const TEXTS: Readonly<Record<string, Paragraphs>> = {
  'en': ({ name, months, supervised }) => [
    `${name} is a self-description for your own development. It is voluntary.`,
    'It describes how you see yourself on the day you answer. It is not a diagnosis, says nothing about how well you do your job and must not be used to decide hiring, promotion, pay or dismissal.',
    supervised
      ? 'Only you and the professional who applies it see your result, unless you share it with someone, for a time you choose. You can revoke a share and delete your result at any time.'
      : 'Only you see your result, unless you share it with someone, for a time you choose. You can revoke a share and delete your result at any time.',
    `Your result is kept until you delete it, is labelled as old after ${months} months, and is deleted 90 days after your employment ends.`,
    'Declining or not answering changes nothing, and nobody is told.',
  ],
  'pt-br': ({ name, months, supervised }) => [
    `${name} é uma autodescrição para o seu desenvolvimento. É voluntária.`,
    'Ela descreve como você se vê no dia em que responde. Não é um diagnóstico, não diz nada sobre como você faz o seu trabalho e não pode ser usada para decidir contratação, promoção, salário ou desligamento.',
    supervised
      ? 'Só você e o profissional que a aplica veem o seu resultado, a não ser que você o compartilhe com alguém, pelo tempo que escolher. Você pode revogar um compartilhamento e excluir o seu resultado a qualquer momento.'
      : 'Só você vê o seu resultado, a não ser que você o compartilhe com alguém, pelo tempo que escolher. Você pode revogar um compartilhamento e excluir o seu resultado a qualquer momento.',
    `O seu resultado fica guardado até você excluí-lo, passa a ser marcado como antigo depois de ${months} meses e é excluído 90 dias após o fim do seu vínculo.`,
    'Recusar ou não responder não muda nada, e ninguém é avisado.',
  ],
  'es': ({ name, months, supervised }) => [
    `${name} es una autodescripción para tu propio desarrollo. Es voluntaria.`,
    'Describe cómo te ves el día en que respondes. No es un diagnóstico, no dice nada sobre cómo haces tu trabajo y no puede usarse para decidir contratación, promoción, salario o despido.',
    supervised
      ? 'Solo tú y el profesional que la aplica ven tu resultado, a menos que lo compartas con alguien, por el tiempo que elijas. Puedes revocar un acceso compartido y eliminar tu resultado en cualquier momento.'
      : 'Solo tú ves tu resultado, a menos que lo compartas con alguien, por el tiempo que elijas. Puedes revocar un acceso compartido y eliminar tu resultado en cualquier momento.',
    `Tu resultado se guarda hasta que lo elimines, se marca como antiguo después de ${months} meses y se elimina 90 días después de que termine tu relación laboral.`,
    'Rechazar o no responder no cambia nada, y nadie recibe aviso.',
  ],
};

/** The notice's paragraphs in a locale (English where the locale has no text). */
export function noticeParagraphs(locale: string, facts: NoticeFacts): readonly string[] {
  const write = TEXTS[locale] ?? TEXTS.en!;
  const name = facts.instrumentName[locale] ?? facts.instrumentName.en ?? Object.values(facts.instrumentName)[0] ?? '';
  return write({ name, months: facts.validityMonths, supervised: facts.supervised });
}

/** What is hashed: the version, the locale and the paragraphs, as one canonical string. */
export const noticeCanonical = (locale: string, paragraphs: readonly string[]): string => JSON.stringify({ version: NOTICE_VERSION, locale, paragraphs });
