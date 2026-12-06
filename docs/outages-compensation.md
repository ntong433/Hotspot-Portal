# Outages & Compensation

JayTech records outage timestamps as UTC and renders them with the affected site's IANA timezone. The Water Well 8 site uses `Africa/Lagos`.

## Safe operating workflow

1. Record an outage or wait for a low-confidence monitoring recommendation.
2. Supply the restoration time and evidence.
3. An authorized administrator verifies the incident.
4. Generate the customer-by-customer compensation preview.
5. Review expiry, online-time usage, proposed credit, RouterOS action and notification state.
6. Approve the compensation operation.
7. The background worker applies and verifies each absolute RouterOS entitlement change.
8. Failed items remain retryable. Applied items are skipped on every retry.

No ordinary monitoring or preview action writes to RouterOS.

## Entitlement calculations

- `ELAPSED_VALIDITY`: the expiry clock pauses for merged service-unavailable windows. If an expiry falls inside an outage, the unused remainder resumes at restoration. A 6:30 PM–7:30 PM pass interrupted from 7 PM–11 PM therefore expires at 11:30 PM.
- `ACCUMULATED_ONLINE_TIME`: router/power-off periods do not receive unnecessary time because RouterOS uptime was not consumed. Verified upstream or HotSpot failures can add approved online-time credit to `limit-uptime`.
- `DATA_ONLY`: data is preserved and no time credit is invented.
- Combined time/data plans use the applicable time model while retaining byte counters and quota.

Overlapping outage windows are merged. Operation and item idempotency keys prevent repeated processing from duplicating credits.

The Water Well 8 default refund boundary is 30 minutes. The rule is strict: an outage must be longer than 30 minutes to be listed as refundable; exactly 30 minutes remains below the threshold. Administrators can change this value in Monitoring & Compensation Policy Settings.

## RouterOS enforcement

- Calendar-validity compensation reuses the existing voucher account, preserves its profile, credentials, speed, device limit, quota and byte counters, and moves the managed expiry scheduler.
- Accumulated-time compensation reads the live HotSpot user, increases only `limit-uptime`, preserves uptime and byte counters, and removes a JayTech-managed calendar scheduler if one exists.
- Expired eligible vouchers are safely re-enabled when the new entitlement is verified.
- Router operations use the dedicated provisioning credential over verified HTTPS REST.
- Router failures leave the operation in `RETRY_REQUIRED`; the worker retries the absolute intended state after reconnection or application restart.

## Monitoring confidence

The monitoring adapter tracks successful RouterOS polls, uptime, HotSpot availability, connector heartbeat staleness, first failure and first recovery. It creates an incident only after the configured consecutive-failure threshold. Its measured outage window starts at the first failed router poll and ends at the first confirmed successful recovery poll. The evidence payload retains the preceding successful poll, first failed poll, detection confirmation, recovery poll, reported RouterOS uptime and estimated boot time. The recovery is also written to the application audit log.

An API failure is classified as `UNKNOWN` or `CONNECTOR_UNAVAILABLE`, never as a power failure. A router uptime reset after recovery can raise confidence to `MEDIUM` and suggest `ROUTER_UNAVAILABLE`. Every automatically detected incident requires administrator verification before compensation.

The existing outbound connector heartbeat endpoint supports private sites without exposing RouterOS. A stable public receiver is still required for cloud deployments that must observe outages while the local Ubuntu host is powered off; without one, the start time is explicitly estimated.

## Authorization and audit

- Network engineers can record and review outages.
- ISP owners, administrators and billing/finance operators can approve compensation.
- Optional policy can require a separate approver and owner approval above a configured credit threshold.
- Tenant IDs are derived from authenticated sessions and included in every query, job and audit record.
- Applied compensation cannot be silently deleted or cancelled.

## Recovery

Keep the background worker running with `npm run worker`. After an Ubuntu restart, pending jobs remain in PostgreSQL and are claimed again. The job payload contains only the compensation operation ID; intended customer changes are already durably persisted before provisioning begins.
