/**
 * Automatic HTTPS upgrade, as in browsers: a plain http:// address becomes the same https:// address. Many sites still put
 * http:// in links and redirects (audioveda.ru redirects to http:// after sign-in) but serve the same pages over HTTPS.
 * Other schemes and addresses with a port other than 80 stay unchanged, so the caller still refuses them.
 */
export function httpsUpgrade(value: string): string {
  const match = /^http:\/\/([^/?#:]*)(:80)?(?=[/?#]|$)/i.exec(value);
  return match ? "https://" + match[1] + value.slice(match[0].length) : value;
}
