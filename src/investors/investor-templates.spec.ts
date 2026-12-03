import {
  renderInvestorForm,
  INVESTOR_FORM_HASH,
} from './investor-templates.js';
import { selectInvestorQuestions } from './investor-rules.js';
import { INVESTOR_QUESTIONS } from './investor-template-data.js';
import {
  INVESTOR_DOCUMENT_KINDS,
  type InvestorSnapshot,
} from './investors.types.js';
export function investorTestSnapshot(): InvestorSnapshot {
  return {
    version: 1,
    customerId: 7,
    customerVersion: 1,
    personVersion: 1,
    personId: 8,
    identityId: 9,
    fullName: 'Тестовый Иван Иванович',
    inn: '123456789012',
    phone: '+79001234567',
    email: 'investor@example.com',
    identity: {
      birthDate: '1990-01-02',
      citizenship: 'Россия',
      address: 'Тестовый адрес, дом 5',
      series: '4500',
      number: '123456',
      issuedAt: '2010-01-02',
      issuedBy: 'Тестовый орган',
      issuingCountry: 'Россия',
    },
    employeeName: 'Администраторов Админ Админович',
    generatedAt: '2026-12-03T23:30:00.000Z',
    questions: selectInvestorQuestions(INVESTOR_QUESTIONS, () => 0),
    wasQualified: false,
    qualificationDate: null,
  };
}
describe('investor print templates', () => {
  it.each(INVESTOR_DOCUMENT_KINDS)(
    'fills the %s source form without an added technical cover sheet',
    (kind) => {
      const snapshot = investorTestSnapshot(),
        html = renderInvestorForm(kind, snapshot);
      const expected =
        kind === 'annual_notice'
          ? ['ЕЖЕГОДНОЕ ИНФОРМАЦИОННОЕ СООБЩЕНИЕ']
          : [snapshot.fullName];
      for (const value of expected) expect(html).toContain(value);
      expect(html).toContain('@page{size:A4');
      expect(html).not.toContain('INV-');
      expect(html).not.toContain('Клиент №');
      expect(html).not.toContain('Документ №');
      if (kind !== 'questionnaire')
        expect(html).not.toContain('class="summary"');
      expect(html).not.toContain('<script');
      expect(html).not.toContain('src="http');

      expect(INVESTOR_FORM_HASH).toMatch(/^[0-9a-f]{64}$/u);
    },
  );
  it('prints eight preserved questions and handwriting space, without answer options or scores', () => {
    const snapshot = investorTestSnapshot(),
      html = renderInvestorForm('questionnaire', snapshot);
    expect(html.match(/class="question"/gu)).toHaveLength(8);
    expect(html.match(/Ответ: _/gu)).toHaveLength(8);
    for (const q of snapshot.questions) expect(html).toContain(q.text);
  });
  it('keeps only the requested personal fields and Moscow generation time in the questionnaire header', () => {
    const snapshot = investorTestSnapshot();
    const html = renderInvestorForm(
      'questionnaire',
      snapshot,
      '2026-12-04T01:02:03.000Z',
    );
    const header = html.match(
      /<section class="summary">(.*?)<\/section>/u,
    )![1]!;
    for (const value of [
      snapshot.fullName,
      snapshot.inn,
      '4500 123456',
      snapshot.phone,
      '04.12.2026',
      '04:02:03',
    ])
      expect(header).toContain(value);
    for (const value of [
      snapshot.identity.address,
      snapshot.email,
      snapshot.employeeName,
      'Клиент №',
      'Документ №',
      'Email:',
      'Сотрудник:',
    ])
      expect(header).not.toContain(value);
  });
  it('fills the application personal data in its original paragraphs and table', () => {
    const snapshot = investorTestSnapshot();
    const html = renderInvestorForm('testing_application', snapshot);
    expect(html).toContain('<p>от Тестовый Иван Иванович</p>');
    expect(html).toContain(
      'паспорт: 4500 123456, выдан Тестовый орган 02.01.2010',
    );
    expect(html).toContain(snapshot.identity.address);
    expect(html).toContain(snapshot.phone);
    expect(html).toContain(snapshot.email);
    expect(html).toContain(snapshot.employeeName);
  });
  it('keeps the decision number, date, score and signatures as original blanks', () => {
    const html = renderInvestorForm('testing_decision', investorTestSnapshot());
    expect(html).toContain('_____ из 8');
    expect(html).toContain('______________ / ______________ /');
    expect(html).toContain('№ _________ от «___» ____________ 20___ г.');
    expect(html).not.toContain('04.12.2026');
    expect(html).toContain('<td>Тестовый Иван Иванович</td>');
    expect(html).toContain('<td>4500 123456</td>');
  });
  it('preserves long Cyrillic identity values with print-safe wrapping', () => {
    const snapshot = investorTestSnapshot();
    snapshot.fullName = 'Оченьдлиннаяфамилия'.repeat(8);
    snapshot.identity.address = 'Длинный синтетический адрес '.repeat(30);
    const html = renderInvestorForm('testing_application', snapshot);
    expect(html).toContain(snapshot.fullName);
    expect(html).toContain(snapshot.identity.address);
    expect(html).toContain('overflow-wrap:anywhere');
    expect(html).toContain('@page{size:A4');
  });
  it('escapes personal fields and preserves explicit previous qualification data', () => {
    const s = investorTestSnapshot();
    s.fullName = '<script>alert(1)</script>';
    s.identity.address = 'a & b';
    s.wasQualified = true;
    s.qualificationDate = '2026-12-01';
    const html = renderInvestorForm('testing_application', s);
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('a &amp; b');
    expect(html).not.toContain('<script>');
    expect(html).toContain('01.12.2026');
  });
});
