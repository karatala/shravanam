/**
 * Automatic HTTPS upgrade, as in browsers: a plain http:// address becomes the same https:// address. Many sites still put
 * http:// in links and redirects (audioveda.ru redirects to http:// after sign-in) but serve the same pages over HTTPS.
 * Other schemes and addresses with a port other than 80 stay unchanged, so the caller still refuses them.
 */
export function httpsUpgrade(value: string): string {
  const match = /^http:\/\/([^/?#:]*)(:80)?(?=[/?#]|$)/i.exec(value);
  return match ? "https://" + match[1] + value.slice(match[0].length) : value;
}

/**
 * The plain http:// address to try when the https:// address cannot connect at all (connection refused, TLS error).
 * Use it only after a failed HTTPS attempt, never instead of one. An HTTP answer such as 404 or 403 is not a reason to fall back.
 * Cookies of site-session parsers never go over HTTP: siteSessionAllowed accepts only https:// addresses.
 */
export function httpFallback(value: string): string | null {
  const match = /^https:\/\/([A-Za-z0-9.-]+)(?=[/?#]|$)/i.exec(value);
  return match ? "http://" + match[1] + value.slice(match[0].length) : null;
}
