# RouterOS onboarding and WinBox recovery

These are graphical WinBox steps. Do not reset the router and do not move both customer radios until an independent management path has been tested.

## Before application onboarding

1. Connect with WinBox through the current known-good path.
2. Open **Files → Backup**, enter a dated name, set a strong backup password and click **Backup**. Download the `.backup` file to protected storage.
3. Open **System → Users** and add `billing-service` to a custom, least-privilege group. Permit only the policies needed for REST reads, HotSpot user/profile management, scheduler, backup and approved configuration resources. Do not reuse the full administrator account.
4. Open **IP → Services**. Enable `www-ssl`, select the trusted certificate, restrict **Available From** to the Ubuntu/Tailscale address, and leave `www` disabled. Restrict WinBox the same way.
5. Open **IP → Firewall → Filter Rules**. Allow HTTPS REST from the application management address before a final drop rule. Never expose REST or WinBox on the Starlink/public WAN.
6. Verify the alternate management route: isolated virtual management SSID, SFP link, or a technically validated Starlink-side LAN path. Record it in the application change-plan approval.

## Review and apply

1. In JayTech Admin, add the private HTTPS address and certificate fingerprint.
2. Run **Test connection**, then **Read configuration**.
3. Review every generated current/desired item. Confirm the proposed `10.50.0.0/24` network does not overlap Starlink, Tailscale, or an existing subnet.
4. Keep WinBox open on the verified alternate path. Approve only after the application backup job is confirmed.
5. Apply during a maintenance window. Confirm `ether1` remains WAN, both intended radios join `bridge-hotspot`, DHCP leases are issued, NAT works and the management route remains reachable.

## Recovery if connectivity is lost

1. Stay on or reconnect through the verified alternate management path in WinBox.
2. Open **Bridge → Ports** and disable the last changed port entry if a radio or link was moved incorrectly.
3. Open **IP → Addresses**, **DHCP Server**, **Hotspot**, and **Firewall/NAT**; disable the last newly created item rather than deleting unrelated configuration.
4. If targeted reversal is not enough, open **Files**, select the pre-change `.backup`, click **Restore**, enter its password and allow the router to reboot.
5. Reconnect, verify WAN and management access, then mark the change plan failed and record what was restored.

Do not use Netinstall or a factory reset unless the backup path and normal WinBox recovery are impossible and the operator has separately approved a full rebuild.
