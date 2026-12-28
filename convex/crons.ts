import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

// Check for stale pending emails every 10 minutes
crons.interval(
  "retry stale pending email notifications",
  { minutes: 10 },
  internal.leads.claimStaleEmailNotificationRetries,
  {},
);

crons.interval(
  "purge expired contact rate limits",
  { minutes: 10 },
  internal.leads.purgeExpiredContactRateLimits,
  {},
);

export default crons;
