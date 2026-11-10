import { describe, expect, test } from 'bun:test';
import { createLedgerWriterApi, insuranceAdjusterRoutes, renderInsuranceClaimsPage, submitInsuranceClaimsIntake, uploadInsuranceClaimDocument, type LedgerWriterApi } from './ledgerwriter-integration';

const profile = { tenantId: 'tenant-a', customerType: 'insurance-adjuster', capabilities: ['claims-submissions', 'customer-document-upload'], emdashSiteId: 'site-a', status: 'published' as const };

describe('EmDash LedgerWriter integration boundary', () => {
  test('registers public routes without making EmDash an operational data store', async () => {
    const api: LedgerWriterApi = { getSiteProfile: async () => profile, getCapabilityPack: async () => ({ id: 'insurance-adjuster' }), resolveScopedLink: async () => ({}), getExperienceAudit: async () => [], submitClaimsIntake: async () => ({ confirmationReference: 'LW-123', eventId: 'event-1' }), uploadCustomerDocument: async () => ({ documentReference: 'DOC-1', digest: 'abc' }) };
    expect(insuranceAdjusterRoutes().map((route) => route.path)).toEqual(['/', '/claims']);
    await expect(submitInsuranceClaimsIntake(api, { idempotencyKey: 'k1', eventId: 'event-1', contactEmail: 'customer@example.test', description: 'Roof damage' })).resolves.toEqual({ status: 'submitted', result: { confirmationReference: 'LW-123', eventId: 'event-1' } });
    await expect(uploadInsuranceClaimDocument(api, { idempotencyKey: 'd1', claimReference: 'INTAKE-1', fileName: 'roof.pdf', mediaType: 'application/pdf', bytesBase64: 'AQI=' })).resolves.toEqual({ status: 'uploaded', result: { documentReference: 'DOC-1', digest: 'abc' } });
    await expect(renderInsuranceClaimsPage(api, { claimsEndpoint: 'https://ledger.example.test/v1/claims/intakes' })).resolves.toContain('data-ledgerwriter-submit');
  });

  test('renders a deliberate unavailable state when Claims is disabled', async () => {
    const api: LedgerWriterApi = { getSiteProfile: async () => ({ ...profile, capabilities: [] }), getCapabilityPack: async () => ({ id: 'professional-services' }), resolveScopedLink: async () => ({}), getExperienceAudit: async () => [], submitClaimsIntake: async () => ({ confirmationReference: 'never', eventId: 'never' }), uploadCustomerDocument: async () => ({ documentReference: 'never', digest: 'never' }) };
    await expect(submitInsuranceClaimsIntake(api, { idempotencyKey: 'k2', eventId: 'event-2', contactEmail: 'customer@example.test', description: 'Roof damage' })).resolves.toEqual({ status: 'unavailable' });
    await expect(renderInsuranceClaimsPage(api, { claimsEndpoint: 'https://ledger.example.test/v1/claims/intakes' })).resolves.toContain('data-capability-state="unavailable"');
  });

  test('typed client calls only the versioned LedgerWriter integration surface', async () => {
    const paths: string[] = [];
    const requestHeaders: Headers[] = [];
    const api = createLedgerWriterApi({ baseUrl: 'https://ledger.example.test', fetcher: async (input, init) => {
      paths.push(`${init?.method ?? 'GET'} ${String(input)}`);
      requestHeaders.push(new Headers(init?.headers));
      if (String(input).endsWith('/capability-pack')) return Response.json({ data: { id: 'insurance-adjuster' } });
      if (String(input).endsWith('/claims/intakes')) return Response.json({ data: { confirmationReference: 'LW-123', eventId: 'event-1' } }, { status: 201 });
      return Response.json({ data: profile });
    } });
    await expect(api.getSiteProfile()).resolves.toMatchObject({ tenantId: 'tenant-a' });
    await expect(api.getCapabilityPack()).resolves.toMatchObject({ id: 'insurance-adjuster' });
    await expect(api.submitClaimsIntake({ idempotencyKey: 'claim-1', eventId: 'event-1', contactEmail: 'customer@example.test', description: 'Roof damage' })).resolves.toEqual({ confirmationReference: 'LW-123', eventId: 'event-1' });
    expect(paths).toEqual(['GET https://ledger.example.test/v1/integrations/ledgerwriter/site-profile', 'GET https://ledger.example.test/v1/integrations/ledgerwriter/capability-pack', 'POST https://ledger.example.test/v1/claims/intakes']);
    expect(requestHeaders.at(-1)?.get('Idempotency-Key')).toBe('claim-1');
  });
});
