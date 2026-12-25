import catalogJson from '../../../src/data/server_catalog.json';
import pricingJson from '../../../src/data/model_pricing.json';
import type { AuditData } from './audit';
import type { PricingTable, ServerCatalog } from './types';

/** Bundled default data. The canonical files live in src/data/. */
export const defaultPricing = pricingJson as PricingTable;
export const defaultCatalog = catalogJson as ServerCatalog;
export const defaultData: AuditData = { pricing: defaultPricing, catalog: defaultCatalog };
