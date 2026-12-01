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
