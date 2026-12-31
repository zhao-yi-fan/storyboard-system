export async function ensureVolcBillSchema(pool: { query(sql: string): Promise<unknown> }) {
  await pool.query(`CREATE TABLE IF NOT EXISTS volc_bill_months (
 period CHAR(7) NOT NULL PRIMARY KEY,
 daily_json JSON NULL,
 synced_at DATETIME NULL,
 failed_at DATETIME NULL
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
}
