export interface AppSettings {
  society_name: string;
  tower_name: string;
  society_address: string;
  registration_number: string;
  society_logo: string;
  receipt_background: string;
  signatory_name: string;
  signatory_designation: string;
  default_payment_purpose: string;
  default_payment_mode: 'Cash' | 'Cheque' | 'Online' | string;
  starting_receipt_number: string;
  date_format: string;
  currency_format: string;
  admin_username: string;
  auth_enabled: string;
  smtp_host?: string;
  smtp_port?: string;
  smtp_secure?: string;
  smtp_user?: string;
  smtp_pass?: string;
  smtp_pass_configured?: boolean;
  smtp_from_name?: string;
  email_subject_template?: string;
}

export interface Flat {
  id: number;
  flat_number: string;
  owner_name: string;
  phone: string;
  email: string;
  share_certificate_number: string;
  floor: string;
  area_sqft: number;
  monthly_maintenance: number;
  is_active: number;
  notes: string;
  receipt_count?: number;
  total_paid?: number;
  created_at: string;
  updated_at: string;
}

export interface Receipt {
  id: number;
  receipt_number_int: number;
  receipt_number: string;
  transaction_id: number;
  flat_number: string;
  owner_name: string;
  period_month: number;
  period_year: number;
  period_label: string;
  payment_date: string;
  payment_purpose: string;
  amount: number;
  amount_in_words: string;
  payment_mode: 'Cash' | 'Cheque' | 'Online';
  transaction_ref: string;
  pdf_filename: string;
  pdf_path: string;
  is_revision: number;
  revised_from_receipt_id: number | null;
  revision_reason: string;
  status: 'ISSUED' | 'REVISED';
  print_count: number;
  email_to?: string;
  email_status?: 'PENDING' | 'SENT' | 'FAILED';
  email_sent_at?: string;
  email_error?: string;
  created_at: string;
}

export interface ValidatedExcelRow {
  rowNumber: number;
  flatNumber: string;
  ownerName: string;
  amount: number;
  amountRaw: string;
  amountInWords: string;
  paymentMode: string;
  transactionRef: string;
  email?: string;
  valid: boolean;
  excluded: boolean;
  errors: string[];
  warnings: string[];
}

export interface ColumnMap {
  flatNumber: string;
  ownerName: string;
  amount: string;
  paymentMode: string;
  transactionRef: string;
  email?: string;
}

export interface ReceiptBatch {
  id: number;
  period_month: number;
  period_year: number;
  period_label: string;
  payment_date: string;
  total_receipts: number;
  total_amount: number;
  zip_filename: string;
  report_filename: string;
  created_at: string;
}

export interface AuditLog {
  id: number;
  entity_type: string;
  entity_id: string;
  action: string;
  summary: string;
  before_json: string | null;
  after_json: string | null;
  actor: string;
  created_at: string;
}

export interface BuilderDocument {
  id: number;
  title: string;
  original_filename: string;
  stored_filename: string;
  file_path: string;
  mime_type: string;
  file_size: number;
  category: string;
  uploaded_by: string;
  created_at: string;
  updated_at: string;
}

export interface Administrator {
  id: number;
  username: string;
  full_name: string;
  email: string;
  role: 'SUPER_ADMIN' | 'ADMIN';
  is_active: number;
  created_at: string;
  updated_at: string;
}
