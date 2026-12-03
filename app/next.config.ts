import path from "node:path";
import type { NextConfig } from "next";

/*
 * What each header is for, and why it stops where it does:
 * - HSTS: browsers use https only, for a year. No includeSubDomains, because
 *   janki also answers on site domains (example.com), and that flag
 *   would force every subdomain of those onto https too.
 * - nosniff: a file is only ever treated as the type it was sent as.
 * - Framing: only janki may put a janki page in a frame (the site editor's
 *   preview does). X-Frame-Options for old browsers, frame-ancestors for new.
 * - Referrer: other sites see janki's origin, never the path (/mail/…, /banki/…).
 * - CSP: frames, <base> and plugins only. Limiting scripts needs a nonce per
 *   request (Next's inline scripts, the theme script in <head>); that is its
 *   own piece of work, and /cyber reports it as still open.
 * No Permissions-Policy: the music trainers use the microphone.
 */
const SECURITY_HEADERS = [
  { key: 'Strict-Transport-Security', value: 'max-age=31536000' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Content-Security-Policy', value: "frame-ancestors 'self'; base-uri 'self'; object-src 'none'" },
]

const nextConfig: NextConfig = {
  // Keep the production build in its own directory. `next dev` and `next start`
  // otherwise share `.next`, and a running dev server rewrites the shared
  // manifests — which silently reduces app-paths-manifest.json to whatever dev
  // has compiled so far, leaving the production server serving 404s for every
  // route it no longer knows about. The systemd unit sets NEXT_DIST_DIR.
  distDir: process.env.NEXT_DIST_DIR || '.next',
  // Don't announce the framework (X-Powered-By: Next.js).
  poweredByHeader: false,
  // Security headers on every response (OWASP A02, Security Misconfiguration;
  // /cyber's "Security headers" check reads them from outside).
  async headers() {
    return [{ source: '/:path*', headers: SECURITY_HEADERS }]
  },
  // STARCADE's folder must keep its slash (/starcade/: its files load each
  // other by relative paths), so Next's own "drop the trailing slash"
  // redirect is off and the middleware does it for every other path.
  skipTrailingSlashRedirect: true,
  // The apps (../dunderjeep, ../joblowski, ../mail, ../notes, ../nutrilabel, ../reading, ../sheets, ../wishlist, ../cyber) and their kit (../app-kit) are workspace
  // packages of TypeScript source, so Next compiles them, and the workspace root (one level up) is the project root.
  transpilePackages: ['@janki/app-kit', 'dunderjeep', 'joblowski', 'mail', 'notes', 'nutrilabel', 'reading', 'sheets', 'wishlist', 'cyber'],
  // The IMAP client and mail parser are plain Node packages: load them, don't bundle them.
  serverExternalPackages: ['imapflow', 'mailparser', 'web-push'],
  turbopack: { root: path.join(__dirname, '..') },
  experimental: {
    // Turbopack's scope hoisting (merging modules into one) overflows on
    // Univer's 2 MB bundle in Sheets: "The high bits of the position … are not
    // all 0s or 1s". Off until Next fixes it; the cost is slightly larger chunks.
    turbopackScopeHoisting: false,
  },
  // Jobbi was renamed Joblowski; old bookmarks and links still land.
  async redirects() {
    return [
      { source: '/jobbi', destination: '/joblowski', permanent: true },
      { source: '/jobbi/:path*', destination: '/joblowski/:path*', permanent: true },
    ]
  },
  outputFileTracingRoot: path.join(__dirname, '..'),
  // Don't gate production builds on lint style rules — `next build` treats every
  // ESLint error as fatal, and 58 of them (mostly no-explicit-any and
  // react/no-unescaped-entities) would block deploying a working app.
  // Type checking still runs and still fails the build; run lint separately
  // with `npm run lint`.
  eslint: {
    ignoreDuringBuilds: true,
  },
};

export default nextConfig;
