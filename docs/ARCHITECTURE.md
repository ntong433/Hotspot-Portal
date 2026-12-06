# Architecture and trust boundaries

The platform is tenant-first. The hierarchy is `Tenant → Site/POP → NetworkDevice → interface/service → subscriber/CPE`. See `SAAS-MULTITENANT-AUDIT.md` for the isolation review and `SAAS-IMPLEMENTATION-PLAN.md` for milestone truth status.

## Services

- **Web (`web`)**: public portal, Paystack webhook and private AdminLTE dashboard. Public handlers cannot call privileged router actions; RouterOS operations are restricted to authenticated role-checked server actions or queued jobs.
- **Worker (`worker`)**: claims durable PostgreSQL jobs with `FOR UPDATE SKIP LOCKED`, processes one job at a time per loop, retries transient failures with exponential backoff and reconciles pending payments.
- **PostgreSQL (`db`)**: system of record. It is on the Compose network only and is never published to the LAN or internet.
- **RouterOS**: enforcement plane for authentication, active sessions, data limits, device count, queues and calendar expiry.
- **Site connector**: outbound-authenticated site identity for networks that cannot accept inbound management. Connector jobs remain tenant/site-bound and are excluded from the central worker claim path.
- **Paystack**: public payment provider. The browser starts checkout, but only a signed webhook or callback-triggered server verification can move an order to paid.

## Payment and provisioning state flow

`PENDING_PAYMENT → PAID_PENDING_PROVISIONING → PROVISIONING → FULFILLED`

Payment verification validates provider status, NGN currency and exact kobo amount inside a transaction. The `provision:<order-id>` unique job prevents duplicate voucher issuance. The voucher is shown only after RouterOS creates and re-reads the marked user. A router/API outage leaves the order at Pending Provisioning and the worker retries.

## Router management boundary

Discovery uses GET requests only. Generated changes are stored as individual current/desired/action records. Application requires an administrator, a verified alternate path, typed approval and a backup. The worker rejects paths outside its allow-list. Management-radio movement is marked destructive.

Router passwords and voucher passwords use AES-256-GCM envelopes with random IVs. Session tokens are random and stored only as SHA-256 hashes. Application logs must not include decrypted values.

Device integrations are capability-based. Only MikroTik RouterOS HTTPS REST is currently implemented. UISP, UniFi, Omada, GenieACS/TR-069 and USP are explicit planned adapters, and unsupported controls remain unavailable.

## Aggregate household allowance

All devices use one RouterOS HotSpot username. The RouterOS user holds one total byte limit and a three-session cap. The approved HotSpot user profile supplies the household speed. Usage synchronization reads the user’s combined counters into the one subscription.

This is the intended enforcement mapping, not proof of mANTBox behavior. Validate queue creation, counter behavior after reconnect/reboot, counter direction, and fourth-session denial on the target RouterOS release.

Renewals do not discard unused data. They add the plan quota to the subscription/router total and extend expiry from the later of the existing expiry or renewal time. The worker locks the subscription row during the bounded RouterOS update so simultaneous paid renewals cannot silently overwrite each other.

## Availability

The on-router scheduler disables the HotSpot user at the calendar expiry time. RouterOS therefore does not depend on the Ubuntu worker for packet handling or expiry. Verified payments remain in PostgreSQL jobs during outages. Usage/reporting becomes stale while offline but is reconciled after recovery.
