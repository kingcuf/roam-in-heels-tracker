/**
 * STAY READY — the page a caretaker opens on their phone.
 *
 * The whole app is src/stayready.html, bundled into the Worker as text (see
 * the [[rules]] block in wrangler.toml). Keeping it a real .html file rather
 * than a template literal in JS means its own `${...}` and backticks need no
 * escaping, and an editor still treats it as HTML.
 *
 * It is served when the Worker is hit with no `action` at all, so the custom
 * domain's root is the app while every existing `?action=…` call is untouched.
 * The page is public — it contains no data, only the sign-in form; everything
 * it then shows comes from the same rights-checked API as every other client.
 */
import HTML from './stayready.html';

export function stayReadyPage(url) {
  return new Response(HTML, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      /* Revalidate on every load: the app is small, and a cached shell that
         outlives an API change is a support call from someone standing in a
         flat with a phone. */
      'Cache-Control': 'no-cache',
      'X-Robots-Tag': 'noindex, nofollow',
      /* The page only ever talks to its own origin. */
      'Content-Security-Policy':
        "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; " +
        "script-src 'self' 'unsafe-inline'; connect-src 'self'; form-action 'none'; frame-ancestors 'none'",
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
