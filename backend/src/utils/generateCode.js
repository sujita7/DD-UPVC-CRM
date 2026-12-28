/**
 * Generate the next sequential business code (e.g. CUST-0001, QT-2026-0001)
 * by finding the highest existing numeric suffix rather than counting rows.
 * Prevents duplicate-key collisions when older records have been deleted.
 */
export async function generateNextCode(Model, field, prefix, padLen = 4) {
  const rows = await Model.find({}).select(field).lean();
  let maxNum = 0;
  for (const row of rows) {
    const val = String(row?.[field] || "");
    if (!val.startsWith(prefix)) continue;
    const suffix = val.slice(prefix.length);
    const num = parseInt(suffix, 10);
    if (!Number.isNaN(num) && num > maxNum) {
      maxNum = num;
    }
  }
  return `${prefix}${String(maxNum + 1).padStart(padLen, "0")}`;
}
