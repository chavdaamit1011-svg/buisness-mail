# SMPT-Server — Enterprise Business Mail Platform

A Gmail-style business webmail client, admin portal, and mail engine built with **Next.js (App Router)**, **PostgreSQL**, **Redis**, **Nodemailer (SMTP)**, and **ImapFlow (IMAP)** — designed to run locally during development and deploy onto **AWS EC2 (Ubuntu + Postfix + Dovecot + Rspamd)**.

---

## 1. Current Architecture & How It Works

```text
Next.js Frontend (Port 3333)
 ├── /                → Gmail-style Business Webmail (Live IMAP Inbox + SMTP Compose)
 ├── /admin           → Admin Portal (Health, Virtual Domains, Live DNS Verify, Mailboxes)
 └── /login           → Mailbox Authentication (JWT Cookie + bcrypt)
        │
        ▼
Backend Services (lib/ & app/api/)
 ├── PostgreSQL       → virtual_domains, virtual_users, virtual_aliases, dkim_keys, mail_logs
 ├── Redis            → Daily IP warm-up rate limiter (warmup:daily:<email>:<date>)
 ├── SMTP (Nodemailer)→ Outbound mail dispatch (Ethereal locally → Postfix :587 on EC2)
 ├── IMAP (ImapFlow)  → Inbound inbox sync (Ethereal locally → Dovecot :993 on EC2)
 └── DNS (dns.promises)→ Live MX, SPF, DKIM, and DMARC record verification
```

### Key Files
- `db/schema.sql` — Core PostgreSQL schema (`virtual_domains`, `virtual_users`, `virtual_aliases`, `dkim_keys`, `mail_logs`)
- `db/migrate.mjs` — Migration runner (`node db/migrate.mjs`)
- `docker-compose.yml` — Optional local Docker stack (PostgreSQL 16 + Redis 7 + Mailpit)
- `lib/config/db.ts` & `lib/config/redis.ts` — Database pool & Upstash REST / TCP Redis client
- `lib/services/` — `smtp.service.ts`, `imap.service.ts`, `dns.service.ts`, `auth.service.ts`
- `app/api/` — `/api/health`, `/api/domains`, `/api/domains/verify`, `/api/users`, `/api/auth/login`, `/api/mail/inbox`, `/api/send-mail`

---

## 2. Credential Sources (Where Each Service Comes From)

> **Security Note:** Never commit `.env.local` or real secrets to GitHub. Store all real credentials in `.env.local` (which is gitignored). Use `.env.example` as a template.

| Service | Purpose | Website / Source | Env Variable(s) in `.env.local` |
| :--- | :--- | :--- | :--- |
| **PostgreSQL** | Domains, mailboxes, aliases, mail logs | **Neon** (`https://neon.tech`) → Project → **Connect** → Connection String | `DATABASE_URL` |
| **Redis** | IP warm-up daily rate limiter & cache | **Upstash** (`https://upstash.com`) → Redis DB → **Details → REST API** | `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` (or `REDIS_URL`) |
| **Test SMTP / IMAP** | Local dev email sending & inbox testing | **Ethereal Email** (`https://ethereal.email/create`) | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `IMAP_HOST`, `IMAP_PORT` |
| **Auth Secrets** | JWT signing & admin protection | Locally generated random strings | `JWT_SECRET`, `ADMIN_API_KEY` |

---

## 3. Local Development Setup

```bash
# 1. Install dependencies
npm install

# 2. Configure .env.local (copy from .env.example and fill credentials)
cp .env.example .env.local

# 3. Push database tables to PostgreSQL
node db/migrate.mjs

# 4. Run the app on port 3333
npm run dev
```

Open:
- **Webmail:** `http://localhost:3333`
- **Admin Portal:** `http://localhost:3333/admin`
- **Login:** `http://localhost:3333/login`
- **Health Check:** `http://localhost:3333/api/health`

---

## 4. Full 6-Phase Roadmap (Local Dev → AWS EC2 Production)

### Phase 1: Infrastructure & Server Foundation (EC2 Setup)
- [ ] Launch Ubuntu 22.04/24.04 EC2 instance with Elastic IP.
- [ ] Request AWS **Port 25 outbound unblock** (*Request to Remove Email Sending Limitations*) and set **rDNS (PTR Record)** to `mail.yourdomain.com`.
- [ ] Check IP reputation on **MXToolbox** (ensure not blacklisted).
- [ ] Configure Primary Domain DNS:
  - `mail` → `A` → `<Your_VPS_IP>`
  - `@` → `MX` → `mail.yourdomain.com` (Priority `10`)
  - `@` → `TXT (SPF)` → `v=spf1 ip4:<Your_VPS_IP> -all`
  - `_dmarc` → `TXT (DMARC)` → `v=DMARC1; p=quarantine; rua=mailto:dmarc@yourdomain.com`
- [ ] Configure UFW Firewall: allow `22` (SSH), `25` (SMTP), `587` (Submission), `465` (SMTPS), `993` (IMAPS), `80` & `443` (HTTP/HTTPS).

### Phase 2: Database & Mail Engine Setup (Postfix + Dovecot + Rspamd)
- [x] PostgreSQL core schema designed & migrated (`virtual_domains`, `virtual_users`, `virtual_aliases`, `dkim_keys`, `mail_logs`).
- [ ] On EC2: install `postfix`, `postfix-pgsql`, `dovecot-core`, `dovecot-imapd`, `dovecot-lmtpd`, `dovecot-pgsql`.
- [ ] Link Postfix & Dovecot SQL configs to PostgreSQL (`virtual_domains`, `virtual_users`, `virtual_aliases`).
- [ ] Configure Dovecot mail storage path: `/var/mail/vhosts/%d/%n`.
- [ ] Generate SSL certificates with **Certbot** and attach to Postfix & Dovecot.
- [ ] Install **Rspamd** for inbound spam filtering and automatic outbound DKIM signing.

### Phase 3: Project Architecture
- [x] Clean Next.js + `lib/services/` + `db/` + `app/api/` architecture.
- [x] `docker-compose.yml` for local PostgreSQL + Redis + Mailpit (optional alternative to cloud DB).

### Phase 4: Backend API Development
- [x] Live Health API (`GET /api/health` for PostgreSQL + Redis).
- [x] Domain Management & Live DNS Verification (`GET/POST /api/domains`, `POST /api/domains/verify` using `dns.promises`).
- [x] Mailbox Provisioning & Auth (`GET/POST /api/users`, `POST /api/auth/login` with JWT cookie).
- [x] Webmail Engine APIs (`POST /api/send-mail` with Redis warm-up limiter + `GET/POST /api/mail/inbox` via ImapFlow).
- [ ] EC2 Rspamd DKIM key automation & Dovecot `SHA512-CRYPT` hash integration.

### Phase 5: Next.js Frontend Development
- [x] Gmail-style Business Webmail (`/`) connected to live IMAP inbox & SMTP send.
- [x] Admin Portal (`/admin`) for health status, domain onboarding, DNS check, and mailbox creation.
- [x] Login Page (`/login`) connected to `/api/auth/login`.
- [ ] Rich Text Composer (TipTap/Quill) + MIME/S3 file attachments + folder sync (`Sent`, `Drafts`, `Trash`).

### Phase 6: Testing, IP Warm-up & Launch
- [ ] Send test email to **Mail-Tester** and verify `10/10` score.
- [ ] Verify primary domain in **Google Postmaster Tools**.
- [ ] Enforce 2-week IP warm-up schedule via Redis (`DAILY_SEND_LIMIT`: Day 1 = 20, Day 5 = 100, Day 14 = 1,000+).
- [ ] Setup daily automated EC2 cronjob backing up `/var/mail/vhosts` and PostgreSQL dump to **AWS S3**.

---

## 5. Important Development Rules & Architecture Guidelines

> **Read this section before implementing any new feature or fix in KalpitMail.**

1. **Strict 3-Color Brand Palette & Off-White Theme**
   - Use ONLY the brand's 3 accent colors from `public/logo.webp` (`#003298` Royal Blue, `#046638` Emerald Green, `#4a007e` Deep Purple) with off-white/neutral surfaces (`#f8f8f6`, `#ffffff`, `#f2f3ef`, `#e5e7e2`, `#181c1a`, `#5a655e`).
   - Do not introduce random ice-blue boxes or off-palette colors.

2. **Instant Live UI Updates (No Refresh Required)**
   - Every add, edit, delete, move, label, star, archive, reply, or report action must update React state **immediately and optimistically**, persist to the backend (`PostgreSQL` / `IMAP` / `Stalwart`), and update `sessionStorage` cache so changes appear live without requiring a page refresh.
   - Background polling must never overwrite or revert newly created/updated/deleted items or labeled/moved messages.
   - Moving or assigning a message to a label must persist a `messageSnapshot` in PostgreSQL (`message_labels`) so that clicking a label in the sidebar always shows moved/labeled emails immediately **and** across page refreshes.

3. **Zero-Blink & No Empty-State Flash on Refresh**
   - Never flash `"No labels created yet"`, `"Your Inbox Is Clear"`, or fallback screens while data is still loading on initial mount or page refresh.
   - Use `sessionStorage` hydration (`kalpit_mail_cache_v1`) + skeleton loaders (`labelsLoading`, `isLoading`) until initial API calls resolve.
   - Keep persistent shells across folder/tab navigation so switching between `/inbox`, `/trash`, `/drafts`, `/spam`, or `/admin/*` has zero blink.

4. **Page-Wise URL Routing & Refresh Persistence**
   - Every section must have its own dedicated URL route (`/inbox`, `/starred`, `/snoozed`, `/sent`, `/drafts`, `/important`, `/scheduled`, `/all`, `/spam`, `/trash`, `/account/home`, `/account/personal`, `/account/security`, `/account/storage`, `/admin/dashboard`, `/admin/domains`, `/admin/reports`, `/admin/mailboxes`, `/owner/dashboard`, `/owner/users`, `/owner/dns`, `/owner/reports`).
   - Refreshing the browser must keep the user on the exact active route, never redirecting back to `/` or `/inbox`.

5. **Viewport-Safe Popups, Tooltips & Context Menus**
   - Hover buttons and icons must never clip at the top/bottom/sides of cards or headers.
   - Tooltips must use a clean dark-gray style with directional arrow (no blue tooltips).
   - Right-click context menus (`EmailList`), sidebar label `⋮` option popups (`Sidebar`), and nested submenus (`Move to ▸`, `Label as ▸`) must render via `createPortal(..., document.body)` and auto-clamp/flip via `useLayoutEffect` so **no popup, dropdown, or menu ever clips or goes outside the viewport** (top, bottom, left, or right).
   - **No Raw Native `<select>` Dropdowns**: Never use ugly browser-default `<select>` dropdowns anywhere in the app; always use the animated `CustomSelect` UI component (`app/components/ui/CustomSelect.tsx`).

6. **Real Data Only, Multi-Tenant Separation & Strict Admin Security**
   - Never use hardcoded or static mock data in webmail, owner, or admin views; all data must come from live PostgreSQL, IMAP/SMTP, and Stalwart APIs.
   - **3-Tier Role Isolation:**
     - **Super Admin (`/admin/*`)**: Strictly locked to platform admins (`requireAdmin` + `ADMIN_EMAILS`) — manages all domains, all users, and platform reports.
     - **Domain Owner (`/owner/*`)**: Client business owner role (`owner` + `requireOwnerOrAdmin`) — strictly scoped to their **own domain** only (team mailboxes, own DNS verification, own domain reports). Cannot access `/admin/*` or add/view other clients' domains.
     - **Standard User (`user`)**: Webmail access only (`/inbox`, etc.); blocked from both `/admin/*` and `/owner/*`.
   - **Reports Scope (`/admin/reports` & `/owner/reports`)**: Only display user-reported scam/phishing/spam/block events (`user_reports`), IMAP Spam, and delivery bounces/failures — **never** mix normal sent emails into the Reports list.
   - **Clean Email Text Rendering (`EmailDetail`)**: Strip raw `>` / `>>` / empty `>` quote markers from message bodies and collapse quoted reply threads cleanly under Gmail-style `•••` toggles.

7. **Clean Code, Hydration Safety & Framer Motion**
   - Use reusable components, clean folder structure, `framer-motion` `layoutId` tab/nav indicators, and smooth hover/modal/page animations.
   - Avoid SSR hydration mismatches (`mounted` guard for client-only storage/DOM state) and avoid synchronous `setState` inside `useEffect` (ESLint `react-hooks/set-state-in-effect`).

8. **Git Commit Policy**
   - Always verify `npm run build` and `npm run lint` pass with 0 errors before committing.
   - Commit locally only (`git add` + `git commit`); **NEVER** run `git push` unless the user explicitly asks to push.
