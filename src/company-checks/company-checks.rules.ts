import { CompanyCheckError } from './company-checks.errors.js';
import type {
  CompanySnapshot,
  FocusComparison,
  FocusFailure,
  FocusMarker,
  FocusMethod,
  FocusReportSection,
} from './company-checks.types.js';

type Obj = Record<string, unknown>;
const legalFlags = [
  'additionalCheckNeeded',
  'unreliableAddress',
  'unreliableManager',
  'unreliableFounder',
  'unreliableGroup',
  'fnsDisqualified',
  'bankAccountFnsBlock',
  'highRiskOfBlockingOperations',
  'documentsForLiquidation',
  'documentsForStop',
] as const;
const bankruptcyFlags = [
  'arbitrationCase3Month',
  'message12Month',
  'intentionMonth',
  'signEnd',
] as const;
const statusFlags = [
  'reorganizing',
  'bankrupting',
  'dissolving',
  'dissolved',
] as const;
const summaryFlags = [
  'redStatements',
  'yellowStatements',
  'greenStatements',
] as const;
const compareFields = [
  'inn',
  'ogrn',
  'kpp',
  'companyName',
  'shortName',
  'legalAddress',
] as const;

function object(input: unknown): Obj {
  return input && typeof input === 'object' && !Array.isArray(input)
    ? (input as Obj)
    : {};
}
function text(input: unknown): string | null {
  return typeof input === 'string' && input.trim()
    ? input.trim().slice(0, 700)
    : null;
}
function list(input: unknown): Obj[] {
  return Array.isArray(input) ? input.slice(0, 30).map(object) : [];
}
function date(input: unknown): string | null {
  return typeof input === 'string' &&
    /^\d{4}-\d{2}-\d{2}(?:T[^\s]{1,28})?$/u.test(input) &&
    Number.isFinite(Date.parse(input))
    ? input
    : null;
}
function fact(name: string, value: string | null) {
  return value ? [{ name, value }] : [];
}
function marker(
  name: string,
  source: unknown,
  kind: 'boolean' | 'string' | 'date',
): FocusMarker {
  const { data, isActual } = object(source);
  const fresh = typeof isActual === 'boolean' ? isActual : null;
  const value =
    kind === 'date'
      ? date(data)
      : kind === 'string'
        ? text(data)
        : typeof data === 'boolean'
          ? data
          : null;
  return { name, value: fresh === true ? value : null, isActual: fresh };
}
function implicitFlags(source: Obj, names: readonly string[]): FocusMarker[] {
  return names.map((name) => ({
    name,
    value: typeof source[name] === 'boolean' ? source[name] : null,
    isActual: null,
  }));
}

export function validateCompanyIdentifiers(
  input: Pick<CompanySnapshot, 'inn' | 'ogrn'>,
): void {
  const issues = [];
  if (!/^\d{10}$/u.test(input.inn))
    issues.push({ field: 'inn', code: 'invalid_format' } as const);
  if (!/^\d{13}$/u.test(input.ogrn))
    issues.push({ field: 'ogrn', code: 'invalid_format' } as const);
  if (issues.length)
    throw new CompanyCheckError('company_check_subject_invalid', issues);
}

function compare(
  snapshot: CompanySnapshot,
  data: Record<FocusComparison['field'], string | null>,
): FocusComparison[] {
  return compareFields.map((field) => {
    const a = snapshot[field],
      b = data[field];
    const normalized = (s: string) =>
      s.normalize('NFC').replace(/\s+/gu, ' ').trim().toLocaleLowerCase('ru');
    return {
      field,
      registryValue: b,
      status:
        !a || !b
          ? 'unavailable'
          : (
                ['inn', 'ogrn', 'kpp'].includes(field)
                  ? a === b
                  : normalized(a) === normalized(b)
              )
            ? 'matches'
            : 'differs',
    };
  });
}

function reqSection(row: Obj, snapshot: CompanySnapshot): FocusReportSection {
  const ul = object(row.UL),
    name = object(ul.legalName),
    address = object(ul.legalAddress);
  const adminAddress = text(
    object(address.parsedAddressRF).oneLineFormatOfAddress,
  );
  const municipalAddress = text(
    object(address.parsedAddressRFFias).oneLineFormatOfAddressFias,
  );
  const status = object(ul.status);
  return {
    facts: [
      ...fact('administrativeAddress', adminAddress),
      ...fact('municipalAddress', municipalAddress),
      ...fact('addressDate', date(address.date)),
      ...fact('registrationDate', date(ul.registrationDate)),
      ...fact('registryStatusCode', text(status.code)),
      ...fact('registryStatus', text(status.statusString)),
      ...fact('registryStatusDate', date(status.date)),
      ...list(ul.heads).flatMap((head) =>
        fact(
          'registryDirector',
          [text(head.fio), text(head.position), date(head.date)]
            .filter(Boolean)
            .join(' · '),
        ),
      ),
      ...list(ul.managementCompanies ?? ul.managingCompanies).flatMap((item) =>
        fact(
          'registryManagementCompany',
          text(item.name) ?? text(item.fullName),
        ),
      ),
    ],
    markers: [
      ...implicitFlags(status, statusFlags),
      ...implicitFlags(object(object(row.briefReport).summary), summaryFlags),
    ],
    comparisons: compare(snapshot, {
      inn: text(row.inn),
      ogrn: text(row.ogrn),
      kpp: text(ul.kpp),
      companyName: text(name.full),
      shortName: text(name.short),
      legalAddress: adminAddress ?? municipalAddress,
    }),
  };
}

function egrSection(row: Obj): FocusReportSection {
  const ul = object(row.UL),
    registration = object(ul.regInfo),
    activity = object(object(ul.activities).principalActivity);
  const regBody = object(ul.regBody);
  return {
    facts: [
      ...fact('egrDate', date(registration.ogrnDate)),
      ...fact(
        'registrationAuthority',
        text(registration.regName) ?? text(regBody.nalogName),
      ),
      ...fact('registrationAuthorityCode', text(regBody.nalogCode)),
      ...fact(
        'principalActivity',
        [text(activity.code), text(activity.text)].filter(Boolean).join(' · '),
      ),
      ...list(object(ul.activities).complementaryActivities).flatMap((item) =>
        fact(
          'additionalActivity',
          [text(item.code), text(item.text)].filter(Boolean).join(' · '),
        ),
      ),
      ...list(ul.foundersFL).flatMap((item) =>
        fact('registryFounder', text(item.fio)),
      ),
      ...list(ul.foundersUL).flatMap((item) =>
        fact(
          'registryFounder',
          text(item.name) ??
            text(item.fullName) ??
            text(object(item.legalName).full),
        ),
      ),
    ],
    markers: [],
    comparisons: [],
  };
}

export type FocusInterpretation =
  | { section: FocusReportSection; failure: null }
  | { section: null; failure: FocusFailure };

export function interpretFocus(
  method: FocusMethod,
  answer: unknown,
  snapshot: CompanySnapshot,
): FocusInterpretation {
  if (!Array.isArray(answer))
    return { section: null, failure: 'invalid_response' };
  if (answer.length === 0)
    return {
      section: null,
      failure: method === 'req' ? 'subject_not_found' : 'invalid_response',
    };
  const entry = object(answer[0]);
  if (
    answer.length !== 1 ||
    entry.inn !== snapshot.inn ||
    entry.ogrn !== snapshot.ogrn ||
    entry.IP !== undefined
  )
    return { section: null, failure: 'subject_mismatch' };
  if (method === 'req' || method === 'egrDetails') {
    if (!Object.keys(object(entry.UL)).length)
      return {
        section: null,
        failure: method === 'req' ? 'subject_mismatch' : 'invalid_response',
      };
    const section =
      method === 'req' ? reqSection(entry, snapshot) : egrSection(entry);
    if (method === 'egrDetails' && !section.facts.length)
      return { section: null, failure: 'invalid_response' };
    return { section, failure: null };
  }
  const values = object(
    entry[
      method === 'legalAnalytics'
        ? 'legalAnalyticsData'
        : 'bankruptcyAnalyticsData'
    ],
  );
  if (!Object.keys(values).length)
    return { section: null, failure: 'invalid_response' };
  const markers = (
    method === 'legalAnalytics' ? legalFlags : bankruptcyFlags
  ).map((name) => marker(name, values[name], 'boolean'));
  if (method === 'legalAnalytics')
    markers.push(
      marker(
        'lastBankAccountFnsBlockDate',
        values.lastBankAccountFnsBlockDate,
        'date',
      ),
    );
  else {
    markers.push(marker('currentStage', values.currentStage, 'string'));
    markers.push(marker('currentStageDate', values.currentStageDate, 'date'));
  }
  return { section: { facts: [], comparisons: [], markers }, failure: null };
}
