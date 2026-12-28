# Launching Logiveil — Website on Google + Android App on Play Store

Everything in the codebase is already wired for launch:
- **Owner Role**: The **very first account you register** on a fresh Logiveil database automatically becomes the **Owner** (`👑 Owner` badge + full access to the **Owner Console** for reports, user suspension, moderator roles, and site-wide announcements).
- **Google Play Store UGC Safety Requirements**: In-app **Report Post/User**, **Block User**, **Delete My Account**, **Privacy Policy**, **Terms of Service**, and **Community Guidelines**.
- **SEO & Google Search**: Open Graph + Twitter cards, JSON-LD `WebApplication` schema, `public/robots.txt`, and dynamic `/sitemap.xml`.
- **PWA + Android Packaging**: `public/manifest.webmanifest`, `public/sw.js`, `public/icon-192.png`, `public/icon-512.png`, `capacitor.config.json`, `Dockerfile`, and `.env.example`.

---

## 1. Put Logiveil Live on a Real Domain (Required for Google & Play Store)

1. Push this project folder to a GitHub repository.
2. Deploy using the included `Dockerfile` on a host with a **persistent disk** (for `server/logiveil.db` and `server/uploads/`), such as:
   - **Railway** (easiest: connect GitHub repo, attach a Volume mounted at `/app/server`)
   - **Render** (Web Service using Docker + Persistent Disk mounted at `/app/server`)
   - **Fly.io** (`fly launch` + persistent volume)
3. Immediately visit your live URL and **create your own account first** — you automatically become the **Owner**!
4. Buy a custom domain (e.g., `logiveil.com` on Cloudflare/Namecheap/Google Domains) and point it to your deployed app so you get free **HTTPS**.
5. Replace the placeholder email `support@logiveil.com` inside `src/components/LegalModal.jsx` with your real support email.

> **Scaling tip:** When Logiveil grows beyond thousands of active users, swap SQLite for **PostgreSQL** and local `server/uploads/` for **Cloudflare R2** or **AWS S3** so uploads and data scale across multiple servers.

---

## 2. Get Logiveil Appearing on Google Search

1. Go to **[Google Search Console](https://search.google.com/search-console)** and add your live domain (`https://logiveil.com`).
2. Verify ownership using the DNS TXT record.
3. Under **Sitemaps**, submit: `https://logiveil.com/sitemap.xml`
4. Use **URL Inspection → Request Indexing** on your homepage (`https://logiveil.com/`).
5. Share links to Logiveil so Google discovers and ranks it faster (usually appears within days to 2 weeks).

---

## 3. Publish Logiveil as an Android App on Google Play Store

You have **two great paths** (both already configured here):

### Path A: Capacitor Native Android Wrapper (Recommended)
1. Install Android Studio on your computer.
2. In this project folder, run:
   ```powershell
   npm.cmd install @capacitor/core @capacitor/cli @capacitor/android
   npm.cmd run build
   npx cap add android
   npx cap sync
   npx cap open android
   ```
   *(Point `capacitor.config.json` → `server.url` to your live `https://logiveil.com` URL so API calls, uploads, and live updates always talk to your live server!)*
3. In Android Studio: **Build → Generate Signed Bundle / APK → Android App Bundle (`.aab`)**.
4. Create a **Google Play Console** developer account (\$25 one-time fee).
5. Upload the `.aab`, add app screenshots, your `icon-512.png` icon, a 1024×500 feature graphic, complete the **Data Safety** form, and paste your live Privacy Policy URL.
6. Run Google's closed testing requirement (12 testers for 14 days for new personal accounts), then publish to Production!

### Path B: Bubblewrap (Trusted Web Activity / TWA)
Because Logiveil already has a full PWA manifest, service worker, and 192/512 PNG icons, you can also package it cleanly with Google's Bubblewrap CLI (`npx @bubblewrap/cli init --manifest=https://logiveil.com/manifest.webmanifest`).
