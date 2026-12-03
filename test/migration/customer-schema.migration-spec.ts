import {
  INVESTOR_TEST_STATES,
  INVESTOR_DOCUMENT_KINDS,
  INVESTOR_ATTACHMENT_ROLES,
} from '../../src/investors/investors.types.js';
import type { DataSource } from 'typeorm';
import { KYC_STATES } from '../../src/kyc/kyc.types.js';
import { BEORG_OPERATIONS } from '../../src/kyc/entity/customer-kyc-exchange.entity.js';
import {
  startPostgresTestContainer,
  type StartedTestDatabase,
} from '../database/postgres-test-container.js';
import { createTestDataSource } from '../database/test-data-source.js';
import {
  CUSTOMER_TYPES,
  CUSTOMER_PERSON_ROLES,
  REVIEW_KINDS,
  REVIEW_STATES,
  DOCUMENT_KINDS,
  DOCUMENT_STATES,
  CONSENT_STATES,
  WALLET_NETWORKS,
  WALLET_STATES,
} from '../../src/customers/customer.types.js';

describe('customer schema and migration-owned runtime permissions', () => {
  let database: StartedTestDatabase, source: DataSource;
  beforeAll(async () => {
    database = await startPostgresTestContainer();
    source = createTestDataSource(database.getConnectionUri());
    await source.initialize();
    await source.runMigrations();
  });
  afterAll(async () => {
    await source?.destroy();
    await database?.stop();
  });
  it('documents every customer table and column and gives every row a soft-deletion marker', async () => {
    const tables = await source.query<
      Array<{ name: string; comment: string | null; has_deleted: boolean }>
    >(
      `SELECT c.relname name,obj_description(c.oid) comment,EXISTS(SELECT 1 FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attname='deleted_at') has_deleted FROM pg_class c JOIN pg_namespace n ON c.relnamespace=n.oid WHERE n.nspname='crm' AND c.relkind='r'`,
    );
    expect(tables.map((row) => row.name)).toEqual(
      expect.arrayContaining([
        'customer_investor_test',
        'customer_investor_document',
        'customer_investor_attachment',
        'customer_ownership_revision',
        'customer_ownership_evidence',
        'customer_company_check',
        'customer_company_check_request',
        'company_check_provider_state',
      ]),
    );
    expect(tables).toHaveLength(24);
    for (const row of tables) {
      expect(row.comment, row.name).toBeTruthy();
      expect(row.has_deleted, row.name).toBe(true);
    }
    const missing = await source.query(
      `SELECT c.relname,a.attname FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='crm' AND c.relkind='r' AND a.attnum>0 AND NOT a.attisdropped AND col_description(c.oid,a.attnum) IS NULL`,
    );
    expect(missing).toEqual([]);
  });
  it('seeds countries with read-only runtime access and survives revert/reapply', async () => {
    const countryRows = () =>
      source.query<Array<{ code: string; name: string; calling_code: string }>>(
        'SELECT code,name,calling_code FROM crm.country ORDER BY code',
      );
    const before = await countryRows();
    expect(before).toHaveLength(249);
    expect(before).toEqual(
      expect.arrayContaining([
        { code: 'KZ', name: 'Казахстан', calling_code: '7' },
        { code: 'BY', name: 'Беларусь', calling_code: '375' },
      ]),
    );
    await source.transaction(async (manager) => {
      await manager.query('SET LOCAL ROLE flcapital_runtime');
      expect(
        await manager.query('SELECT count(*)::integer count FROM crm.country'),
      ).toEqual([{ count: 249 }]);
    });
    for (const privilege of ['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) {
      expect(
        await source.query(
          "SELECT has_table_privilege('flcapital_runtime','crm.country',$1) allowed",
          [privilege],
        ),
      ).toEqual([{ allowed: false }]);
    }
    expect(
      await source.query(
        "SELECT has_sequence_privilege('flcapital_runtime','crm.country_country_id_seq','USAGE') allowed",
      ),
    ).toEqual([{ allowed: false }]);
    // Revert company checks, ownership, investor and both KYC migrations before the country reference migration.
    await source.undoLastMigration();
    await source.undoLastMigration();
    await source.undoLastMigration();
    await source.undoLastMigration();
    await source.undoLastMigration();
    await source.undoLastMigration();
    expect(
      await source.query("SELECT to_regclass('crm.country') value"),
    ).toEqual([{ value: null }]);
    await source.runMigrations();
    expect(await countryRows()).toEqual(before);
  });
  it('keeps native categories aligned with feature-owned TypeScript definitions', async () => {
    const expected = {
      customer_kyc_state: KYC_STATES,
      customer_investor_test_state: INVESTOR_TEST_STATES,
      customer_investor_document_kind: INVESTOR_DOCUMENT_KINDS,
      customer_investor_attachment_role: INVESTOR_ATTACHMENT_ROLES,
      beorg_operation: BEORG_OPERATIONS,
      customer_type: CUSTOMER_TYPES,
      customer_person_role: CUSTOMER_PERSON_ROLES,
      customer_review_kind: REVIEW_KINDS,
      customer_review_state: REVIEW_STATES,
      document_kind: DOCUMENT_KINDS,
      document_state: DOCUMENT_STATES,
      customer_consent_state: CONSENT_STATES,
      customer_wallet_network: WALLET_NETWORKS,
      customer_wallet_state: WALLET_STATES,
    };
    for (const [name, values] of Object.entries(expected)) {
      const rows = await source.query<Array<{ value: string }>>(
        `SELECT e.enumlabel value FROM pg_enum e JOIN pg_type t ON t.oid=e.enumtypid JOIN pg_namespace n ON n.oid=t.typnamespace WHERE n.nspname='crm' AND t.typname=$1 ORDER BY e.enumsortorder`,
        [name],
      );
      expect(
        rows.map((row) => row.value),
        name,
      ).toEqual(Array.from<unknown>(values));
    }
    const unsafe = await source.query(
      `SELECT conname FROM pg_constraint k JOIN pg_namespace n ON n.oid=k.connamespace WHERE n.nspname='crm' AND k.contype='f' AND k.confdeltype NOT IN ('r','a')`,
    );
    expect(unsafe).toEqual([]);
  });
  it('applies safe defaults while preventing historical content and ownership rewrites', async () => {
    for (const table of [
      'customer',
      'customer_person',
      'customer_wallet',
      'document_file',
      'customer_consent',
      'customer_note',
      'customer_review',
      'customer_wallet_verification',
      'customer_audit_snapshot',
      'customer_ownership_revision',
      'customer_ownership_evidence',
    ]) {
      expect(
        await source.query(
          `SELECT has_table_privilege('flcapital_runtime',$1,'DELETE') allowed`,
          [`crm.${table}`],
        ),
      ).toEqual([{ allowed: false }]);
    }
    for (const [table, column] of [
      ['customer', 'created_by'],
      ['customer_person', 'customer_id'],
      ['document_file', 'sha256'],
      ['customer_consent', 'encrypted_snapshot'],
      ['customer_note', 'text'],
      ['customer_review', 'evidence'],
      ['customer_wallet_verification', 'evidence'],
      ['customer_wallet', 'address'],
      ['customer_audit_snapshot', 'encrypted_changes'],
      ['customer_audit_snapshot', 'customer_id'],
      ['customer_ownership_revision', 'encrypted_snapshot'],
      ['customer_ownership_evidence', 'document_file_id'],
    ]) {
      expect(
        await source.query(
          `SELECT has_column_privilege('flcapital_runtime',$1,$2,'UPDATE') allowed`,
          [`crm.${table}`, column],
        ),
      ).toEqual([{ allowed: false }]);
    }
    await source.query(
      'CREATE TABLE crm.future_customer_probe(id bigserial,value text)',
    );
    try {
      await source.transaction(async (manager) => {
        await manager.query('SET LOCAL ROLE flcapital_runtime');
        await manager.query(
          "INSERT INTO crm.future_customer_probe(value) VALUES ('probe')",
        );
        expect(
          await manager.query('SELECT value FROM crm.future_customer_probe'),
        ).toEqual([{ value: 'probe' }]);
      });
    } finally {
      await source.query('DROP TABLE crm.future_customer_probe');
    }
  });
});
