import { useHuvelaQuery } from '../../kernel/screens';

interface SessionWork {
  id: string;
  title: string;
  endsAt: string;
  zone: string;
  total: number;
}

interface CertificateWork {
  id: string;
  title: string;
  person: string;
  completedOn: string;
  total: number;
}

export function useLearningWorklists() {
  return useHuvelaQuery<{ toSeal: SessionWork[]; waiting: SessionWork[]; signatures: CertificateWork[] }>('/api/huvela/ui/learning/worklists', {
    isEmpty: rows => !rows.toSeal.length && !rows.waiting.length && !rows.signatures.length,
  });
}
