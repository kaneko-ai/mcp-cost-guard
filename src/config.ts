/**
 * Runtime configuration for the static site.
 *
 * The optional secondary call-to-action links to a hosted CI/multi-repo audit
 * offering. It is intentionally NOT hardcoded: set VITE_APIFY_ACTOR_URL at build
 * time once the listing is live and verified. Until then the placeholder below
 * is used and the UI renders the CTA without a link.
 */
export const APIFY_ACTOR_URL_PLACEHOLDER = 'TODO_SET_LIVE_APIFY_URL_AFTER_12_28_PUBLISH';

export const APIFY_ACTOR_URL: string =
  (import.meta.env?.VITE_APIFY_ACTOR_URL as string | undefined)?.trim() || APIFY_ACTOR_URL_PLACEHOLDER;

/** Returns a safe https URL, or null while the placeholder is in place. */
export function ctaHref(url: string = APIFY_ACTOR_URL): string | null {
  return /^https:\/\/[^\s"'<>]+$/.test(url) ? url : null;
}
