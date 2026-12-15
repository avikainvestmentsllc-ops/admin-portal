import { tokenStorage } from './tokenStorage';
import type {
  AddonRequest,
  AddonView,
  ApiError,
  ChangePackageRequest,
  ContractorDetailView,
  ContractorFeeDetail,
  ContractorFeeOverview,
  ContractorServiceOption,
  ContractorUpdateRequest,
  ContractorView,
  DashboardSummary,
  LandlordAccountPage,
  LandlordBillingResponse,
  LandlordDetailsResponse,
  LoginResponse,
  MessageResponse,
  MileageRateRequest,
  MileageRateView,
  OnboardLandlordRequest,
  PackageOption,
  PackageRequest,
  PackageView,
  PlanFeatureOption,
  ResetTokenInfo,
  UpdateLandlordRequest,
  PricingSheetRequest,
  ReconcileRequested,
  PlatformStatementRow,
  PlatformStatementDetail,
  StatementRun,
  PricingTermsVersion,
  CategoryOption,
} from './types';

// Backend origin. Empty in dev so the Vite proxy handles /managehouselease/*; set to the
// deployed admin-portal-service origin in production via VITE_API_BASE_URL.
const API_BASE = import.meta.env.VITE_API_BASE_URL ?? '';

const BASE = `${API_BASE}/managehouselease/adminportal`;
const ONBOARDING = `${API_BASE}/managehouselease/onboarding`;
const DASHBOARD = `${API_BASE}/managehouselease/dashboard`;
const PACKAGES = `${API_BASE}/managehouselease/packages`;
const ADDONS = `${API_BASE}/managehouselease/addons`;
const MILEAGE_RATES = `${API_BASE}/managehouselease/mileage-rates`;
const CONTRACTORS = `${API_BASE}/managehouselease/contractors`;
const PLATFORM_FEES = `${API_BASE}/managehouselease/platform-fees`;
const PRICING_TERMS = `${API_BASE}/managehouselease/pricing-terms`;
const REFUND_REQUESTS = `${API_BASE}/managehouselease/refund-requests`;

export class ApiRequestError extends Error {
  errorCode: string;
  status: number;
  constructor(status: number, body: ApiError) {
    super(body.errorDescription || 'Something went wrong! Please try again later.');
    this.errorCode = body.errorCode;
    this.status = status;
  }
}

async function parseError(res: Response): Promise<ApiError> {
  try {
    return (await res.json()) as ApiError;
  } catch {
    return { errorCode: 'UNKNOWN', errorDescription: `HTTP ${res.status}` };
  }
}

/** Names this app to the server: tokens come back as its HttpOnly cookies, and cookie writes are allowed. */
const PORTAL_HEADER = { 'X-Portal': 'admin' } as const;

export async function login(email: string, password: string): Promise<LoginResponse> {
  const res = await fetch(`${BASE}/login`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...PORTAL_HEADER },
    body: JSON.stringify({ email, password }),
  });
  if (!res.ok) {
    throw new ApiRequestError(res.status, await parseError(res));
  }
  return (await res.json()) as LoginResponse;
}

// ---------- Password reset (public, no auth) ----------

async function publicJson<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init.headers ?? {}) },
  });
  if (!res.ok) {
    throw new ApiRequestError(res.status, await parseError(res));
  }
  return (await res.json()) as T;
}

/** Login page "Forgot password?": ask the server to email a one-time password (OTP). */
export function forgotPassword(email: string): Promise<MessageResponse> {
  return publicJson<MessageResponse>('/forgot-password', {
    method: 'POST',
    body: JSON.stringify({ email }),
  });
}

/** Complete a password reset with the emailed OTP. */
export function verifyOtp(email: string, otp: string, newPassword: string): Promise<MessageResponse> {
  return publicJson<MessageResponse>('/verify', {
    method: 'POST',
    body: JSON.stringify({ email, otp, newPassword }),
  });
}

/** Validate a reset token and get the email to prefill on the reset page. */
export function validateResetToken(token: string): Promise<ResetTokenInfo> {
  return publicJson<ResetTokenInfo>(`/reset-password/validate?token=${encodeURIComponent(token)}`);
}

/** Complete a password reset with the emailed token. */
export function resetPassword(token: string, newPassword: string): Promise<MessageResponse> {
  return publicJson<MessageResponse>('/reset-password', {
    method: 'POST',
    body: JSON.stringify({ token, newPassword }),
  });
}

let inFlightRefresh: Promise<boolean> | null = null;

/**
 * New cookies for the refresh cookie (no body). A session from before the cookies sends its old
 * localStorage refresh token once in the body instead; the server answers with cookies all the same.
 */
async function refreshTokens(): Promise<boolean> {
  if (inFlightRefresh) return inFlightRefresh;
  inFlightRefresh = (async () => {
    const legacy = tokenStorage.takeLegacyRefreshToken();
    try {
      const res = await fetch(`${BASE}/refresh`, {
        method: 'POST',
        credentials: 'include',
        headers: legacy ? { 'Content-Type': 'application/json', ...PORTAL_HEADER } : { ...PORTAL_HEADER },
        body: legacy ? JSON.stringify({ refreshToken: legacy }) : undefined,
      });
      if (!res.ok) {
        tokenStorage.clear();
        return false;
      }
      const data = (await res.json()) as LoginResponse;
      if (data.user) tokenStorage.saveUser(data.user);
      return true;
    } catch {
      return false;
    } finally {
      inFlightRefresh = null;
    }
  })();
  return inFlightRefresh;
}

/** Signs the admin app out of this browser: the server expires the cookies. */
export async function logoutRequest(): Promise<void> {
  try {
    await fetch(`${BASE}/logout`, { method: 'POST', credentials: 'include', headers: { ...PORTAL_HEADER } });
  } catch {
    // offline: the cookies expire on their own
  }
}

/**
 * Authenticated fetch: the HttpOnly access cookie travels with the request (credentials), the
 * X-Portal header names the app; on a 401 it refreshes once and retries. If the refresh fails the
 * caller gets the 401. `url` is an absolute app path (e.g. "/managehouselease/onboarding/list").
 */
export async function authFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const withAuth = (): RequestInit => ({
    ...init,
    credentials: 'include',
    headers: { ...(init.headers ?? {}), ...PORTAL_HEADER },
  });

  let res = await fetch(url, withAuth());
  if (res.status === 401 && (await refreshTokens())) {
    res = await fetch(url, withAuth());
  }
  return res;
}

/** Authenticated JSON request that throws ApiRequestError on non-2xx. */
async function authJson<T>(url: string, init: RequestInit = {}): Promise<T> {
  const res = await authFetch(url, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init.headers ?? {}) },
  });
  if (!res.ok) {
    throw new ApiRequestError(res.status, await parseError(res));
  }
  return (await res.json()) as T;
}

// ---------- Dashboard ----------

/** Counts, MRR, 12-month revenue, package mix and the needs-attention feed in one read. */
export function getDashboardSummary(): Promise<DashboardSummary> {
  return authJson<DashboardSummary>(`${DASHBOARD}/summary`);
}

// ---------- Onboarding API ----------

/**
 * `search` matches customer id, business name, email, phone or EIN (partial, case-insensitive).
 * `page` is zero-based; the backend returns 10 accounts per page.
 */
export function listLandlords(search?: string, page = 0): Promise<LandlordAccountPage> {
  const params = new URLSearchParams();
  if (search?.trim()) params.set('search', search.trim());
  if (page > 0) params.set('page', String(page));
  const query = params.toString();
  return authJson<LandlordAccountPage>(`${ONBOARDING}/list${query ? `?${query}` : ''}`);
}

export function listPackages(): Promise<PackageOption[]> {
  return authJson<PackageOption[]>(`${ONBOARDING}/packages`);
}

export function getLandlordDetails(accountId: string): Promise<LandlordDetailsResponse> {
  return authJson<LandlordDetailsResponse>(`${ONBOARDING}/${accountId}/details`);
}

export function getLandlordBilling(accountId: string): Promise<LandlordBillingResponse> {
  return authJson<LandlordBillingResponse>(`${ONBOARDING}/${accountId}/billing`);
}

export function changeLandlordPackage(
  accountId: string,
  body: ChangePackageRequest,
): Promise<LandlordDetailsResponse> {
  return authJson<LandlordDetailsResponse>(`${ONBOARDING}/${accountId}/change-package`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function addLandlord(body: OnboardLandlordRequest): Promise<LandlordDetailsResponse> {
  return authJson<LandlordDetailsResponse>(`${ONBOARDING}/add`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function updateLandlord(
  accountId: string,
  body: UpdateLandlordRequest,
): Promise<LandlordDetailsResponse> {
  return authJson<LandlordDetailsResponse>(`${ONBOARDING}/${accountId}`, {
    method: 'PUT',
    body: JSON.stringify(body),
  });
}

// ---------- Package catalogue API ----------

export function listAllPackages(): Promise<PackageView[]> {
  return authJson<PackageView[]>(`${PACKAGES}/list`);
}

export function addPackage(body: PackageRequest): Promise<PackageView> {
  return authJson<PackageView>(`${PACKAGES}/add`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function updatePackage(packageId: string, body: PackageRequest): Promise<PackageView> {
  return authJson<PackageView>(`${PACKAGES}/${packageId}`, {
    method: 'PUT',
    body: JSON.stringify(body),
  });
}

/** The features a package can include. */
export function listPlanFeatures(): Promise<PlanFeatureOption[]> {
  return authJson<PlanFeatureOption[]>(`${PACKAGES}/features`);
}

/** Pushes the package's current features to the landlords already on it. */
export function applyPackageFeatures(packageId: string): Promise<{ updated: number }> {
  return authJson<{ updated: number }>(`${PACKAGES}/${packageId}/features/apply`, { method: 'POST' });
}

// ---------- Add-on catalogue API ----------

export function listAllAddons(): Promise<AddonView[]> {
  return authJson<AddonView[]>(`${ADDONS}/list`);
}

export function addAddon(body: AddonRequest): Promise<AddonView> {
  return authJson<AddonView>(`${ADDONS}/add`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function updateAddon(adonsId: string, body: AddonRequest): Promise<AddonView> {
  return authJson<AddonView>(`${ADDONS}/${adonsId}`, {
    method: 'PUT',
    body: JSON.stringify(body),
  });
}

// ---------- IRS mileage rate API ----------

export function listAllMileageRates(): Promise<MileageRateView[]> {
  return authJson<MileageRateView[]>(`${MILEAGE_RATES}/list`);
}

export function addMileageRate(body: MileageRateRequest): Promise<MileageRateView> {
  return authJson<MileageRateView>(`${MILEAGE_RATES}/add`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function updateMileageRate(mileageRateId: string, body: MileageRateRequest): Promise<MileageRateView> {
  return authJson<MileageRateView>(`${MILEAGE_RATES}/${mileageRateId}`, {
    method: 'PUT',
    body: JSON.stringify(body),
  });
}

// ---------- Contractor API ----------

const PLATFORM_SETTINGS = `${API_BASE}/managehouselease/platform-settings`;

/** The platform-wide contractor in-app payments switch (each contractor still needs their own). */
export interface PlatformToggle {
  enabled: boolean;
  updatedBy: string | null;
  updatedAt: string | null;
}

export function getContractorPaySetting(): Promise<PlatformToggle> {
  return authJson<PlatformToggle>(`${PLATFORM_SETTINGS}/contractor-in-app-payments`);
}

export function setContractorPaySetting(enabled: boolean): Promise<PlatformToggle> {
  return authJson<PlatformToggle>(`${PLATFORM_SETTINGS}/contractor-in-app-payments`, {
    method: 'PUT',
    body: JSON.stringify({ enabled }),
  });
}

export function listAllContractors(): Promise<ContractorView[]> {
  return authJson<ContractorView[]>(`${CONTRACTORS}/list`);
}

export function getContractor(contractorId: string): Promise<ContractorDetailView> {
  return authJson<ContractorDetailView>(`${CONTRACTORS}/${contractorId}`);
}

/** The selectable Business Services, which are rental-service's maintenance categories. */
export function listContractorServiceOptions(): Promise<ContractorServiceOption[]> {
  return authJson<ContractorServiceOption[]>(`${CONTRACTORS}/services`);
}

export function updateContractor(contractorId: string, body: ContractorUpdateRequest): Promise<ContractorDetailView> {
  return authJson<ContractorDetailView>(`${CONTRACTORS}/${contractorId}`, {
    method: 'PUT',
    body: JSON.stringify(body),
  });
}

// ---------- Platform fees ----------

export function listContractorFees(): Promise<ContractorFeeOverview[]> {
  return authJson<ContractorFeeOverview[]>(`${PLATFORM_FEES}/contractors`);
}

export function getContractorFees(contractorId: string): Promise<ContractorFeeDetail> {
  return authJson<ContractorFeeDetail>(`${PLATFORM_FEES}/contractors/${contractorId}`);
}

/** A new override sheet, effective now — jobs already priced keep the sheet they were priced under. */
export function setContractorPricing(contractorId: string, body: PricingSheetRequest): Promise<ContractorFeeDetail> {
  return authJson<ContractorFeeDetail>(`${PLATFORM_FEES}/contractors/${contractorId}/pricing`, {
    method: 'PUT',
    body: JSON.stringify(body),
  });
}

/** Queues the idempotent statement run for a period (yyyy-MM of the run month). Poll the run for the outcome. */
export function reconcileStatements(period: string): Promise<ReconcileRequested> {
  return authJson<ReconcileRequested>(`${PLATFORM_FEES}/statements/reconcile?period=${encodeURIComponent(period)}`, { method: 'POST' });
}

export function listStatements(period: string): Promise<PlatformStatementRow[]> {
  return authJson<PlatformStatementRow[]>(`${PLATFORM_FEES}/statements?period=${encodeURIComponent(period)}`);
}

export function getStatement(invoiceId: string): Promise<PlatformStatementDetail> {
  return authJson<PlatformStatementDetail>(`${PLATFORM_FEES}/statements/${invoiceId}`);
}

export function markStatementPaid(invoiceId: string, note: string | null): Promise<PlatformStatementRow> {
  return authJson<PlatformStatementRow>(`${PLATFORM_FEES}/statements/${invoiceId}/paid`, {
    method: 'POST',
    body: JSON.stringify({ note }),
  });
}

export function voidStatement(invoiceId: string, note: string): Promise<PlatformStatementRow> {
  return authJson<PlatformStatementRow>(`${PLATFORM_FEES}/statements/${invoiceId}/void`, {
    method: 'POST',
    body: JSON.stringify({ note }),
  });
}

export function listStatementRuns(): Promise<StatementRun[]> {
  return authJson<StatementRun[]>(`${PLATFORM_FEES}/runs`);
}

export function getStatementRun(runId: string): Promise<StatementRun> {
  return authJson<StatementRun>(`${PLATFORM_FEES}/runs/${runId}`);
}

export async function waivePlatformFee(feeId: string): Promise<void> {
  const res = await authFetch(`${PLATFORM_FEES}/fees/${feeId}/waive`, { method: 'POST' });
  if (!res.ok) throw new ApiRequestError(res.status, await parseError(res));
}

// ---------- Pricing terms (master pricing sheet + T&C PDF) ----------

export function listPricingTerms(): Promise<PricingTermsVersion[]> {
  return authJson<PricingTermsVersion[]>(PRICING_TERMS);
}

export function listPricingCategories(): Promise<CategoryOption[]> {
  return authJson<CategoryOption[]>(`${PRICING_TERMS}/categories`);
}

/** Multipart: the sheet as a JSON part plus the PDF. Goes through authFetch because authJson forces a JSON content type. */
async function sendPricingTerms(url: string, method: 'POST' | 'PUT', sheet: PricingSheetRequest, file: File | null): Promise<PricingTermsVersion> {
  const form = new FormData();
  form.append('sheet', new Blob([JSON.stringify(sheet)], { type: 'application/json' }));
  if (file) form.append('file', file, file.name);
  const res = await authFetch(url, { method, body: form });
  if (!res.ok) throw new ApiRequestError(res.status, await parseError(res));
  return res.json() as Promise<PricingTermsVersion>;
}

export function createPricingTerms(sheet: PricingSheetRequest, file: File): Promise<PricingTermsVersion> {
  return sendPricingTerms(PRICING_TERMS, 'POST', sheet, file);
}

export function updatePricingTerms(sheetId: string, sheet: PricingSheetRequest, file: File | null): Promise<PricingTermsVersion> {
  return sendPricingTerms(`${PRICING_TERMS}/${sheetId}`, 'PUT', sheet, file);
}

export async function deletePricingTerms(sheetId: string): Promise<void> {
  const res = await authFetch(`${PRICING_TERMS}/${sheetId}`, { method: 'DELETE' });
  if (!res.ok) throw new ApiRequestError(res.status, await parseError(res));
}

/** The T&C PDF as a blob URL (the endpoint needs the bearer, so it cannot be an <iframe src> directly). Revoke it when done. */
export async function pricingTermsFileUrl(sheetId: string): Promise<string> {
  const res = await authFetch(`${PRICING_TERMS}/${sheetId}/file`);
  if (!res.ok) throw new ApiRequestError(res.status, await parseError(res));
  return URL.createObjectURL(await res.blob());
}

// ---------- Contractor billing reports (statements paid, accounts receivable) ----------

export interface ContractorPaymentRow {
  paymentId: string;
  paidAt: string | null;
  contractorId: string;
  contractorName: string;
  invoiceId: string;
  invoiceNumber: string;
  amount: number;
  method: string;
  source: string;
  reference: string | null;
  recordedBy: string | null;
}

export interface ContractorPaymentsPage {
  rows: ContractorPaymentRow[];
  page: number;
  size: number;
  total: number;
  totalAmount: number;
  count: number;
  online: number;
  autopay: number;
  recorded: number;
}

export interface ReceivableRow {
  invoiceId: string;
  invoiceNumber: string;
  contractorId: string;
  contractorName: string;
  periodStart: string;
  periodEnd: string;
  dueDate: string;
  totalAmount: number;
  amountDue: number;
  daysPastDue: number;
  bucket: 'CURRENT' | '1-30' | '31-60' | '61+';
  paymentClearing: boolean;
  autopay: boolean;
  onHold: boolean;
}

export interface Receivables {
  aging: { current: number; days1to30: number; days31to60: number; days61plus: number; total: number; statements: number; contractors: number };
  rows: ReceivableRow[];
}

function billingQuery(params: Record<string, string | number | undefined>): string {
  const q = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => { if (v !== undefined && v !== '') q.set(k, String(v)); });
  const s = q.toString();
  return s ? `?${s}` : '';
}

export function listContractorPayments(p: { from?: string; to?: string; search?: string; page?: number; size?: number }): Promise<ContractorPaymentsPage> {
  return authJson<ContractorPaymentsPage>(`${PLATFORM_FEES}/payments${billingQuery(p)}`);
}

export function getReceivables(): Promise<Receivables> {
  return authJson<Receivables>(`${PLATFORM_FEES}/receivables`);
}

export function listStatementPayments(invoiceId: string): Promise<ContractorPaymentRow[]> {
  return authJson<ContractorPaymentRow[]>(`${PLATFORM_FEES}/statements/${invoiceId}/payments`);
}

/** The statement's invoice PDF as a blob URL for PdfPreview. */
export async function statementPdfUrl(invoiceId: string): Promise<string> {
  const res = await authFetch(`${PLATFORM_FEES}/statements/${invoiceId}/pdf`);
  if (!res.ok) throw new ApiRequestError(res.status, await parseError(res));
  return URL.createObjectURL(await res.blob());
}

/** Downloads a report as a CSV file (the endpoint needs the bearer, so it is fetched, then saved). */
export async function downloadBillingCsv(kind: 'payments' | 'receivables', params: Record<string, string | undefined> = {}): Promise<void> {
  const res = await authFetch(`${PLATFORM_FEES}/${kind}.csv${billingQuery(params)}`);
  if (!res.ok) throw new ApiRequestError(res.status, await parseError(res));
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = kind === 'payments' ? 'contractor-payments.csv' : 'accounts-receivable.csv';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function setBillingHoldOverride(contractorId: string, override: boolean): Promise<{ override: boolean }> {
  return authJson<{ override: boolean }>(`${PLATFORM_FEES}/contractors/${contractorId}/billing-hold-override`, {
    method: 'PUT',
    body: JSON.stringify({ override }),
  });
}

// ---------- Contractor refund requests ----------

export interface RefundRequestView {
  requestId: string;
  status: 'REQUESTED' | 'APPROVED' | 'DECLINED' | 'PROCESSING' | 'REFUNDED' | 'FAILED';
  reason: string;
  note: string | null;
  adminNote: string | null;
  decidedBy: string | null;
  decidedAt: string | null;
  failure: string | null;
  createdAt: string;
  accountId: string;
  landlordName: string | null;
  contractorId: string | null;
  contractorName: string | null;
  maintenanceId: string;
  jobTitle: string | null;
  amount: number | null;
  platformFee: number | null;
  processingFee: number | null;
  method: string | null;
  paymentStatus: string | null;
  paymentIntentId: string | null;
  paidAt: string | null;
}

export function listRefundRequests(status?: string): Promise<RefundRequestView[]> {
  const q = status ? `?status=${encodeURIComponent(status)}` : '';
  return authJson<RefundRequestView[]>(`${REFUND_REQUESTS}${q}`);
}

export function decideRefundRequest(requestId: string, decision: 'approve' | 'decline', adminNote: string): Promise<RefundRequestView> {
  return authJson<RefundRequestView>(`${REFUND_REQUESTS}/${requestId}/${decision}`, {
    method: 'POST',
    body: JSON.stringify({ adminNote: adminNote.trim() || null }),
  });
}

// ---------- Landlord account features ----------

export interface AccountFeatures {
  esignEnabled: boolean;
  rentCollectionEnabled: boolean;
  contractorEnabled: boolean;
  /** AI application review: reads paystubs and the background report, scores applicants Red / Amber / Green. */
  aiReviewEnabled: boolean;
  /** AI maintenance: lets the landlord turn on the autopilot that approves and assigns maintenance requests. */
  aiMaintenanceEnabled: boolean;
  /** Whether the landlord has switched AI maintenance on in their own Settings (read-only here). */
  aiMaintenanceOptIn: boolean;
  /** Plan features on the account's current package (what it joined with). */
  planFeatures: string[];
}

export function getAccountFeatures(accountId: string): Promise<AccountFeatures> {
  return authJson<AccountFeatures>(`${ONBOARDING}/${accountId}/features`);
}

export function updateAccountFeatures(accountId: string, body: Partial<Pick<AccountFeatures, 'esignEnabled' | 'rentCollectionEnabled' | 'aiReviewEnabled' | 'aiMaintenanceEnabled'>>): Promise<AccountFeatures> {
  return authJson<AccountFeatures>(`${ONBOARDING}/${accountId}/features`, { method: 'PUT', body: JSON.stringify(body) });
}

// ---------- Landlord subscriptions (Stripe) ----------

const SUBSCRIPTIONS = `${API_BASE}/managehouselease/subscriptions`;

export interface SubscriptionRow {
  subscriptionId: string;
  accountId: string;
  customerAccountId: string | null;
  landlordName: string | null;
  landlordEmail: string | null;
  planName: string | null;
  status: 'INCOMPLETE' | 'ACTIVE' | 'PAST_DUE' | 'UNPAID' | 'CANCELED';
  renewalPrice: number;
  renewalDate: string | null;
  startedAt: string | null;
  lastPaidAt: string | null;
  cancelAtPeriodEnd: boolean;
  cancelRequested: boolean;
  failureReason: string | null;
  stripeSubscriptionId: string;
  canceledAt: string | null;
  /** A downgrade booked for the renewal. */
  scheduledPlanName: string | null;
  scheduledPrice: number | null;
  scheduledOn: string | null;
  /** Why the landlord cancelled (TOO_EXPENSIVE, MISSING_FEATURES, NOT_USING, SWITCHING_PROVIDER, TEMPORARY, OTHER). */
  cancelReason: string | null;
  cancelComment: string | null;
}

export interface SubscriptionTotals { active: number; monthlyRecurring: number; pastDue: number; renewingIn7Days: number; cancelling: number }
export interface SubscriptionPage { items: SubscriptionRow[]; page: number; size: number; total: number; totals: SubscriptionTotals }
export interface SubscriptionInvoice { billedAt: string; subtotal: number; tax: number; total: number; stripeInvoiceId: string }
export interface SubscriptionDetail { subscription: SubscriptionRow; invoices: SubscriptionInvoice[] }

export function listSubscriptions(status: string, search: string, page: number): Promise<SubscriptionPage> {
  const q = new URLSearchParams({ page: String(page) });
  if (status) q.set('status', status);
  if (search.trim()) q.set('search', search.trim());
  return authJson<SubscriptionPage>(`${SUBSCRIPTIONS}?${q}`);
}

export function getSubscription(id: string): Promise<SubscriptionDetail> {
  return authJson<SubscriptionDetail>(`${SUBSCRIPTIONS}/${id}`);
}

export function cancelSubscription(id: string): Promise<SubscriptionDetail> {
  return authJson<SubscriptionDetail>(`${SUBSCRIPTIONS}/${id}/cancel`, { method: 'POST' });
}

// ---------- Real estate agents ----------

const AGENTS = `${API_BASE}/managehouselease/agents`;

export interface AgentRow {
  agentId: string;
  name: string;
  email: string;
  phone: string;
  companyName: string | null;
  licensedStates: string[];
  insuranceExpiresOn: string;
  status: 'PENDING' | 'ACTIVE' | 'REJECTED' | 'SUSPENDED';
  createdAt: string;
}

export interface AgentDetail {
  agentId: string;
  userId: string;
  status: AgentRow['status'];
  firstName: string;
  middleName: string | null;
  lastName: string;
  email: string;
  phone: string;
  dateOfBirth: string;
  formattedAddress: string | null;
  companyName: string | null;
  taxIdType: 'EIN' | 'SSN';
  taxIdLast4: string;
  dlNumber: string;
  dlState: string;
  insuranceCarrier: string;
  insurancePolicy: string;
  insuranceExpiresOn: string;
  licenses: { state: string; licenseNumber: string; expiresOn: string | null }[];
  documents: { key: string; label: string; fileName: string }[];
  termsVersion: string;
  termsAcceptedAt: string;
  termsIp: string | null;
  rejectionReason: string | null;
  verifiedBy: string | null;
  verifiedAt: string | null;
  createdAt: string;
}

export function listAgents(status?: string): Promise<AgentRow[]> {
  return authJson<AgentRow[]>(`${AGENTS}${status ? `?status=${encodeURIComponent(status)}` : ''}`);
}

export function getAgent(agentId: string): Promise<AgentDetail> {
  return authJson<AgentDetail>(`${AGENTS}/${agentId}`);
}

export function revealAgentTaxId(agentId: string): Promise<{ type: string; value: string }> {
  return authJson(`${AGENTS}/${agentId}/tax-id`, { method: 'POST' });
}

export function decideAgent(agentId: string, action: 'activate' | 'reject' | 'suspend', reason?: string): Promise<AgentDetail> {
  return authJson<AgentDetail>(`${AGENTS}/${agentId}/${action}`, {
    method: 'PUT',
    body: action === 'activate' ? undefined : JSON.stringify({ reason }),
  });
}

/** A document on file, as a blob URL for PdfPreview (images show in the same frame). */
export async function loadAgentDocument(agentId: string, key: string): Promise<string> {
  const res = await authFetch(`${AGENTS}/${agentId}/documents/${key}`);
  if (!res.ok) throw new ApiRequestError(res.status, await parseError(res));
  return URL.createObjectURL(await res.blob());
}

// ---------- Agent agreement (platform terms agents sign at sign-up) ----------

const AGENT_TERMS = `${API_BASE}/managehouselease/agent-terms`;

export interface AgentTermsVersion {
  termsId: string;
  version: number;
  title: string | null;
  effectiveFrom: string;
  state: 'EFFECTIVE' | 'SCHEDULED' | 'SUPERSEDED';
  sizeBytes: number;
  createdBy: string | null;
  createdAt: string;
  signedCount: number;
}

export function listAgentTerms(): Promise<AgentTermsVersion[]> {
  return authJson<AgentTermsVersion[]>(AGENT_TERMS);
}

export async function createAgentTerms(file: File, effectiveDate: string, title: string): Promise<AgentTermsVersion> {
  const body = new FormData();
  body.append('file', file);
  const q = new URLSearchParams({ effectiveDate });
  if (title.trim()) q.set('title', title.trim());
  const res = await authFetch(`${AGENT_TERMS}?${q}`, { method: 'POST', body });
  if (!res.ok) throw new ApiRequestError(res.status, await parseError(res));
  return (await res.json()) as AgentTermsVersion;
}

export async function deleteAgentTerms(termsId: string): Promise<void> {
  const res = await authFetch(`${AGENT_TERMS}/${termsId}`, { method: 'DELETE' });
  if (!res.ok) throw new ApiRequestError(res.status, await parseError(res));
}

export async function loadAgentTermsFile(termsId: string): Promise<string> {
  const res = await authFetch(`${AGENT_TERMS}/${termsId}/file`);
  if (!res.ok) throw new ApiRequestError(res.status, await parseError(res));
  return URL.createObjectURL(await res.blob());
}

// ---------- Landlord agreement (platform terms landlords accept at sign-up) ----------

const LANDLORD_TERMS = `${API_BASE}/managehouselease/landlord-terms`;

export interface LandlordTermsVersion {
  termsId: string;
  version: number;
  title: string | null;
  effectiveFrom: string;
  state: 'EFFECTIVE' | 'SCHEDULED' | 'SUPERSEDED';
  sizeBytes: number;
  createdBy: string | null;
  createdAt: string;
  acceptedCount: number;
}

export function listLandlordTerms(): Promise<LandlordTermsVersion[]> {
  return authJson<LandlordTermsVersion[]>(LANDLORD_TERMS);
}

export async function createLandlordTerms(file: File, effectiveDate: string, title: string): Promise<LandlordTermsVersion> {
  const body = new FormData();
  body.append('file', file);
  const q = new URLSearchParams({ effectiveDate });
  if (title.trim()) q.set('title', title.trim());
  const res = await authFetch(`${LANDLORD_TERMS}?${q}`, { method: 'POST', body });
  if (!res.ok) throw new ApiRequestError(res.status, await parseError(res));
  return (await res.json()) as LandlordTermsVersion;
}

export async function deleteLandlordTerms(termsId: string): Promise<void> {
  const res = await authFetch(`${LANDLORD_TERMS}/${termsId}`, { method: 'DELETE' });
  if (!res.ok) throw new ApiRequestError(res.status, await parseError(res));
}

export async function loadLandlordTermsFile(termsId: string): Promise<string> {
  const res = await authFetch(`${LANDLORD_TERMS}/${termsId}/file`);
  if (!res.ok) throw new ApiRequestError(res.status, await parseError(res));
  return URL.createObjectURL(await res.blob());
}

// ---------- Terms of Service (every user accepts at sign-in; emailed at 2 AM ET after publishing) ----------

const TERMS_OF_SERVICE = `${API_BASE}/managehouselease/terms-of-service`;

export interface TermsOfServiceVersion {
  tosId: string;
  version: number;
  title: string | null;
  summary: string | null;
  effectiveFrom: string;
  state: 'EFFECTIVE' | 'SCHEDULED' | 'SUPERSEDED';
  sizeBytes: number;
  createdBy: string | null;
  createdAt: string;
  acceptedCount: number;
  activeUsers: number;
  emailStatus: 'PENDING' | 'QUEUED' | 'DONE';
  emailedAt: string | null;
  emailsSent: number;
  emailsPending: number;
  emailsFailed: number;
}

export function listTermsOfService(): Promise<TermsOfServiceVersion[]> {
  return authJson<TermsOfServiceVersion[]>(TERMS_OF_SERVICE);
}

export async function createTermsOfService(file: File, effectiveDate: string, title: string, summary: string): Promise<TermsOfServiceVersion> {
  const body = new FormData();
  body.append('file', file);
  if (summary.trim()) body.append('summary', summary.trim());
  const q = new URLSearchParams({ effectiveDate });
  if (title.trim()) q.set('title', title.trim());
  const res = await authFetch(`${TERMS_OF_SERVICE}?${q}`, { method: 'POST', body });
  if (!res.ok) throw new ApiRequestError(res.status, await parseError(res));
  return (await res.json()) as TermsOfServiceVersion;
}

export async function deleteTermsOfService(tosId: string): Promise<void> {
  const res = await authFetch(`${TERMS_OF_SERVICE}/${tosId}`, { method: 'DELETE' });
  if (!res.ok) throw new ApiRequestError(res.status, await parseError(res));
}

export async function loadTermsOfServiceFile(tosId: string): Promise<string> {
  const res = await authFetch(`${TERMS_OF_SERVICE}/${tosId}/file`);
  if (!res.ok) throw new ApiRequestError(res.status, await parseError(res));
  return URL.createObjectURL(await res.blob());
}

// ---------- Tools › Masking test ----------

const TOOLS = `${API_BASE}/managehouselease/tools`;

/** One replacement the masking made. */
export interface MaskChange {
  rule: string;
  category: 'SSN' | 'DATE_OF_BIRTH' | 'ACCOUNT_NUMBER';
  found: string;
  replacedWith: string;
}

/** A document page and how an AI review would send it. */
export interface MaskPagePlan {
  page: number;
  sentAs: 'TEXT' | 'IMAGE' | 'NOT_SENT';
  textChars: number;
}

/** What the AI application review would send for this text or document (nothing is sent or saved). */
export interface MaskPreview {
  mode: 'TEXT' | 'DOCUMENT';
  fileName: string | null;
  fileKind: string;
  skipped: string | null;
  original: string;
  masked: string;
  truncated: boolean;
  totalPages: number;
  pages: MaskPagePlan[];
  images: { page: number; mimeType: string; base64: string }[];
  counts: { ssn: number; dateOfBirth: number; accountNumber: number };
  changes: MaskChange[];
}

/** Runs pasted text or a document through the review's own extraction and masking (rental-service). */
export async function previewMasking(input: { text?: string; file?: File | null; knownSsn?: string; knownDob?: string }): Promise<MaskPreview> {
  const body = new FormData();
  if (input.file) body.append('file', input.file);
  else if (input.text) body.append('text', input.text);
  if (input.knownSsn?.trim()) body.append('knownSsn', input.knownSsn.trim());
  if (input.knownDob?.trim()) body.append('knownDob', input.knownDob.trim());
  const res = await authFetch(`${TOOLS}/masking-preview`, { method: 'POST', body });
  if (!res.ok) throw new ApiRequestError(res.status, await parseError(res));
  return (await res.json()) as MaskPreview;
}

// ---------- Housing codes (ai-service: the housing-code library behind lease compliance checks) ----------
// Served by ai-service under /managehouselease/legal/v1 on the same API host (nginx; Vite proxies it in dev),
// so the admin cookie reaches it. Its errors are {detail}, not {errorCode, errorDescription}.

const LEGAL = `${API_BASE}/managehouselease/legal/v1`;

export type JurisdictionLevel = 'FEDERAL' | 'STATE' | 'CITY';
export type LegalDocStatus = 'UPLOADED' | 'EXTRACTING' | 'REVIEW' | 'PUBLISHED' | 'FAILED' | 'RETIRED';
export type LegalRuleStatus = 'DRAFT' | 'APPROVED' | 'REJECTED';

export interface Jurisdiction {
  id: string;
  level: JurisdictionLevel;
  state: string | null;
  city: string | null;
  name: string;
  aliases: string[];
  rulesetVersion: number;
  documents: number | null;
  published: number | null;
  approvedRules: number | null;
  draftRules: number | null;
}

export interface LegalDocument {
  id: string;
  jurisdiction_id: string;
  title: string;
  citation: string | null;
  source_url: string | null;
  effective_date: string | null;
  file_name: string;
  status: LegalDocStatus;
  status_note: string | null;
  sections: number;
  relevant_sections: number;
  input_tokens: number;
  output_tokens: number;
  cost_usd: number;
  model: string | null;
  trace_id: string | null;
  uploaded_by: string | null;
  created_at: number;
  published_at: number | null;
  published_by: string | null;
}

export interface LegalRule {
  id: string;
  document_id: string;
  topic: string;
  kind: 'LIMIT' | 'REQUIREMENT' | 'PROHIBITION' | 'DISCLOSURE';
  statement: string;
  parameters: Record<string, number>;
  section_ref: string | null;
  quote: string;
  note: string | null;
  status: LegalRuleStatus;
  reviewed_by: string | null;
  reviewed_at: number | null;
}

export interface AgentRun {
  id: string;
  agent: string;
  version: string | null;
  status: string;
  model: string | null;
  input_tokens: number;
  output_tokens: number;
  cost_usd: number;
  ms: number;
  output: unknown;
  error: string | null;
  langsmith_run_id: string | null;
  langsmith_trace_id: string | null;
  created_at: number;
}

export interface LegalTopic { key: string; label: string; params: string[] }

export interface LegalDocumentDetail {
  document: LegalDocument;
  jurisdiction: Jurisdiction & { ruleset_version?: number };
  rules: LegalRule[];
  agentRuns: AgentRun[];
}

async function legalJson<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await authFetch(`${LEGAL}${path}`, {
    ...init,
    headers: init.body instanceof FormData ? (init.headers ?? {}) : { 'Content-Type': 'application/json', ...(init.headers ?? {}) },
  });
  if (!res.ok) {
    let detail = '';
    try { detail = String((await res.json())?.detail ?? ''); } catch { /* not JSON */ }
    throw new ApiRequestError(res.status, {
      errorCode: `LEGAL_${res.status}`,
      errorDescription: detail || (res.status === 503 ? 'The housing-code library is not available right now.' : `HTTP ${res.status}`),
    });
  }
  return (await res.json()) as T;
}

export function listJurisdictions(): Promise<{ jurisdictions: Jurisdiction[] }> {
  return legalJson('/jurisdictions');
}

export function setJurisdictionAliases(id: string, aliases: string[]): Promise<Jurisdiction> {
  return legalJson(`/jurisdictions/${id}/aliases`, { method: 'PUT', body: JSON.stringify({ aliases }) });
}

export function listLegalDocuments(jurisdictionId?: string): Promise<{ documents: LegalDocument[] }> {
  return legalJson(`/documents${jurisdictionId ? `?jurisdictionId=${encodeURIComponent(jurisdictionId)}` : ''}`);
}

export interface LegalUpload {
  file: File;
  level: JurisdictionLevel;
  state?: string;
  city?: string;
  title: string;
  citation?: string;
  sourceUrl?: string;
  effectiveDate?: string;
}

export function uploadLegalDocument(u: LegalUpload): Promise<LegalDocument> {
  const body = new FormData();
  body.append('file', u.file);
  body.append('level', u.level);
  body.append('title', u.title.trim());
  if (u.state) body.append('state', u.state);
  if (u.city?.trim()) body.append('city', u.city.trim());
  if (u.citation?.trim()) body.append('citation', u.citation.trim());
  if (u.sourceUrl?.trim()) body.append('sourceUrl', u.sourceUrl.trim());
  if (u.effectiveDate) body.append('effectiveDate', u.effectiveDate);
  return legalJson('/documents', { method: 'POST', body });
}

export function getLegalDocument(id: string): Promise<LegalDocumentDetail> {
  return legalJson(`/documents/${id}`);
}

export async function loadLegalDocumentFile(id: string): Promise<string> {
  const res = await authFetch(`${LEGAL}/documents/${id}/file`);
  if (!res.ok) throw new ApiRequestError(res.status, await parseError(res));
  return URL.createObjectURL(await res.blob());
}

export function legalDocumentAction(id: string, action: 'reread' | 'publish' | 'retire'): Promise<LegalDocument> {
  return legalJson(`/documents/${id}/${action}`, { method: 'POST' });
}

export function editLegalRule(id: string, changes: Partial<{ statement: string; parameters: Record<string, number>;
  topic: string; kind: string; sectionRef: string }>): Promise<LegalRule> {
  return legalJson(`/rules/${id}`, { method: 'PATCH', body: JSON.stringify(changes) });
}

export function reviewLegalRules(ruleIds: string[], status: LegalRuleStatus): Promise<{ updated: number }> {
  return legalJson('/rules/review', { method: 'POST', body: JSON.stringify({ ruleIds, status }) });
}

export function listLegalTopics(): Promise<{ topics: LegalTopic[]; kinds: string[] }> {
  return legalJson('/topics');
}
