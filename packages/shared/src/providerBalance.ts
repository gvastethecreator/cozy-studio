// A temporary rate limit can mention quota and link to a billing page.
export function isProviderBalanceExhausted(detail: string) {
  if (/\b(?:insufficient_quota|billing_hard_limit_reached)\b/i.test(detail)) return true;
  if (
    /\b(?:rate[ _-]limit(?:ed|_exceeded)?|per (?:second|minute|hour)|temporar(?:y|ily))\b/i.test(
      detail,
    )
  )
    return false;
  return (
    /\binsufficient[ _-](?:credits?|balance|funds|quota)\b/i.test(detail) ||
    /\b(?:no|not enough) (?:remaining )?(?:credits|funds|balance)\b/i.test(detail) ||
    /\b(?:credits?|balance|quota)(?: (?:is |are )?|_)(?:depleted|exhausted)\b/i.test(detail) ||
    /\b(?:out of credits|no remaining quota|no quota left)\b/i.test(detail)
  );
}
