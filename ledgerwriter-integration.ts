/**
 * Minimal EmDash integration boundary. EmDash renders content and public forms;
 * LedgerWriter remains authoritative for tenant configuration and operations.
 */
export interface LedgerWriterSiteProfile {
  readonly tenantId: string;
  readonly customerType: string;
  readonly capabilities: readonly string[];
  readonly emdashSiteId: string;
  readonly publicDomain?: string;
  readonly status: 'draft' | 'published' | 'suspended';
}

export interface LedgerWriterCapabilityPack {
  readonly id: string;
  readonly requiredCollections?: readonly string[];
  readonly publicRoutes?: readonly string[];
  readonly adminSections?: readonly string[];
  readonly operationalCapabilities?: readonly string[];
}
export interface LedgerWriterAuditEntry { readonly tenantId: string; readonly action: string; readonly actorId: string; readonly occurredAt: string; readonly version: number; }

export interface LedgerWriterApi {
  getSiteProfile(): Promise<LedgerWriterSiteProfile>;
  getCapabilityPack(): Promise<LedgerWriterCapabilityPack>;
  resolveScopedLink(token: string): Promise<{ readonly collection?: string; readonly entryId?: string }>;
  getExperienceAudit(): Promise<readonly LedgerWriterAuditEntry[]>;
  submitClaimsIntake(input: { readonly idempotencyKey: string; readonly eventId: string; readonly contactEmail: string; readonly description: string }): Promise<{ readonly confirmationReference: string; readonly eventId: string }>;
  uploadCustomerDocument(input: { readonly idempotencyKey: string; readonly claimReference: string; readonly fileName: string; readonly mediaType: string; readonly bytesBase64: string }): Promise<{ readonly documentReference: string; readonly digest: string }>;
}

export class LedgerWriterIntegrationError extends Error {
  constructor(public readonly code: string, message: string, public readonly status: number) { super(message); this.name = 'LedgerWriterIntegrationError'; }
}

interface IntegrationClientOptions {
  readonly baseUrl: string;
  readonly fetcher?: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
  readonly headers?: Readonly<Record<string, string>>;
}

export function createLedgerWriterApi(options: IntegrationClientOptions): LedgerWriterApi {
  const baseUrl = options.baseUrl.replace(/\/$/, '');
  const fetcher = options.fetcher ?? fetch;
  async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const headers = new Headers(options.headers);
    new Headers(init.headers).forEach((value, key) => headers.set(key, value));
    headers.set('accept', 'application/json');
    if (init.body !== undefined) headers.set('content-type', 'application/json');
    const response = await fetcher(`${baseUrl}${path}`, { ...init, headers });
    const payload = await response.json().catch(() => null) as { data?: T; error?: { code?: unknown; message?: unknown } } | null;
    if (!response.ok || !payload?.data) throw new LedgerWriterIntegrationError(typeof payload?.error?.code === 'string' ? payload.error.code : 'REQUEST_FAILED', typeof payload?.error?.message === 'string' ? payload.error.message : 'LedgerWriter integration request failed', response.status);
    return payload.data;
  }
  return {
    getSiteProfile: () => request<LedgerWriterSiteProfile>('/v1/integrations/ledgerwriter/site-profile'),
    getCapabilityPack: () => request<LedgerWriterCapabilityPack>('/v1/integrations/ledgerwriter/capability-pack'),
    resolveScopedLink: (token) => request('/v1/integrations/ledgerwriter/links/resolve', { method: 'POST', body: JSON.stringify({ token }) }),
    getExperienceAudit: () => request<readonly LedgerWriterAuditEntry[]>('/v1/tenant/experience-audit'),
    submitClaimsIntake: (input) => request('/v1/claims/intakes', { method: 'POST', headers: { 'Idempotency-Key': input.idempotencyKey }, body: JSON.stringify({ eventId: input.eventId, contactEmail: input.contactEmail, description: input.description }) }),
    uploadCustomerDocument: (input) => request('/v1/portal/document-uploads', { method: 'POST', headers: { 'Idempotency-Key': input.idempotencyKey }, body: JSON.stringify({ claimReference: input.claimReference, fileName: input.fileName, mediaType: input.mediaType, bytesBase64: input.bytesBase64 }) }),
  };
}

export interface EmDashRouteHook {
  readonly path: string;
  readonly render: (api: LedgerWriterApi) => Promise<unknown>;
}

export function insuranceAdjusterRoutes(): readonly EmDashRouteHook[] {
  return [
    { path: '/', render: (api) => api.getSiteProfile() },
    { path: '/claims', render: (api) => api.getSiteProfile().then((profile) => ({ enabled: profile.capabilities.includes('claims-submissions') })) },
  ];
}

function escapeHtml(value: string): string { return value.replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]!); }

export async function renderInsuranceClaimsPage(api: LedgerWriterApi, options: { readonly claimsEndpoint: string }): Promise<string> {
  const profile = await api.getSiteProfile();
  if (!profile.capabilities.includes('claims-submissions')) return '<main data-capability-state="unavailable"><h1>Claims submissions unavailable</h1><p>This capability is not enabled for this customer.</p></main>';
  return '<main data-capability-pack="insurance-adjuster"><h1>Start a claim</h1><p>Select the authoritative Event before reporting the loss.</p><form data-ledgerwriter-claims-form data-ledgerwriter-submit method="post" action="'+escapeHtml(options.claimsEndpoint)+'"><label>Event ID<input name="eventId" required></label><label>Email<input name="contactEmail" type="email" required></label><label>What happened?<textarea name="description" required></textarea><button type="submit">Submit claim</button></form><p data-ledgerwriter-confirmation hidden role="status" aria-live="polite"></p><script>(function(){const form=document.querySelector("[data-ledgerwriter-claims-form]");const confirmation=document.querySelector("[data-ledgerwriter-confirmation]");if(!form||!confirmation)return;form.addEventListener("submit",async(event)=>{event.preventDefault();const submit=form.querySelector("button[type=submit]");if(submit)submit.disabled=true;try{const response=await fetch(form.action,{method:"POST",headers:{accept:"application/json","content-type":"application/json","x-idempotency-key":crypto.randomUUID()},body:JSON.stringify({eventId:form.elements.eventId.value,contactEmail:form.elements.contactEmail.value,description:form.elements.description.value})});const payload=await response.json();if(!response.ok)throw new Error(payload?.error?.message||"Claim submission failed");confirmation.hidden=false;confirmation.textContent="Claim submitted for Event "+payload.data.eventId+". Reference: "+payload.data.confirmationReference;}catch(error){confirmation.hidden=false;confirmation.textContent=error instanceof Error?error.message:"Claim submission failed";}finally{if(submit)submit.disabled=false;}});})();</script></main>';
}

export async function submitInsuranceClaimsIntake(api: LedgerWriterApi, input: { readonly idempotencyKey: string; readonly eventId: string; readonly contactEmail: string; readonly description: string }) {
  const profile = await api.getSiteProfile();
  if (!profile.capabilities.includes('claims-submissions')) return { status: 'unavailable' as const };
  return { status: 'submitted' as const, result: await api.submitClaimsIntake(input) };
}

export async function uploadInsuranceClaimDocument(api: LedgerWriterApi, input: { readonly idempotencyKey: string; readonly claimReference: string; readonly fileName: string; readonly mediaType: string; readonly bytesBase64: string }) {
  const profile = await api.getSiteProfile();
  if (!profile.capabilities.includes('customer-document-upload')) return { status: 'unavailable' as const };
  return { status: 'uploaded' as const, result: await api.uploadCustomerDocument(input) };
}
