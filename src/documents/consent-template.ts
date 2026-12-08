import { createHash } from 'node:crypto';
import type { CustomerIdentityInputDto } from '../customers/dto/customer-input.dto.js';
import type { CustomerType } from '../customers/customer.types.js';
import { escapeHtml } from '../customers/customer-rules.js';

export interface LegacyConsentSnapshot {
  personName: string;
  companyName: string | null;
  identity: Omit<CustomerIdentityInputDto, 'version'>;
}
export interface ContractConsentSnapshot extends LegacyConsentSnapshot {
  customerType: CustomerType;
  email: string;
  phone: string;
  position: string | null;
  authority: string | null;
  generatedYear: number;
}
export interface ConsentSnapshot extends ContractConsentSnapshot {
  customerInn: string;
}

// Extracted from the consent sections of the owner's two contract DOCX files
// in backend/templates. Keep a published version immutable; add a new one to edit it.
const contractConsent = {
  individual: [
    'Я, {{personName}} (паспорт: серия {{series}} № {{number}}, выдан {{issuedBy}}, {{issuedAt}}, код подразделения {{departmentCode}}, адрес регистрации: {{address}}, e-mail: {{email}}, тел.: {{phone}}), действуя свободно, своей волей и в своём интересе, в соответствии со ст. 9 Федерального закона от 27.07.2006 № 152-ФЗ «О персональных данных», даю ООО «ФОРТЛАЙТ КАПИТАЛ» (ОГРН 1260200021597, ИНН 0274403756, адрес: 450047, г. Уфа, ул. Бакалинская, д. 33/2) согласие на обработку моих персональных данных.',
    '1. Цели обработки: заключение, исполнение и прекращение договора купли-продажи цифровой валюты (я — Покупатель, Общество — Продавец); идентификация, установление выгодоприобретателя и бенефициарного владельца, подтверждение источника происхождения цифровой валюты и денежных средств, обязательные проверки по 115-ФЗ; исполнение обязанностей по законодательству РФ (включая налоговое и о цифровых валютах — 282-ФЗ); бухгалтерский и налоговый учёт, документооборот, разрешение споров, уведомления и претензии; противодействие коррупции, валютный контроль; защита прав и законных интересов Общества в суде.',
    '2. Перечень данных: ФИО; дата и место рождения; паспортные данные; адрес регистрации/места жительства; телефон и e-mail; ИНН, СНИЛС (при наличии); реквизиты банковского счёта; адреса-идентификаторы (кошельки) в блокчейн-сетях; статус резидент/нерезидент, гражданство; сведения о семейном положении, образовании, должности, месте работы (в объёме, необходимом для идентификации); иные сведения, необходимые для указанных целей.',
    '3. Действия: сбор, запись, систематизация, накопление, хранение, уточнение, извлечение, использование, передача (предоставление, доступ), блокирование, удаление, уничтожение, обезличивание — с использованием средств автоматизации и без них. Трансграничная передача — только в случаях, прямо предусмотренных законодательством РФ.',
    '4. Передача третьим лицам: банкам (для расчётов и проверки платежей); аудиторским, консалтинговым и юридическим организациям (для исполнения договора и защиты прав); уполномоченным органам (Росфинмониторинг, Банк России, ФНС, правоохранительные органы) — в случаях и объёме, предусмотренных законом; лицам, осуществляющим техническую поддержку информационных систем, — при обеспечении конфиденциальности.',
    '5. Срок и отзыв: согласие действует с момента подписания до достижения целей обработки либо до дня, следующего за днём отзыва. Отзыв — письменным заявлением по адресу Общества или на info@fortlitecapital.ru. После отзыва обработка прекращается и данные уничтожаются в срок не более 30 дней, кроме случаев, когда обработка должна быть продолжена по закону. Отзыв может повлечь невозможность исполнения обязательств по договору.',
    '6. Заверения: данные достоверны и полны, право на их предоставление имеется; ознакомлен с правами по ст. 14 152-ФЗ (информация, уточнение, блокирование, уничтожение, обжалование в Роскомнадзор или суд), с политикой Оператора; согласие дано добровольно, осознанно и в своём интересе.',
  ],
  business: [
    'Я, {{personName}} (ФИО уполномоченного представителя Покупателя — юридического лица / индивидуального предпринимателя) (паспорт: серия {{series}} № {{number}}, выдан {{issuedBy}}, {{issuedAt}}, код подразделения {{departmentCode}}, адрес регистрации: {{address}}, должность: {{position}}, действующий на основании: {{authority}}, e-mail: {{email}}, тел.: {{phone}}), действуя свободно, своей волей и в своём интересе, в соответствии со ст. 9 Федерального закона от 27.07.2006 № 152-ФЗ «О персональных данных», даю ООО «ФОРТЛАЙТ КАПИТАЛ» (ОГРН 1260200021597, ИНН 0274403756, адрес: 450047, г. Уфа, ул. Бакалинская, д. 33/2) согласие на обработку моих персональных данных, а также персональных данных представителей, работников и бенефициарных владельцев Покупателя, предоставленных Покупателем.',
    '1. Цели обработки: заключение, исполнение и прекращение договора купли-продажи цифровой валюты (Продавец — ООО «ФОРТЛАЙТ КАПИТАЛ», Покупатель — юридическое лицо / ИП, представителем которого является субъект персональных данных); идентификация Покупателя, установление выгодоприобретателя и бенефициарного владельца, подтверждение источника происхождения цифровой валюты и денежных средств, обязательные проверки по 115-ФЗ; исполнение обязанностей по законодательству РФ (включая налоговое и о цифровых валютах — 282-ФЗ); бухгалтерский и налоговый учёт, документооборот, разрешение споров, уведомления и претензии; противодействие коррупции, валютный контроль; защита прав и законных интересов Общества в суде.',
    '2. Перечень данных: ФИО; дата и место рождения; паспортные данные; адрес регистрации/места жительства; телефон и e-mail; ИНН, СНИЛС (при наличии); должность и основание полномочий представителя; реквизиты банковского счёта; адреса-идентификаторы (кошельки) в блокчейн-сетях; статус резидент/нерезидент, гражданство; сведения о бенефициарных владельцах (ФИО, гражданство, доля/степень контроля); иные сведения, необходимые для указанных целей.',
    '3. Действия: сбор, запись, систематизация, накопление, хранение, уточнение, извлечение, использование, передача (предоставление, доступ), блокирование, удаление, уничтожение, обезличивание — с использованием средств автоматизации и без них. Трансграничная передача — только в случаях, прямо предусмотренных законодательством РФ.',
    '4. Передача третьим лицам: банкам (для расчётов и проверки платежей); аудиторским, консалтинговым и юридическим организациям (для исполнения договора и защиты прав); уполномоченным органам (Росфинмониторинг, Банк России, ФНС, правоохранительные органы) — в случаях и объёме, предусмотренных законом; лицам, осуществляющим техническую поддержку информационных систем, — при обеспечении конфиденциальности.',
    '5. Срок и отзыв: согласие действует с момента подписания до достижения целей обработки либо до дня, следующего за днём отзыва. Отзыв — письменным заявлением по адресу Общества или на info@fortlitecapital.ru. После отзыва обработка прекращается и данные уничтожаются в срок не более 30 дней, кроме случаев, когда обработка должна быть продолжена по закону. Отзыв может повлечь невозможность исполнения обязательств по договору.',
    '6. Заверения: данные достоверны и полны, право на их предоставление имеется; ознакомлен с правами по ст. 14 152-ФЗ (информация, уточнение, блокирование, уничтожение, обжалование в Роскомнадзор или суд), с политикой Оператора; согласие дано добровольно, осознанно и в своём интересе.',
  ],
} as const;
const contractConsentV1 = 'fortlite-consent-2026-11-24-v1';
const customerInnLabel = 'ИНН клиента';
export const CONSENT_TEMPLATE = Object.freeze({
  version: 'fortlite-consent-2026-12-03-v2',
  hash: createHash('sha256')
    .update(JSON.stringify({ contractConsent, customerInnLabel }))
    .digest('hex'),
  placeholder: false,
});

const legacyText =
  'ВРЕМЕННЫЙ ШАБЛОН. Текст согласия подлежит утверждению. Подписанный экземпляр загружается сотрудником; электронная подпись автоматически не проверяется.';
const line = (label: string, value: string | number | undefined) =>
  `<p><strong>${escapeHtml(label)}:</strong> ${escapeHtml(String(value ?? ''))}</p>`;
function date(value: string): string {
  return value.split('-').reverse().join('.');
}

export function renderConsent(
  version: string,
  snapshot: LegacyConsentSnapshot | ContractConsentSnapshot | ConsentSnapshot,
): string {
  let content: string;
  if (version === 'placeholder-2026-11-22-v1') {
    // Historical drafts retain their original text and status.
    content = `<p>${escapeHtml(legacyText)}</p>${line('Версия', version)}${line('ФИО', snapshot.personName)}${snapshot.companyName ? line('Организация', snapshot.companyName) : ''}${line('Дата рождения', snapshot.identity.birthDate)}${line('Гражданство', snapshot.identity.citizenship)}${line('Адрес', snapshot.identity.address)}${line('Серия и номер', [snapshot.identity.series, snapshot.identity.number].filter(Boolean).join(' '))}${line('Дата выдачи', snapshot.identity.issuedAt)}${line('Кем выдан', snapshot.identity.issuedBy)}${line('Страна выдачи', snapshot.identity.issuingCountry)}<p>Дата: __________ Подпись: __________</p>`;
  } else if (
    (version === contractConsentV1 ||
      (version === CONSENT_TEMPLATE.version && 'customerInn' in snapshot)) &&
    'customerType' in snapshot
  ) {
    const { identity } = snapshot;
    const values: Record<string, string> = {
      personName: snapshot.personName,
      series: identity.series || '________',
      number: identity.number,
      issuedBy: identity.issuedBy,
      issuedAt: date(identity.issuedAt),
      departmentCode: identity.departmentCode || '________',
      address: identity.address,
      email: snapshot.email,
      phone: snapshot.phone,
      position: snapshot.position || '________________',
      authority: snapshot.authority || '________________',
    };
    const paragraphs =
      contractConsent[
        snapshot.customerType === 'company' ||
        snapshot.customerType === 'entrepreneur'
          ? 'business'
          : 'individual'
      ];
    content = `<p class="date">г. Уфа, «__» ________ ${snapshot.generatedYear} г.</p>`;
    if (snapshot.companyName)
      content += line('Покупатель', snapshot.companyName);
    if (version === CONSENT_TEMPLATE.version && 'customerInn' in snapshot)
      content += line(customerInnLabel, snapshot.customerInn);
    content += paragraphs
      .map(
        (paragraph) =>
          `<p>${escapeHtml(paragraph).replace(/\{\{([a-zA-Z]+)\}\}/gu, (_match, field: string) => escapeHtml(values[field] ?? '________________'))}</p>`,
      )
      .join('');
    content += `<p class="signature">Подпись: __________________ / ${escapeHtml(snapshot.personName)} / «__» ______ ____ г.</p>`;
  } else throw new Error('Unsupported consent template snapshot');
  return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>Согласие на обработку персональных данных</title><style>@page{size:A4;margin:15mm}*{box-sizing:border-box}body{font:11pt "Times New Roman",serif;max-width:180mm;margin:24px auto;line-height:1.15;color:#000;background:#fff}h1{font-size:13pt;text-align:center;margin:0 0 12pt}p{margin:0 0 7pt;text-align:justify;overflow-wrap:anywhere}.date{text-align:right}.signature{margin-top:18pt;break-inside:avoid}@media print{body{max-width:none;margin:0}}</style></head><body><h1>СОГЛАСИЕ НА ОБРАБОТКУ ПЕРСОНАЛЬНЫХ ДАННЫХ</h1>${content}</body></html>`;
}
