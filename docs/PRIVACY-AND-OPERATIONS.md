# Privacy, security and operations notes

JayTech must publish a customer-facing privacy notice appropriate to its final business identity and obtain local legal review for Nigeria Data Protection Act obligations. The implemented registration notice states service purposes and stores the consent timestamp separately from optional marketing consent.

Recommended operating policy:

- Limit support-agent access to what is needed; reserve network and billing changes for their respective roles.
- Review audit records and dead jobs daily. Reconcile Paystack settlements against successful local payments.
- Define and publish retention periods for customer identity/contact records, IP/MAC/session records, payment records, audit records and backups. Automate deletion or anonymization only after the business/legal schedule is approved.
- Honor access and correction requests after verifying the requester. Do not expose another customer’s voucher or receipt.
- Rotate application, Paystack and RouterOS credentials on staff changes or suspected compromise. Changing `CREDENTIAL_ENCRYPTION_KEY` requires a planned re-encryption migration.
- Back up PostgreSQL encrypted at rest and test restoration. Router backups contain sensitive configuration and must also be encrypted and access-controlled.
- Terminate public HTTPS at Caddy or an equivalent maintained proxy. Keep OS, Node images and dependencies patched.
- Do not log form bodies, Paystack authorization objects, RouterOS passwords, session cookies or decrypted voucher passwords.
