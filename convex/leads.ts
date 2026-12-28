import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import {
  internalAction,
  internalMutation,
  mutation,
  type MutationCtx,
} from "./_generated/server";
import {
  CLIENT_RATE_LIMIT_ERROR,
  CLIENT_TOKEN_PATTERN,
  CONTACT_LEAD_VALIDATION_ERROR,
  validateLeadInput,
  type ContactLeadInput,
} from "./lib/leadValidation";

const RATE_LIMIT_WINDOW_MS = 3_600_000;
const RATE_LIMIT_MAX_SUBMISSIONS = 3;
const GLOBAL_RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
export const GLOBAL_RATE_LIMIT_MAX_SUBMISSIONS = 30;
const CLIENT_RATE_LIMIT_WINDOW_MS = GLOBAL_RATE_LIMIT_WINDOW_MS;
// One client must stop before it can fill the shared ceiling.
export const CLIENT_RATE_LIMIT_MAX_SUBMISSIONS = 5;
const EMAIL_RETRY_BATCH_SIZE = 20;
const EMAIL_RETRY_MAX_ATTEMPTS = 3;
const EMAIL_ATTEMPT_STALE_MS = 5 * 60 * 1000; // Aligned with cron retry threshold
const RESEND_SANDBOX_FROM = "onboarding@resend.dev";
const DEFAULT_FROM = `Portfolio Contact <${RESEND_SANDBOX_FROM}>`;
const RESEND_FETCH_TIMEOUT_MS = 10_000;

type ContactEmailArgs = {
  leadId: Id<"leads">;
  name: string;
  email: string;
  budget?: string;
  description: string;
};

type ClaimedEmailLead = {
  _id: Id<"leads">;
  name: string;
  email: string;
  budget?: string;
  description: string;
  attemptUpdatedAt: number;
};

type ContactEmailPayload = {
  from: string;
  to: string[];
  reply_to: string;
  subject: string;
  text: string;
};

type ContactEmailSendResult =
  | { status: "sent" }
  | { status: "missing-api-key" }
  | { status: "resend-error"; httpStatus: number; body: string };

type EmailNotificationStatus =
  | "pending"
  | "sending"
  | "retrying"
  | "sent"
  | "missing_api_key"
  | "resend_error"
  | "unexpected_error";

type EmailNotificationUpdateStatus = Exclude<
  EmailNotificationStatus,
  "sending" | "retrying"
>;

type ContactEmailDependencies = {
  env?: Record<string, string | undefined>;
  fetch?: typeof fetch;
  logger?: Pick<Console, "error">;
  timeoutMs?: number;
};

export function insertSubmittedLead(
  ctx: Pick<MutationCtx, "db">,
  lead: ReturnType<typeof validateLeadInput>,
  createdAt: number,
  emailNotificationUpdatedAt: number,
) {
  return ctx.db.insert("leads", {
    name: lead.name,
    email: lead.email,
    budget: lead.budget,
    description: lead.description,
    createdAt,
    emailNotificationStatus: "pending" as const,
    emailNotificationUpdatedAt,
  });
}

function nonEmptyEnv(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

function hasExplicitNonProdMarker(env: Record<string, string | undefined>): boolean {
  const deployment = nonEmptyEnv(env.CONVEX_DEPLOYMENT)?.toLowerCase();
  if (
    deployment &&
    (deployment.startsWith("dev:") ||
      deployment.startsWith("preview:") ||
      deployment.startsWith("anonymous:") ||
      deployment === "dev" ||
      deployment === "development" ||
      deployment === "preview" ||
      deployment === "anonymous")
  ) {
    return true;
  }

  const convexEnv = nonEmptyEnv(env.CONVEX_ENV)?.toLowerCase();
  if (
    convexEnv === "development" ||
    convexEnv === "dev" ||
    convexEnv === "preview" ||
    convexEnv === "test"
  ) {
    return true;
  }

  return false;
}

// Production Convex deployments should set CONVEX_ENV=production in the Convex dashboard.
export function isConvexProduction(env: Record<string, string | undefined>): boolean {
  if (hasExplicitNonProdMarker(env)) {
    return false;
  }

  const deployment = nonEmptyEnv(env.CONVEX_DEPLOYMENT)?.toLowerCase();
  if (
    deployment &&
    (deployment.startsWith("prod:") ||
      deployment.startsWith("production:") ||
      deployment === "prod" ||
      deployment === "production")
  ) {
    return true;
  }

  const convexEnv = nonEmptyEnv(env.CONVEX_ENV)?.toLowerCase();
  if (convexEnv === "production" || convexEnv === "prod") {
    return true;
  }

  return nonEmptyEnv(env.NODE_ENV)?.toLowerCase() === "production";
}

function isUnclassifiedConvexCloud(env: Record<string, string | undefined>): boolean {
  return (
    (env.CONVEX_CLOUD_URL ?? "").includes(".convex.cloud") &&
    !isConvexProduction(env) &&
    !hasExplicitNonProdMarker(env)
  );
}

function usesResendSandboxFrom(resendFromEmail: string | undefined): boolean {
  if (!resendFromEmail) {
    return true;
  }
  return resendFromEmail.includes(RESEND_SANDBOX_FROM);
}

export function buildContactEmailPayload(
  args: ContactEmailArgs,
  options: { recipient: string; from: string },
): ContactEmailPayload {
  const budgetLine = args.budget
    ? `Budget: ${args.budget}`
    : "Budget: (not specified)";

  return {
    from: options.from,
    to: [options.recipient],
    reply_to: args.email,
    subject: `New lead from ${args.name}`,
    text: [
      `New contact form submission`,
      ``,
      `Name: ${args.name}`,
      `Email: ${args.email}`,
      budgetLine,
      ``,
      `Description:`,
      args.description,
      ``,
      `Lead ID: ${args.leadId}`,
    ].join("\n"),
  };
}

export async function sendContactEmailNotification(
  args: ContactEmailArgs,
  dependencies: ContactEmailDependencies = {},
): Promise<ContactEmailSendResult> {
  const env = dependencies.env ?? process.env;
  const fetchImpl = dependencies.fetch ?? fetch;
  const logger = dependencies.logger ?? console;
  const timeoutMs = dependencies.timeoutMs ?? RESEND_FETCH_TIMEOUT_MS;
  const apiKey = nonEmptyEnv(env.RESEND_API_KEY);
  const recipient =
    nonEmptyEnv(env.CONTACT_RECIPIENT_EMAIL) ?? "contact@vivekapatel.com";
  const resendFromEmail = nonEmptyEnv(env.RESEND_FROM_EMAIL);
  const from = resendFromEmail ?? DEFAULT_FROM;

  if (usesResendSandboxFrom(resendFromEmail)) {
    if (isConvexProduction(env)) {
      logger.error(
        "sendContactEmail: RESEND_FROM_EMAIL is unset or uses Resend sandbox",
        RESEND_SANDBOX_FROM,
        "in production. Set a verified-domain sender in the Convex dashboard (e.g.",
        "Portfolio Contact <hello@yourdomain.com>). Lead saved:",
        args.leadId,
      );
    } else if (isUnclassifiedConvexCloud(env)) {
      logger.error(
        "sendContactEmail: RESEND_FROM_EMAIL is unset or uses Resend sandbox",
        RESEND_SANDBOX_FROM,
        "on an unclassified Convex cloud deployment. Set RESEND_FROM_EMAIL to a verified-domain sender and set CONVEX_ENV=production on production deployments. Lead saved:",
        args.leadId,
      );
    }
  }

  if (!apiKey) {
    logger.error(
      "sendContactEmail: RESEND_API_KEY is not set. Lead saved:",
      args.leadId,
    );
    return { status: "missing-api-key" };
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => {
    controller.abort();
  }, timeoutMs);

  try {
    const response = await fetchImpl("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(buildContactEmailPayload(args, { recipient, from })),
      signal: controller.signal,
    });

    if (!response.ok) {
      const body = await response.text();
      logger.error(
        "sendContactEmail: Resend API error",
        response.status,
        body,
        "leadId:",
        args.leadId,
      );
      return { status: "resend-error", httpStatus: response.status, body };
    }

    return { status: "sent" };
  } catch (error) {
    if (controller.signal.aborted) {
      const timeoutError = new Error(
        `Resend API request timed out after ${timeoutMs}ms`,
      );
      logger.error(
        "sendContactEmail: Resend API request timed out after",
        `${timeoutMs}ms`,
        "leadId:",
        args.leadId,
      );
      throw timeoutError;
    }
    throw error;
  } finally {
    clearTimeout(timeoutId);
  }
}

export function splitContactSubmission(input: unknown): {
  honeypotFilled: boolean;
  clientToken?: string;
  clientTokenMalformed: boolean;
  lead: unknown;
} {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return { honeypotFilled: false, clientTokenMalformed: false, lead: input };
  }

  const source = input as Record<string, unknown>;
  const honeypot = source.hp_field;
  const clientToken = source.clientToken;
  const lead: Record<string, unknown> = {};
  for (const key of Object.keys(source)) {
    if (key === "hp_field" || key === "clientToken") continue;
    lead[key] = source[key];
  }

  // Any present value except "" counts, including whitespace. Humans never see the field.
  const honeypotFilled = honeypot !== undefined && honeypot !== "";

  return {
    honeypotFilled,
    clientToken: typeof clientToken === "string" ? clientToken : undefined,
    clientTokenMalformed: clientToken !== undefined && typeof clientToken !== "string",
    lead,
  };
}

// IP wins so a caller cannot mint a fresh budget by rotating clientToken.
export function resolveContactClientKey(ip: string | null, clientToken: string | undefined): string {
  const trimmedIp = ip?.trim() ?? "";
  if (trimmedIp && trimmedIp.length <= 128) return `ip:${trimmedIp}`;
  if (clientToken && CLIENT_TOKEN_PATTERN.test(clientToken)) return `token:${clientToken}`;
  throw new ConvexError(CONTACT_LEAD_VALIDATION_ERROR);
}

async function hashRateLimitKey(key: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function readClientIp(ctx: MutationCtx): Promise<string | null> {
  const read = ctx.meta?.getRequestMetadata;
  if (typeof read !== "function") return null;
  try {
    const metadata = await read.call(ctx.meta);
    return metadata?.ip ?? null;
  } catch (error) {
    // convex-test does not implement the request-metadata syscall. A real
    // deployment that throws for another reason should still fail closed.
    const message = error instanceof Error ? error.message : "";
    if (message.includes("does not support async syscall")) return null;
    throw error;
  }
}

export const purgeExpiredContactRateLimits = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const cutoff = Date.now() - CLIENT_RATE_LIMIT_WINDOW_MS;
    // One batch covers more than two windows at the shared submission cap.
    const expired = await ctx.db
      .query("contactRateLimits")
      .withIndex("by_createdAt", (q) => q.lte("createdAt", cutoff))
      .take(100);
    for (const row of expired) {
      await ctx.db.delete("contactRateLimits", row._id);
    }
    return null;
  },
});

export const submitLead = mutation({
  // Validate the entire public payload in validateLeadInput so malformed shapes
  // receive the same generic error without Convex reflecting submitted values.
  args: v.any(),
  returns: v.object({ success: v.boolean() }),
  handler: async (ctx, args: ContactLeadInput) => {
    const submission = splitContactSubmission(args);
    // Quiet drop: same success response, no lead, no email, no rate-limit row.
    if (submission.honeypotFilled) return { success: true };
    if (submission.clientTokenMalformed) {
      throw new ConvexError(CONTACT_LEAD_VALIDATION_ERROR);
    }

    const lead = validateLeadInput(submission.lead);
    const clientKey = await hashRateLimitKey(
      resolveContactClientKey(await readClientIp(ctx), submission.clientToken),
    );
    const now = Date.now();
    const cutoff = now - RATE_LIMIT_WINDOW_MS;
    const windowCutoff = now - CLIENT_RATE_LIMIT_WINDOW_MS;
    const recentClient = await ctx.db
      .query("contactRateLimits")
      .withIndex("by_clientKey_and_createdAt", (q) =>
        q.eq("clientKey", clientKey).gt("createdAt", windowCutoff),
      )
      .take(CLIENT_RATE_LIMIT_MAX_SUBMISSIONS);

    if (recentClient.length >= CLIENT_RATE_LIMIT_MAX_SUBMISSIONS) {
      throw new ConvexError(CLIENT_RATE_LIMIT_ERROR);
    }

    const recentGlobal = await ctx.db
      .query("leads")
      .withIndex("by_createdAt", (q) => q.gt("createdAt", windowCutoff))
      .take(GLOBAL_RATE_LIMIT_MAX_SUBMISSIONS);

    if (recentGlobal.length >= GLOBAL_RATE_LIMIT_MAX_SUBMISSIONS) {
      throw new ConvexError("The site is receiving too many requests. Please wait a few minutes and try again.");
    }

    const recent = await ctx.db
      .query("leads")
      .withIndex("by_email_and_createdAt", (q) =>
        q.eq("email", lead.email).gt("createdAt", cutoff),
      )
      .take(RATE_LIMIT_MAX_SUBMISSIONS);

    if (recent.length >= RATE_LIMIT_MAX_SUBMISSIONS) {
      throw new ConvexError("This email already sent several messages recently. Please wait before submitting again.");
    }

    const leadId = await insertSubmittedLead(ctx, lead, now, now);
    await ctx.db.insert("contactRateLimits", { clientKey, createdAt: now });

    await ctx.scheduler.runAfter(0, internal.leads.sendContactEmail, {
      leadId,
      name: lead.name,
      email: lead.email,
      budget: lead.budget,
      description: lead.description,
    });

    return { success: true };
  },
});

export const markEmailNotificationStatus = internalMutation({
  args: {
    leadId: v.id("leads"),
    attemptUpdatedAt: v.number(),
    status: v.union(
      v.literal("pending"),
      v.literal("sent"),
      v.literal("missing_api_key"),
      v.literal("resend_error"),
      v.literal("unexpected_error"),
    ),
    error: v.optional(v.string()),
  },
  returns: v.boolean(),
  handler: async (ctx, args) => {
    const lead = await ctx.db.get(args.leadId);
    if (
      !lead ||
      lead.emailNotificationStatus !== "sending" ||
      lead.emailNotificationUpdatedAt !== args.attemptUpdatedAt
    ) {
      return false;
    }

    await ctx.db.patch(args.leadId, {
      emailNotificationStatus: args.status,
      emailNotificationError: args.error,
      emailNotificationUpdatedAt: Math.max(Date.now(), args.attemptUpdatedAt),
    });
    return true;
  },
});

export const claimEmailNotificationAttempt = internalMutation({
  args: {
    leadId: v.id("leads"),
  },
  returns: v.union(
    v.object({
      _id: v.id("leads"),
      name: v.string(),
      email: v.string(),
      budget: v.optional(v.string()),
      description: v.string(),
      attemptUpdatedAt: v.number(),
    }),
    v.null(),
  ),
  handler: async (ctx, args) => {
    const lead = await ctx.db.get(args.leadId);
    if (!lead) {
      return null;
    }

    const now = Date.now();
    const staleAttemptCutoff = now - EMAIL_ATTEMPT_STALE_MS;
    const status = lead.emailNotificationStatus ?? "pending";
    const updatedAt = lead.emailNotificationUpdatedAt ?? 0;
    const claimable =
      status === "pending" ||
      status === "retrying" ||
      ((status === "sending") && updatedAt < staleAttemptCutoff);

    if (!claimable) {
      return null;
    }

    const attemptUpdatedAt = Math.max(now, (lead.emailNotificationUpdatedAt ?? 0) + 1);

    await ctx.db.patch(args.leadId, {
      emailNotificationStatus: "sending",
      emailNotificationError: undefined,
      emailNotificationUpdatedAt: attemptUpdatedAt,
    });

    return {
      _id: lead._id,
      name: lead.name,
      email: lead.email,
      budget: lead.budget,
      description: lead.description,
      attemptUpdatedAt,
    };
  },
});

export const claimStaleEmailNotificationRetries = internalMutation({
  args: {
    cutoff: v.optional(v.number()),
  },
  returns: v.object({
    retriedCount: v.number(),
  }),
  handler: async (ctx, args) => {
    const now = Date.now();
    const cutoff = args.cutoff ?? now - EMAIL_ATTEMPT_STALE_MS;
    const stalePendingLeads = await ctx.db
      .query("leads")
      .withIndex(
        "by_emailNotificationStatus_and_emailNotificationUpdatedAt",
        (q) =>
          q
            .eq("emailNotificationStatus", "pending")
            .lt("emailNotificationUpdatedAt", cutoff),
      )
      .take(EMAIL_RETRY_BATCH_SIZE);

    const remainingAfterPending = EMAIL_RETRY_BATCH_SIZE - stalePendingLeads.length;
    const staleSendingLeads =
      remainingAfterPending > 0
        ? await ctx.db
            .query("leads")
            .withIndex(
              "by_emailNotificationStatus_and_emailNotificationUpdatedAt",
              (q) =>
                q
                  .eq("emailNotificationStatus", "sending")
                  .lt("emailNotificationUpdatedAt", cutoff),
            )
            .take(remainingAfterPending)
        : [];
    const remainingAfterSending =
      EMAIL_RETRY_BATCH_SIZE - stalePendingLeads.length - staleSendingLeads.length;
    const staleRetryingLeads =
      remainingAfterSending > 0
        ? await ctx.db
            .query("leads")
            .withIndex(
              "by_emailNotificationStatus_and_emailNotificationUpdatedAt",
              (q) =>
                q
                  .eq("emailNotificationStatus", "retrying")
                  .lt("emailNotificationUpdatedAt", cutoff),
            )
            .take(remainingAfterSending)
        : [];

    const staleLeads = [
      ...stalePendingLeads,
      ...staleSendingLeads,
      ...staleRetryingLeads,
    ];

    let retriedCount = 0;
    for (const lead of staleLeads) {
      const attempts = (lead.emailNotificationAttemptCount ?? 0) + 1;
      const updatedAt = Math.max(now, (lead.emailNotificationUpdatedAt ?? 0) + 1);
      if (attempts > EMAIL_RETRY_MAX_ATTEMPTS) {
        await ctx.db.patch(lead._id, {
          emailNotificationStatus: "resend_error",
          emailNotificationError: `Gave up after ${EMAIL_RETRY_MAX_ATTEMPTS} email retries.`,
          emailNotificationUpdatedAt: updatedAt,
          emailNotificationAttemptCount: EMAIL_RETRY_MAX_ATTEMPTS,
        });
        continue;
      }

      await ctx.db.patch(lead._id, {
        emailNotificationStatus: "retrying",
        emailNotificationError: "Email notification retry claimed.",
        emailNotificationUpdatedAt: updatedAt,
        emailNotificationAttemptCount: attempts,
      });
      await ctx.scheduler.runAfter(0, internal.leads.sendContactEmail, {
        leadId: lead._id,
        name: lead.name,
        email: lead.email,
        budget: lead.budget,
        description: lead.description,
      });
      retriedCount += 1;
    }

    return { retriedCount };
  },
});

function emailResultToStatus(
  result: ContactEmailSendResult,
): { status: EmailNotificationUpdateStatus; error?: string } {
  if (result.status === "sent") {
    return { status: "sent" };
  }

  if (result.status === "missing-api-key") {
    return {
      status: "missing_api_key",
      error: "RESEND_API_KEY is not set on this Convex deployment.",
    };
  }

  if (result.httpStatus === 429 || result.httpStatus >= 500) {
    return {
      status: "pending",
      error: `Transient Resend API error ${result.httpStatus}: ${result.body}`,
    };
  }

  return {
    status: "resend_error",
    error: `Resend API returned ${result.httpStatus}: ${result.body}`,
  };
}

export const sendContactEmail = internalAction({
  args: {
    leadId: v.id("leads"),
    name: v.string(),
    email: v.string(),
    budget: v.optional(v.string()),
    description: v.string(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const lead: ClaimedEmailLead | null = await ctx.runMutation(
      internal.leads.claimEmailNotificationAttempt,
      { leadId: args.leadId },
    );

    if (!lead) {
      return null;
    }

    try {
      const result = await sendContactEmailNotification({
        leadId: lead._id,
        name: lead.name,
        email: lead.email,
        budget: lead.budget,
        description: lead.description,
      });
      const update = emailResultToStatus(result);
      await ctx.runMutation(
        internal.leads.markEmailNotificationStatus,
        {
          leadId: args.leadId,
          attemptUpdatedAt: lead.attemptUpdatedAt,
          ...update,
        },
      );
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Unknown email notification error";
      await ctx.runMutation(
        internal.leads.markEmailNotificationStatus,
        {
          leadId: args.leadId,
          attemptUpdatedAt: lead.attemptUpdatedAt,
          status: "pending",
          error: `Transient email notification error: ${message}`,
        },
      );
    }
    return null;
  },
});
