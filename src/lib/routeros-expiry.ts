const SAFE_HOTSPOT_USERNAME = /^[a-z0-9-]{3,64}$/;

export function buildHotspotExpirySchedule(username: string) {
  if (!SAFE_HOTSPOT_USERNAME.test(username)) throw new Error("Unsafe HotSpot username");

  const schedulerName = `expire-${username}`;
  return {
    schedulerName,
    // Disabling a RouterOS HotSpot user prevents the next login but does not
    // terminate sessions that are already active. Remove only this user's
    // active sessions first so calendar-validity plans stop at their expiry.
    onEvent: `/ip hotspot active remove [find where user=\"${username}\"]; /ip hotspot user disable [find where name=\"${username}\"]; /system scheduler remove [find where name=\"${schedulerName}\"]`,
  };
}
