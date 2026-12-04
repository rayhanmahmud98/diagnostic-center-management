export interface ApiResponse<T> {
  ok: true;
  data: T;
  meta?: {
    page?: number;
    pageSize?: number;
    total?: number;
    totalPages?: number;
  };
}

export interface ApiErrorResponse {
  ok: false;
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export interface AuthenticatedUser {
  id: string;
  username: string;
  email: string | null;
  fullName: string;
  employeeId: string | null;
  department: string | null;
  designation: string | null;
  roles: Array<{ id: string; code: string; name: string }>;
  permissions: string[];
  mustChangePassword: boolean;
}

export interface AuthSessionState {
  authenticated: boolean;
  user: AuthenticatedUser | null;
  csrfToken: string | null;
  needsBootstrapAdmin: boolean;
  dbAvailable: boolean;
  dbError?: string;
}

export interface SystemSettingsMap {
  center_name: string;
  center_tagline: string;
  center_address: string;
  center_phone: string;
  center_email: string;
  center_website: string;
  report_footer_note: string;
  invoice_footer_note: string;
  patient_id_prefix: string;
  invoice_prefix: string;
  order_prefix: string;
  sample_prefix: string;
  currency_code: string;
  currency_symbol: string;
  timezone: string;
  working_hours: string;
  payment_methods: string[];
  notifications_enabled: boolean;
  low_stock_alert_enabled: boolean;
  expiry_alert_days: number;
}
