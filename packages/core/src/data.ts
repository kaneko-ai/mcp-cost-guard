import catalogJson from '../../../src/data/server_catalog.json';
import pricingJson from '../../../src/data/model_pricing.json';
import type { AuditData } from './audit';
import type { PricingTable, ServerCatalog } from './types';

function deepFreeze<T>(value: T): Readonly<T> {
  if (value === null || typeof value !== 'object') return value;
  if (!Object.isFrozen(value)) {
    Object.freeze(value);
  }
  for (const prop of Object.getOwnPropertyNames(value)) {
    const child = (value as Record<string, unknown>)[prop];
    if (child !== null && typeof child === 'object' && !Object.isFrozen(child)) {
      deepFreeze(child);
    }
  }
  return value;
}

/** Bundled default data (deep-frozen to prevent runtime tampering). Canonical files live in src/data/. */
export const defaultPricing: PricingTable = deepFreeze(pricingJson as PricingTable);
export const defaultCatalog: ServerCatalog = deepFreeze(catalogJson as ServerCatalog);
export const defaultData: AuditData = Object.freeze({ pricing: defaultPricing, catalog: defaultCatalog });
