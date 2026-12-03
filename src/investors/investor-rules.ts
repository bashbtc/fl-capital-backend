import { createHash, randomInt } from 'node:crypto';
import { InvestorError } from './investors.errors.js';
import { INVESTOR_QUESTIONS } from './investor-template-data.js';
import type { InvestorQuestion } from './investors.types.js';
export const INVESTOR_TEMPLATE_VERSION = 'fortlite-investor-2026-12-03-v2';
export const QUESTIONNAIRE_HASH = createHash('sha256')
  .update(JSON.stringify(INVESTOR_QUESTIONS))
  .digest('hex');
export function selectInvestorQuestions(
  questions: readonly InvestorQuestion[] = INVESTOR_QUESTIONS,
  choose: (max: number) => number = randomInt,
): InvestorQuestion[] {
  if (
    questions.length !== 40 ||
    new Set(questions.map((q) => q.id)).size !== 40 ||
    questions.some(
      (q) =>
        !Number.isInteger(q.block) ||
        q.block < 1 ||
        q.block > 8 ||
        !q.text.trim(),
    )
  )
    throw new Error('Invalid investor question catalogue');
  return Array.from({ length: 8 }, (_, index) => {
    const block = questions.filter((q) => q.block === index + 1);
    if (block.length !== 5) throw new Error('Invalid investor question block');
    const question = block[choose(block.length)];
    if (!question) throw new Error('Invalid random question selection');
    return { ...question };
  });
}
export function moscowDate(date: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Moscow',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}
export function calendarTurnover(date = new Date()) {
  const year = Number(moscowDate(date).slice(0, 4));
  return {
    year,
    periodStart: `${year}-01-01`,
    periodEndExclusive: `${year + 1}-01-01`,
    timeZone: 'Europe/Moscow',
    amount: '0',
    currency: 'RUB',
    calculated: false as const,
  };
}
export function assertInvestorDate(
  isQualified: boolean,
  date: string | undefined,
  now = new Date(),
): string | null {
  if (!isQualified) {
    if (date !== undefined) throw new InvestorError('investor_date_invalid');
    return null;
  }
  if (
    !date ||
    !/^\d{4}-\d{2}-\d{2}$/u.test(date) ||
    Number(date.slice(0, 4)) < 1 ||
    !Number.isFinite(Date.parse(date)) ||
    new Date(date).toISOString().slice(0, 10) !== date ||
    date > moscowDate(now)
  )
    throw new InvestorError('investor_date_invalid');
  return date;
}
export function investorRequestHash(input: object): string {
  return createHash('sha256').update(JSON.stringify(input)).digest('hex');
}
