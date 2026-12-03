import type { DataSource } from 'typeorm';
import { createTestDataSource } from '../database/test-data-source.js';
import {
  startPostgresTestContainer,
  type StartedTestDatabase,
} from '../database/postgres-test-container.js';
import { createTestUser } from '../fixtures/user.fixture.js';

describe('investor migration on an existing customer database', () => {
  let database: StartedTestDatabase, source: DataSource;
  async function revertInvestorMigration(): Promise<void> {
    // Company checks and ownership follow investor qualification in the shared migration chain.
    await source.undoLastMigration();
    await source.undoLastMigration();
    await source.undoLastMigration();
  }
  beforeAll(async () => {
    database = await startPostgresTestContainer();
    source = createTestDataSource(database.getConnectionUri());
    await source.initialize();
    await source.runMigrations();
    await revertInvestorMigration();
    const actor = await createTestUser(source, { roleCode: 'administrator' });
    await source.transaction(async (manager) => {
      const [customer] = await manager.query<Array<{ customer_id: number }>>(
        `INSERT INTO crm.customer(customer_type,email,phone,telegram,inn,created_by) VALUES ('individual','existing-investor@example.com','+79001234567','@existing_investor','123456789012',$1) RETURNING customer_id`,
        [actor.userId],
      );
      await manager.query(
        `INSERT INTO crm.customer_person(customer_id,person_role,first_name,middle_name,last_name,created_by) VALUES ($1,'individual','Иван','Иванович','Тестовый',$2)`,
        [customer!.customer_id, actor.userId],
      );
    });
    await source.query(
      `INSERT INTO crm.customer(customer_type,email,phone,telegram,inn,created_by,company_name,kpp,ogrn,legal_address,registration_place) VALUES ('company','existing-company@example.com','+79001234567','@existing_company','1234567890',$1,'ООО Тест','123456789','1234567890123','Тестовый адрес','Уфа')`,
      [actor.userId],
    );
  });
  afterAll(async () => {
    await source?.destroy();
    await database?.stop();
  });
  it('initializes applicability without fabricating attribution or historical decisions', async () => {
    await source.runMigrations();
    const rows = await source.query(
      'SELECT customer_type,investor_is_qualified,investor_assigned_by,investor_assigned_at,investor_qualified_on,investor_version FROM crm.customer ORDER BY customer_id',
    );
    expect(rows).toEqual([
      {
        customer_type: 'individual',
        investor_is_qualified: false,
        investor_assigned_by: null,
        investor_assigned_at: null,
        investor_qualified_on: null,
        investor_version: 1,
      },
      {
        customer_type: 'company',
        investor_is_qualified: null,
        investor_assigned_by: null,
        investor_assigned_at: null,
        investor_qualified_on: null,
        investor_version: 1,
      },
    ]);
    expect(
      await source.query(
        "SELECT count(*)::integer n FROM audit.event WHERE action LIKE 'customer.investor_%'",
      ),
    ).toEqual([{ n: 0 }]);
    expect(
      await source.query(
        "SELECT column_name FROM information_schema.columns WHERE table_schema='crm' AND table_name='customer' AND column_name LIKE '%turnover%'",
      ),
    ).toEqual([]);
  });
  it('grants only the required runtime updates and maintains zero entity/schema drift', async () => {
    await source.transaction(async (manager) => {
      await manager.query('SET LOCAL ROLE flcapital_runtime');
      await manager.query(
        "UPDATE crm.customer SET investor_next_attempt_number=2 WHERE customer_type='individual'",
      );
    });
    for (const table of [
      'customer_investor_test',
      'customer_investor_document',
      'customer_investor_attachment',
    ]) {
      expect(
        await source.query(
          "SELECT has_table_privilege('flcapital_runtime',$1,'SELECT') readable,has_table_privilege('flcapital_runtime',$1,'INSERT') insertable,has_table_privilege('flcapital_runtime',$1,'DELETE') deletable",
          ['crm.' + table],
        ),
      ).toEqual([{ readable: true, insertable: true, deletable: false }]);
    }
    expect((await source.driver.createSchemaBuilder().log()).upQueries).toEqual(
      [],
    );
  });
  it('reverts and reapplies on a disposable database while preserving pre-existing customers', async () => {
    await revertInvestorMigration();
    expect(
      await source.query(
        "SELECT to_regclass('crm.customer_investor_test') value",
      ),
    ).toEqual([{ value: null }]);
    expect(
      await source.query('SELECT count(*)::integer n FROM crm.customer'),
    ).toEqual([{ n: 2 }]);
    await source.runMigrations();
    expect(
      await source.query(
        "SELECT investor_is_qualified FROM crm.customer WHERE customer_type='company'",
      ),
    ).toEqual([{ investor_is_qualified: null }]);
    expect((await source.driver.createSchemaBuilder().log()).upQueries).toEqual(
      [],
    );
  });
});
