import { ctaHref } from '../config';

/**
 * Single centralized checkout configuration for the primary immediate offer
 * (2026-12-29 to 2027-01-10 first-revenue window).
 *
 * Set VITE_CHECKOUT_URL at Cloudflare Pages build time to an exact
 * credential-free https:// checkout URL. When unset, the UI safely falls back
 * to the offline CLI quick-start without rendering a broken payment link.
 */
export const PRIMARY_KIT_PRICE_USD = 19;
export const PRIMARY_KIT_PRICE_JPY_EST = 2980;
export const PRIMARY_KIT_TITLE =
  '2027-01-12 Verified Cache-Defense Config Kit & Offline Audit Pack ($19 one-time)';
export const CHECKOUT_FALLBACK_TEXT =
  '12/29 release in preparation -- try the free offline CLI first ($19 one-time kit)';
export const CHECKOUT_LIVE_TEXT =
  'Get Verified Cache-Defense Kit ($19 one-time)';
export const WAITLIST_NOTE =
  'Multi-repo CI Defense Kit ($99/mo): Waitlist only -- rolling onboarding after 2027-01-20. For immediate 2027-01-12 protection, use the free offline CLI above or the $19 one-time config pack.';

export const RAW_CHECKOUT_URL: string =
  (import.meta.env?.VITE_CHECKOUT_URL as string | undefined)?.trim() || '';

/** Returns a validated credential-free https:// checkout URL, or null when unset. */
export function checkoutHref(raw: string = RAW_CHECKOUT_URL): string | null {
  return ctaHref(raw);
}
