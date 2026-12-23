export const headers={"Cache-Control":"private, no-store","X-Robots-Tag":"noindex, nofollow","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff","X-Frame-Options":"DENY"};
export const htmlHeaders={...headers,"Content-Type":"text/html; charset=utf-8",
  "Content-Security-Policy":"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src https://www.devreemakelaardij.nl/wp-content/uploads/; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"};
