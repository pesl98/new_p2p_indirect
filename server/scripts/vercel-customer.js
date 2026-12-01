#!/usr/bin/env node
/**
 * Push per-environment Turso credentials and minted secrets to a linked
 * Vercel project and redeploy. Dry-run by default. Dry-run does not mint
 * secrets and never prints values. Never seeds.
 *
 *   npm run vercel:customer -- --slug acme
 *   npm run vercel:customer -- --slug acme --apply
 */
import { runVercelCustomerCli } from '../src/vercelCustomer.js';

const code = await runVercelCustomerCli({
  argv: process.argv.slice(2)
});
process.exit(code);
