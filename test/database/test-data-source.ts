import { AddCustomerInvestorQualification1796256000000 } from '../../src/database/migrations/1796256000000-AddCustomerInvestorQualification.js';
import { AddCustomerCountries1795564800000 } from '../../src/database/migrations/1795564800000-AddCustomerCountries.js';
import { AddCustomerAuditSnapshots1795478400000 } from '../../src/database/migrations/1795478400000-AddCustomerAuditSnapshots.js';
import { UseDocumentStorageLifecycle1795392000000 } from '../../src/database/migrations/1795392000000-UseDocumentStorageLifecycle.js';
import { AddCustomerWallets1795305604000 } from '../../src/database/migrations/1795305604000-AddCustomerWallets.js';
import { AddCustomerConsents1795305603000 } from '../../src/database/migrations/1795305603000-AddCustomerConsents.js';
import { AddCustomerFiles1795305602000 } from '../../src/database/migrations/1795305602000-AddCustomerFiles.js';
import { AddCustomerIdentity1795305601000 } from '../../src/database/migrations/1795305601000-AddCustomerIdentity.js';
import { CreateCustomers1795305600000 } from '../../src/database/migrations/1795305600000-CreateCustomers.js';
import { DataSource } from 'typeorm';
import { APPLICATION_ENTITIES } from '../../src/database/application-entities.js';
import { createDatabaseOptions } from '../../src/database/database-options.js';
import { CreateAuthSchema1792182681849 } from '../../src/database/migrations/1792182681849-CreateAuthSchema.js';
import { AddUserManagement1794339387104 } from '../../src/database/migrations/1794339387104-AddUserManagement.js';
import { RequireUserNames1794614400000 } from '../../src/database/migrations/1794614400000-RequireUserNames.js';
import { CreateGlobalAudit1794700800000 } from '../../src/database/migrations/1794700800000-CreateGlobalAudit.js';
import { AddImpersonation1794787200000 } from '../../src/database/migrations/1794787200000-AddImpersonation.js';
import { GrantRuntimePermissions1794960000000 } from '../../src/database/migrations/1794960000000-GrantRuntimePermissions.js';
import { AddBeorgKycChecks1796083200000 } from '../../src/database/migrations/1796083200000-AddBeorgKycChecks.js';
import { RecordBeorgExchanges1796083201000 } from '../../src/database/migrations/1796083201000-RecordBeorgExchanges.js';

import { AddCustomerOwnership1796256001000 } from '../../src/database/migrations/1796256001000-AddCustomerOwnership.js';

import { AddCompanyChecks1796342401000 } from '../../src/database/migrations/1796342401000-AddCompanyChecks.js';

export function createTestDataSource(url: string): DataSource {
  return new DataSource({
    ...createDatabaseOptions({
      url,
      ssl: false,
      rejectUnauthorized: true,
    }),
    entities: [...APPLICATION_ENTITIES],
    migrations: [
      CreateAuthSchema1792182681849,
      AddUserManagement1794339387104,
      RequireUserNames1794614400000,
      CreateGlobalAudit1794700800000,
      AddImpersonation1794787200000,
      GrantRuntimePermissions1794960000000,
      CreateCustomers1795305600000,
      AddCustomerIdentity1795305601000,
      AddCustomerFiles1795305602000,
      AddCustomerConsents1795305603000,
      AddCustomerWallets1795305604000,
      UseDocumentStorageLifecycle1795392000000,
      AddCustomerAuditSnapshots1795478400000,
      AddCustomerCountries1795564800000,
      AddBeorgKycChecks1796083200000,
      RecordBeorgExchanges1796083201000,
      AddCustomerInvestorQualification1796256000000,
      AddCustomerOwnership1796256001000,
      AddCompanyChecks1796342401000,
    ],
  });
}
