import { completion, type ActivityOutcome } from './completion';

export function scoreQuiz(questions: readonly { id: string; correct: string }[], answers: Readonly<Record<string, unknown>>, passMark: number) {
  const correct = questions.filter(question => answers[question.id] === question.correct).length;
  return { correct, total: questions.length, passMark, passed: correct * 100 >= passMark * questions.length };
}

export function onlineCompletion(
  activities: readonly { key: string; kind: string; required: boolean }[],
  results: Readonly<Record<string, ActivityOutcome | 'retry'>>,
) {
  if (activities.some(activity => activity.required && activity.kind === 'session_attendance')) return 'incomplete';
  const terminal = Object.fromEntries(Object.entries(results).filter((entry): entry is [string, ActivityOutcome] => entry[1] !== 'retry'));
  return completion(activities, terminal, { scheduled: 0, attended: 0, minimum: 0 });
}
