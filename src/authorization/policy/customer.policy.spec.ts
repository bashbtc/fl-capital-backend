import { CustomerPolicy } from './customer.policy.js';
import { CapabilityCheckerService } from '../service/capability-checker.service.js';
import type { AuthPrincipal } from '../../auth/auth.types.js';
describe('CustomerPolicy', () => {
  const policy = new CustomerPolicy(new CapabilityCheckerService());
  const user = (role: 'user' | 'administrator', mfa = true): AuthPrincipal => ({
    userId: 1,
    email: 'user@example.com',
    role: { roleId: 1, code: role, name: role },
    sessionUuid: '00000000-0000-4000-8000-000000000001',
    authenticationMethods: mfa ? ['pwd', 'mfa'] : ['pwd'],
    mfaEnrollmentRequired: !mfa,
  });
  it.each([
    'investorWrite',
    'investorGenerate',
    'investorPreview',
    'historyReveal',
    'historyRead',
    'ownershipRead',
    'ownershipReveal',
    'ownershipWrite',
    'read',
    'write',
    'piiRead',
    'piiWrite',
    'review',
    'companyCheckAccess',
    'companyCheckReveal',
    'documentsRead',
    'documentsWrite',
    'generateConsent',
    'previewConsent',
  ] as const)('restricts %s to administrators with MFA', (method) => {
    expect(policy[method](user('administrator'))).toBe(true);
    expect(policy[method](user('user'))).toBe(false);
    expect(policy[method](user('administrator', false))).toBe(false);
    expect(policy[method](null)).toBe(false);
  });

  it('rejects ownership and company check operations in impersonation even for a principal with administrator privileges', () => {
    const principal = {
      ...user('administrator'),
      impersonation: {
        sessionUuid: '00000000-0000-4000-8000-000000000002',
        actorUserId: 1,
        actorEmail: 'admin@example.com',
        targetUserId: 2,
        targetEmail: 'user@example.com',
        expiresAt: '2026-11-30T11:00:00.000Z',
        ended: false,
      },
    };
    expect(policy.ownershipRead(principal)).toBe(false);
    expect(policy.ownershipReveal(principal)).toBe(false);
    expect(policy.ownershipWrite(principal)).toBe(false);
    expect(policy.companyCheckAccess(principal)).toBe(false);
    expect(policy.companyCheckReveal(principal)).toBe(false);
  });
});
