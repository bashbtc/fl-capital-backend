import { createHash } from 'node:crypto';
import { SOURCE_FORMS } from './investor-template-data.js';
import type {
  InvestorDocumentKind,
  InvestorSnapshot,
} from './investors.types.js';
export const INVESTOR_FORM_HASH = createHash('sha256')
  .update(JSON.stringify(SOURCE_FORMS))
  .digest('hex');
function escape(value: string): string {
  return value.replace(
    /[&<>"']/gu,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ]!,
  );
}
function date(value: string): string {
  return /^\d{4}-\d{2}-\d{2}$/u.test(value)
    ? value.split('-').reverse().join('.')
    : value;
}
export const INVESTOR_FORM_TITLES: Record<InvestorDocumentKind, string> = {
  testing_application: 'Заявление на тестирование',
  questionnaire: 'Тестирование инвестора',
  testing_decision: 'Решение по результатам тестирования',
  risk_notice: 'Уведомление о рисках',
  qualification_notice:
    'Уведомление о последствиях признания квалифицированным инвестором',
  annual_notice: 'Ежегодное информационное сообщение',
  testing_result_notice: 'Уведомление об оценке результатов тестирования',
};
export function renderInvestorForm(
  kind: InvestorDocumentKind,
  snapshot: InvestorSnapshot,
  generatedAt = snapshot.generatedAt,
): string {
  const { identity: id } = snapshot;
  const passport = [id.series, id.number].filter(Boolean).join(' ');
  const data = {
    'Фамилия, имя, отчество (при наличии)': snapshot.fullName,
    'Ф.И.О. клиента': snapshot.fullName,
    'Дата рождения, гражданство': `${date(id.birthDate)}, ${id.citizenship}`,
    'Адрес регистрации (место жительства)': id.address,
    'Контактный телефон, адрес электронной почты': `${snapshot.phone}, ${snapshot.email}`,
    'Паспорт (серия, номер)': passport,
    'Признан ли заявитель квалифицированным инвестором (да/нет; при «да» — реквизиты решения)':
      snapshot.wasQualified
        ? `Да, дата присвоения ${date(snapshot.qualificationDate ?? '')}; реквизиты решения: __________`
        : 'Нет',
    'Проводил тестирование (Ф.И.О., должность)': `${snapshot.employeeName}, должность: __________`,
    'Проводящий тестирование': `${snapshot.employeeName}, должность: __________`,
  };
  const fill = (text: string): string =>
    text
      .replace(/^от _+$/u, `от ${snapshot.fullName}`)
      .replace(
        /^паспорт: серия.*$/u,
        `паспорт: ${passport}, выдан ${id.issuedBy} ${date(id.issuedAt)}`,
      )
      .replace(
        /^адрес:.*$/u,
        `адрес: ${id.address}, тел.: ${snapshot.phone}, e-mail: ${snapshot.email}`,
      )
      .replace(/Ф\.И\.О\. _+/gu, `Ф.И.О. ${snapshot.fullName}`);
  let content: string;
  if (kind === 'questionnaire') {
    const summary = `<section class="summary"><strong>${escape(snapshot.fullName)}</strong><br>ИНН: ${escape(snapshot.inn)}<br>Паспорт: ${escape(passport)}, выдан ${escape(id.issuedBy)} ${escape(date(id.issuedAt))}<br>Телефон: ${escape(snapshot.phone)}<br>Сформирован: ${escape(new Intl.DateTimeFormat('ru-RU', { timeZone: 'Europe/Moscow', dateStyle: 'short', timeStyle: 'medium' }).format(new Date(generatedAt)))} МСК</section>`;
    content = `<h1>ТЕСТИРОВАНИЕ В ОТНОШЕНИИ ЦИФРОВЫХ ВАЛЮТ</h1>${summary}${snapshot.questions.map((q, i) => `<section class="question"><p><strong>${i + 1}. Блок ${q.block}.</strong> ${escape(q.text)}</p><div class="answer">Ответ: __________________________________________________________________<br>________________________________________________________________________<br>________________________________________________________________________</div></section>`).join('')}<p class="signature">Ф.И.О. ${escape(snapshot.fullName)}<br>Дата: __________ Подпись: __________</p>`;
  } else
    content = SOURCE_FORMS[kind]
      .map((block) => {
        if ('paragraph' in block)
          return `<p>${escape(fill(block.paragraph))}</p>`;
        return `<table>${block.table.map((row) => `<tr>${row.map((cell, i) => `<td>${escape(fill(i === 1 && row[0] && Object.hasOwn(data, row[0]) ? data[row[0] as keyof typeof data] : cell)).replaceAll('\n', '<br>')}</td>`).join('')}</tr>`).join('')}</table>`;
      })
      .join('');
  return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>${escape(INVESTOR_FORM_TITLES[kind])}</title><style>@page{size:A4;margin:15mm}*{box-sizing:border-box}body{font:11pt "Times New Roman",serif;max-width:180mm;margin:24px auto;line-height:1.3;color:#000;background:#fff}p{white-space:pre-wrap;overflow-wrap:anywhere;margin:8pt 0}h1{font-size:14pt;text-align:center}.summary{border:1px solid #777;padding:8pt;margin-bottom:12pt;font-size:10pt;overflow-wrap:anywhere}table{border-collapse:collapse;width:100%;margin:10pt 0}td{border:1px solid #777;padding:5pt;vertical-align:top;overflow-wrap:anywhere;white-space:pre-wrap}.question,.signature{break-inside:avoid}.answer{line-height:2}.question{margin:14pt 0}@media print{body{max-width:none;margin:0;padding-right:1mm}}</style></head><body>${content}</body></html>`;
}
