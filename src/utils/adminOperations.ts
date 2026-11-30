export interface AdminOverview {
  asOf: string; collectingSince: string;
  totals: { users: number; verified: number; pages: number; deletedPages: number; unusedCodes: number };
  window: { newUsers: number; activeCreators: number; newPages: number; jobs: number; completed: number; failed: number; cancelled: number; activeJobs: number; averageSeconds: number | null };
  trend: { day: string; users: number; pages: number; jobs: number }[];
  models: { model: string; jobs: number; completed: number; failed: number }[];
  service: { runtime: 'local' | 'netlify'; database: boolean; aiConfigured: boolean; adminConfigured: boolean; asyncGeneration: boolean; metricsRetentionDays: number };
}
export interface AdminUser { id: string; email: string; created_at: string; email_confirmed_at: string | null; last_sign_in_at: string | null; last_design_at: string | null; pages: number }
export interface AdminPage { id: string; user_id: string; email: string; title: string; created_at: string; updated_at: string; deleted_at: string | null }
export interface AdminJob { id: string; user_id: string; email: string; status: string; input_mode: string; model: string | null; created_at: string; failure_category: string | null; seconds: number | null; stale: boolean }
export interface AdminList<T> { total: number; items: T[] }

// Spreadsheet applications treat formula prefixes as executable even in quoted CSV cells.
export function adminCsv(rows: readonly (readonly unknown[])[]) {
  return '\uFEFF' + rows.map(row => row.map(value => {
    let text = String(value ?? '');
    if (/^[\s\u0000-\u001f]*[=+@-]/.test(text) || /^[\t\r\n]/.test(text)) text = "'" + text;
    return `"${text.replace(/"/g, '""')}"`;
  }).join(',')).join('\r\n');
}
