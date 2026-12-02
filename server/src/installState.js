/**
 * Read-only view of a customer database: schema tables, org skeleton, users.
 * Callers open the database with migrate:false. This module does not write.
 */

import { currentFiscalYear } from './fiscalYear.js';
import { collectDbHealth } from './provision.js';

export function alreadyInstalledLine(thing) {
  return `already installed: ${thing}`;
}

/**
 * @param {Array<{ step: string, status: string }>} rows
 */
export function formatInstallSummary(rows = []) {
  const lines = ['Install summary', 'step | status'];
  for (const row of rows) {
    if (!row || !row.step) continue;
    lines.push(`${row.step} | ${row.status}`);
  }
  return `${lines.join('\n')}\n`;
}

export function summaryHasFailure(rows = []) {
  return rows.some((row) => String(row?.status || '').startsWith('failed'));
}

/**
 * Schema is "installed" when sqlite_master lists every table applySchema
 * creates (schema.sql plus the db.js migrations). There is no separate
 * schema_migrations table. Org is installed when every requested department
 * code has a budget row for the fiscal year. Admin is installed when users > 0.
 */
export async function readCustomerInstall(db, {
  departments = [],
  fiscalYear = currentFiscalYear()
} = {}) {
  const health = await collectDbHealth(db);
  let orgInstalled = false;
  if (health.migrated && departments.length) {
    orgInstalled = true;
    for (const dept of departments) {
      const existing = await db.prepare(
        `SELECT id FROM departments WHERE code = ?`
      ).get(dept.code);
      if (!existing) {
        orgInstalled = false;
        break;
      }
      const budget = await db.prepare(
        `SELECT id FROM budgets WHERE department_id = ? AND fiscal_year = ?`
      ).get(existing.id, fiscalYear);
      if (!budget) {
        orgInstalled = false;
        break;
      }
    }
  }
  return {
    schemaInstalled: Boolean(health.migrated),
    adminInstalled: health.userCount > 0,
    userCount: health.userCount,
    orgInstalled,
    fiscalYear,
    health
  };
}
