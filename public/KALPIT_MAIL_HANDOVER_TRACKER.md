# Kalpit Mail — Active Handover & Task Tracker

- **Instance:** `kalpit-mail-01` (`i-09bd6c1597126a420`), Mumbai (`ap-south-1`), Ubuntu 24.04 ARM64 (`t4g.medium`)
- **Elastic IP:** `13.126.59.24`
- **IAM Role:** `MailServerEC2Role` | **Developer User:** `amit` | **Account:** `252799175894`
- **Compose Path on EC2:** `/opt/kalpit-mail/compose.yaml` (Stalwart `v1` / `1.2.3`, volumes `stalwart-etc`, `stalwart-data`)

## Non-Negotiable Golden Rules
1. **Mumbai (`ap-south-1`) only.**
2. **Do NOT touch** root MX/SPF of `kalpitevolution.in` (`report@kalpitevolution.in` is live on Zoho).
3. **Do NOT touch** `kalpitevolution.com`.
4. **Do NOT open** SSH port `22` or public port `8080` (use SSM port forwarding for `127.0.0.1:8080/admin`).
5. **Do NOT create** AWS Access Keys without Yash's approval.
6. **Do NOT paste** passwords/secrets in chat, Git, or docs.
7. **All outbound mail** must relay via Amazon SES (`email-smtp.ap-south-1.amazonaws.com:587`, STARTTLS). No direct outbound port 25.

## DNS Already Configured by Yash (HIOX for `kalpitevolution.in`)
- `A mail.kalpitevolution.in` -> `13.126.59.24`
- `CNAME autodiscover` & `autoconfig` -> `mail.kalpitevolution.in`
- `MX test.kalpitevolution.in` -> `mail.kalpitevolution.in` (Priority 10)
- `kalpitevolution.in` verified + DKIM verified in SES (`ap-south-1`)
- rDNS `13.126.59.24` -> `mail.kalpitevolution.in` requested

## Yash's 6 Tasks & Mandatory Screenshot Checkpoints
- [x] **Task 1:** Add `"587:587"` (check `80:80` if ACME HTTP-01 needed) to `/opt/kalpit-mail/compose.yaml` and restart container -> **SCREENSHOT:** `compose.yaml` + `docker ps` showing `587->587`
- [ ] **Task 2:** Stalwart hostname `mail.kalpitevolution.in` + Let's Encrypt (ACME) for `mail` / `autodiscover` / `autoconfig` -> **SCREENSHOT:** Hostname & active ACME TLS certs
- [ ] **Task 3:** Create domain `test.kalpitevolution.in` & mailbox `test@test.kalpitevolution.in`, enable DKIM signing, share DKIM TXT (selector + value) with Yash -> **SCREENSHOT:** Domain + Mailbox + DKIM TXT record
- [ ] **Task 4:** Outbound relay `email-smtp.ap-south-1.amazonaws.com:587` (STARTTLS) using SES SMTP creds from AWS Secrets Manager / SSM -> **SCREENSHOT:** Outbound relay config
- [ ] **Task 5:** Daily backups of mail data (EBS snapshot or S3 `kalpitevolution-mail-data`) -> **SCREENSHOT:** Backup config / cron / S3 bucket
- [ ] **Task 6:** Confirm (a) Webmail choice (Stalwart / Roundcube / SnappyMail) and (b) Client admin panels / per-domain quotas in Stalwart edition + license requirement -> **SCREENSHOT:** Confirmation / edition screen

## Verification & Deliverables for Yash
- [ ] Outbound test (`test@test.kalpitevolution.in` -> Gmail, Outlook, Yahoo Inbox) with `SPF/DKIM/DMARC = PASS` + `mail-tester.com` `9+/10` link
- [ ] Inbound test (Gmail -> `test@test.kalpitevolution.in`)
- [ ] Phone mail app + Outlook/Thunderbird auto-setup (`IMAP 993 / SMTP 587`) + Webmail working
- [ ] Short SOP (add domain/mailbox, access admin, backups)
- [ ] Zero-downtime migration plan for `report@kalpitevolution.in` (Zoho) & Jal Pari's 2 mailboxes
