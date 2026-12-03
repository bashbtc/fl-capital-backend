import { INVESTOR_QUESTIONS } from './investor-template-data.js';
import {
  assertInvestorDate,
  calendarTurnover,
  investorRequestHash,
  moscowDate,
  selectInvestorQuestions,
} from './investor-rules.js';
describe('investor rules', () => {
  it('selects one verbatim question per block with stable source IDs', () => {
    const first = selectInvestorQuestions(INVESTOR_QUESTIONS, () => 0),
      last = selectInvestorQuestions(INVESTOR_QUESTIONS, () => 4);
    expect(first).toHaveLength(8);
    expect(first.map((q) => q.block)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(first.every((q) => q.id.endsWith('q1'))).toBe(true);
    expect(last.every((q) => q.id.endsWith('q5'))).toBe(true);
    expect(
      first.every((q) =>
        INVESTOR_QUESTIONS.some(
          (source) => source.id === q.id && source.text === q.text,
        ),
      ),
    ).toBe(true);
  });
  it('has no retry history or daily limit, and may choose the same questions again', () => {
    expect(selectInvestorQuestions(INVESTOR_QUESTIONS, () => 0)).toEqual(
      selectInvestorQuestions(INVESTOR_QUESTIONS, () => 0),
    );
  });
  it('rejects a damaged catalogue and an invalid random choice', () => {
    expect(() => selectInvestorQuestions([])).toThrow('catalogue');
    expect(() =>
      selectInvestorQuestions(
        INVESTOR_QUESTIONS.map((q, i) => ({
          ...q,
          id: i === 0 ? 'b1-q2' : q.id,
        })),
      ),
    ).toThrow('catalogue');
    expect(() =>
      selectInvestorQuestions(
        INVESTOR_QUESTIONS.map((q, i) => ({
          ...q,
          block: i === 0 ? 2 : q.block,
        })),
      ),
    ).toThrow('block');
    expect(() => selectInvestorQuestions(INVESTOR_QUESTIONS, () => 5)).toThrow(
      'selection',
    );
    expect(() =>
      selectInvestorQuestions(
        INVESTOR_QUESTIONS.map((q) => ({ ...q, text: ' ' })),
      ),
    ).toThrow('catalogue');
  });
  it('uses the Moscow calendar boundary without clearing qualifications', () => {
    expect(calendarTurnover(new Date('2026-12-31T20:59:59Z'))).toMatchObject({
      year: 2026,
      amount: '0',
      calculated: false,
      periodStart: '2026-01-01',
      periodEndExclusive: '2027-01-01',
    });
    expect(calendarTurnover(new Date('2026-12-31T21:00:00Z'))).toMatchObject({
      year: 2027,
      periodStart: '2027-01-01',
      periodEndExclusive: '2028-01-01',
    });
    expect(moscowDate(new Date('2026-12-31T21:00:00Z'))).toBe('2027-01-01');
  });
  it('keeps a negative manual decision explicit and validates a positive business date', () => {
    const now = new Date('2026-12-03T12:00:00Z');
    expect(assertInvestorDate(false, undefined, now)).toBeNull();
    expect(assertInvestorDate(true, '2024-02-29', now)).toBe('2024-02-29');
    for (const date of [
      undefined,
      '2025-02-29',
      '0000-01-01',
      '2026-12-04',
      '03.12.2026',
      '2026-12-03T00:00:00Z',
    ])
      expect(() => assertInvestorDate(true, date, now)).toThrow();
    expect(() => assertInvestorDate(false, '2026-12-03', now)).toThrow();
  });
  it('hashes command inputs deterministically and distinguishes changes', () => {
    expect(investorRequestHash({ isQualified: false })).toBe(
      investorRequestHash({ isQualified: false }),
    );
    expect(investorRequestHash({ isQualified: false })).not.toBe(
      investorRequestHash({ isQualified: true }),
    );
  });
});
