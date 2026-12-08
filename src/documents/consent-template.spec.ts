import {
  CONSENT_TEMPLATE,
  renderConsent,
  type ConsentSnapshot,
} from './consent-template.js';

function snapshot(): ConsentSnapshot {
  return {
    personName: 'Иванов Иван Иванович',
    companyName: null,
    customerType: 'individual',
    customerInn: '012345678901',
    email: 'customer@example.com',
    phone: '+79001234567',
    position: null,
    authority: null,
    generatedYear: 2026,
    identity: {
      documentTypeId: 1,
      birthDate: '1990-01-01',
      citizenship: 'РФ',
      address: 'Уфа, ул. Ленина, 1',
      series: '8000',
      number: '123456',
      issuedAt: '2020-02-03',
      issuedBy: 'МВД России',
      issuingCountry: 'РФ',
      departmentCode: '020-001',
    },
  };
}
describe('contract consent template', () => {
  it.each(['individual', 'self_employed'] as const)(
    'renders the extracted six clauses with immutable personal and passport details for %s',
    (customerType) => {
      const data = snapshot();
      data.customerType = customerType;
      const html = renderConsent(CONSENT_TEMPLATE.version, data);
      for (const text of [
        'Иванов Иван Иванович',
        '8000 № 123456',
        'МВД России, 03.02.2020',
        '020-001',
        'Уфа, ул. Ленина, 1',
        'customer@example.com',
        '+79001234567',
        '<strong>ИНН клиента:</strong> 012345678901',
        'ИНН 0274403756',
        'г. Уфа, «__» ________ 2026 г.',
        'ООО «ФОРТЛАЙТ КАПИТАЛ»',
        '1260200021597',
        'info@fortlitecapital.ru',
        '1. Цели обработки:',
        '6. Заверения:',
        'я — Покупатель',
        'Подпись:',
        '@page{size:A4',
      ])
        expect(html).toContain(text);
      expect(html).not.toContain('{{');
      expect(html).not.toContain('ВРЕМЕННЫЙ');
      expect(html).not.toContain('УВЕДОМЛЕНИЕ О РИСКАХ');
      expect(CONSENT_TEMPLATE.hash).toMatch(/^[a-f0-9]{64}$/u);
      expect(CONSENT_TEMPLATE.placeholder).toBe(false);
    },
  );
  it.each(['company', 'entrepreneur'] as const)(
    'uses the business consent for %s and preserves the named signatory',
    (customerType) => {
      const data = Object.assign(snapshot(), {
        customerType,
        companyName: customerType === 'company' ? 'ООО Покупатель' : null,
        customerInn: customerType === 'company' ? '0123456789' : '012345678901',
        position: 'Директор',
        authority: 'Устав',
      });
      const html = renderConsent(CONSENT_TEMPLATE.version, data);
      expect(html).toContain('юридическое лицо / ИП');
      expect(html).toContain('должность: Директор');
      expect(html).toContain('действующий на основании: Устав');
      expect(html).toContain(data.personName);
      expect(html).toContain(
        `<strong>ИНН клиента:</strong> ${data.customerInn}`,
      );
      expect(html).not.toContain('я — Покупатель');
    },
  );
  it('escapes every substituted field including signature, contact and company values', () => {
    const data = snapshot();
    data.customerType = 'company';
    data.personName =
      data.companyName =
      data.customerInn =
      data.email =
      data.phone =
      data.position =
      data.authority =
        '<script>alert("x")</script>';
    for (const field of [
      'series',
      'number',
      'issuedBy',
      'departmentCode',
      'address',
    ] as const)
      data.identity[field] = '<img src=x onerror=alert(1)>';
    const html = renderConsent(CONSENT_TEMPLATE.version, data);
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('&lt;img');
  });
  it('leaves unavailable optional passport fields blank for handwritten completion', () => {
    const data = snapshot();
    delete data.identity.series;
    delete data.identity.departmentCode;
    const html = renderConsent(CONSENT_TEMPLATE.version, data);
    expect(html).toContain('серия ________');
    expect(html).toContain('код подразделения ________');
    expect(html).not.toContain('undefined');
  });
  it('preserves historical drafts and rejects unknown versions or incomplete new snapshots', () => {
    const data = snapshot();
    const legacy = {
      personName: data.personName,
      companyName: null,
      identity: data.identity,
    };
    expect(renderConsent('placeholder-2026-11-22-v1', legacy)).toContain(
      'ВРЕМЕННЫЙ ШАБЛОН',
    );
    const { customerInn, ...v1 } = data;
    const v1Html = renderConsent('fortlite-consent-2026-11-24-v1', v1);
    expect(v1Html).toContain(data.personName);
    expect(v1Html).not.toContain(customerInn);
    expect(v1Html).not.toContain('ИНН клиента');
    expect(() => renderConsent(CONSENT_TEMPLATE.version, v1)).toThrow(
      'Unsupported consent',
    );
    expect(() => renderConsent('unknown', data)).toThrow('Unsupported consent');
    expect(() => renderConsent(CONSENT_TEMPLATE.version, legacy)).toThrow(
      'Unsupported consent',
    );
  });
});
