/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { makeFunctionReference, type FunctionArgs } from "convex/server";
import type { Value } from "convex/values";
import { afterEach, describe, expect, expectTypeOf, it, vi } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import {
  buildContactEmailPayload,
  insertSubmittedLead,
  sendContactEmailNotification,
} from "./leads";
import {
  CLIENT_RATE_LIMIT_ERROR,
  CONTACT_LEAD_VALIDATION_ERROR,
  type ContactLeadInput,
} from "./lib/leadValidation";
import schema from "./schema";
import {
  CLIENT_RATE_LIMIT_MAX_SUBMISSIONS,
  GLOBAL_RATE_LIMIT_MAX_SUBMISSIONS,
  resolveContactClientKey,
  splitContactSubmission,
} from "./leads";

const modules = import.meta.glob("./**/*.ts");
const CLIENT_A = "11111111-1111-4111-8111-111111111111";
const CLIENT_B = "22222222-2222-4222-8222-222222222222";

describe("submitLead", () => {
  it("retains the typed client argument contract", () => {
    expectTypeOf<FunctionArgs<typeof api.leads.submitLead>>().toEqualTypeOf<ContactLeadInput>();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("CVX-001: inserts a valid lead with budget", async () => {
    const t = convexTest(schema, modules);
    const result = await t.mutation(api.leads.submitLead, {
      clientToken: CLIENT_A,
      name: "Jane Doe",
      email: "jane@example.com",
      budget: "€5k-€10k",
      description: "Need a CV pipeline for retail analytics.",
    });
    expect(result).toEqual({ success: true });
    const leads = await t.run(async (ctx) => ctx.db.query("leads").collect());
    expect(leads[0]).toMatchObject({
      name: "Jane Doe",
      email: "jane@example.com",
      budget: "€5k-€10k",
      emailNotificationStatus: "pending",
    });
    expect(leads[0].emailNotificationUpdatedAt).toEqual(expect.any(Number));
  });

  it("CVX-002: allows optional budget", async () => {
    const t = convexTest(schema, modules);
    await t.mutation(api.leads.submitLead, {
      clientToken: CLIENT_A,
      name: "Jane Doe",
      email: "jane@example.com",
      description: "Project without budget.",
    });
    const leads = await t.run(async (ctx) => ctx.db.query("leads").collect());
    expect(leads[0].budget).toBeUndefined();
  });

  it("does not persist future validation return properties", async () => {
    const t = convexTest(schema, modules);
    const validationResult = {
      name: "Jane Doe",
      email: "jane@example.com",
      budget: "€5k-€10k",
      description: "Need a CV pipeline for retail analytics.",
      futureValidatorProperty: "must not persist",
    };

    const leadId = await t.run((ctx) =>
      insertSubmittedLead(ctx, validationResult, 1_750_000_000_000, 1_750_000_000_001),
    );
    const lead = await t.run(async (ctx) => ctx.db.get(leadId));

    expect(lead).not.toHaveProperty("futureValidatorProperty");
    expect(lead).toMatchObject({
      name: validationResult.name,
      email: validationResult.email,
      budget: validationResult.budget,
      description: validationResult.description,
      createdAt: 1_750_000_000_000,
      emailNotificationStatus: "pending",
      emailNotificationUpdatedAt: 1_750_000_000_001,
    });
  });

  it("does not persist schema-valid fields outside the submit allowlist", async () => {
    const t = convexTest(schema, modules);
    const validationResult = {
      name: "Jane Doe",
      email: "jane@example.com",
      budget: undefined,
      description: "Need a CV pipeline for retail analytics.",
      emailNotificationError: "must not persist",
    };

    const leadId = await t.run((ctx) =>
      insertSubmittedLead(ctx, validationResult, 1_750_000_000_000, 1_750_000_000_001),
    );
    const lead = await t.run(async (ctx) => ctx.db.get(leadId));

    expect(lead).not.toHaveProperty("emailNotificationError");
  });

  it("CVX-003: rejects empty name", async () => {
    const t = convexTest(schema, modules);
    await expect(
      t.mutation(api.leads.submitLead, {
        clientToken: CLIENT_A,
        name: "",
        email: "jane@example.com",
        description: "Valid description.",
      }),
    ).rejects.toThrow(CONTACT_LEAD_VALIDATION_ERROR);
    const leads = await t.run(async (ctx) => ctx.db.query("leads").collect());
    expect(leads).toHaveLength(0);
  });

  it("CVX-008: rejects whitespace-only name", async () => {
    const t = convexTest(schema, modules);
    await expect(
      t.mutation(api.leads.submitLead, {
        clientToken: CLIENT_A,
        name: " \t\n ",
        email: "jane@example.com",
        description: "Valid description.",
      }),
    ).rejects.toThrow(CONTACT_LEAD_VALIDATION_ERROR);
    const leads = await t.run(async (ctx) => ctx.db.query("leads").collect());
    expect(leads).toHaveLength(0);
  });

  it("CVX-004: rejects missing email", async () => {
    const t = convexTest(schema, modules);
    await expect(
      t.mutation(api.leads.submitLead, {
        clientToken: CLIENT_A,
        name: "Jane",
        email: "   ",
        description: "Valid description.",
      }),
    ).rejects.toThrow(CONTACT_LEAD_VALIDATION_ERROR);
  });

  it("CVX-005: rejects missing description", async () => {
    const t = convexTest(schema, modules);
    await expect(
      t.mutation(api.leads.submitLead, {
        clientToken: CLIENT_A,
        name: "Jane",
        email: "jane@example.com",
        description: "   ",
      }),
    ).rejects.toThrow(CONTACT_LEAD_VALIDATION_ERROR);
  });

  it("CVX-006: rejects invalid email formats", async () => {
    const t = convexTest(schema, modules);
    for (const email of ["not-an-email", "a@", "@b.com"]) {
      await expect(
        t.mutation(api.leads.submitLead, {
          clientToken: CLIENT_A,
          name: "Jane",
          email,
          description: "Valid description.",
        }),
      ).rejects.toThrow(CONTACT_LEAD_VALIDATION_ERROR);
    }
  });

  it("CVX-007: rejects invalid budget enum", async () => {
    const t = convexTest(schema, modules);
    await expect(
      t.mutation(api.leads.submitLead, {
        clientToken: CLIENT_A,
        name: "Jane",
        email: "jane@example.com",
        budget: "€999k",
        description: "Valid description.",
      }),
    ).rejects.toThrow(CONTACT_LEAD_VALIDATION_ERROR);
  });

  it("CVX-009: rejects oversized name", async () => {
    const t = convexTest(schema, modules);
    await expect(
      t.mutation(api.leads.submitLead, {
        clientToken: CLIENT_A,
        name: "x".repeat(201),
        email: "jane@example.com",
        description: "Valid description.",
      }),
    ).rejects.toThrow(CONTACT_LEAD_VALIDATION_ERROR);
  });

  it("CVX-010: rejects oversized description", async () => {
    const t = convexTest(schema, modules);
    await expect(
      t.mutation(api.leads.submitLead, {
        clientToken: CLIENT_A,
        name: "Jane",
        email: "jane@example.com",
        description: "x".repeat(5001),
      }),
    ).rejects.toThrow(CONTACT_LEAD_VALIDATION_ERROR);
  });

  it("CVX-011: stores XSS-like payload as plain text", async () => {
    const t = convexTest(schema, modules);
    const payload = "<script>alert(1)</script>";
    await t.mutation(api.leads.submitLead, {
      clientToken: CLIENT_A,
      name: payload,
      email: "jane@example.com",
      description: "Valid description.",
    });
    const leads = await t.run(async (ctx) => ctx.db.query("leads").collect());
    expect(leads[0].name).toBe(payload);
  });

  it("CVX-012: accepts unicode and emoji", async () => {
    const t = convexTest(schema, modules);
    await t.mutation(api.leads.submitLead, {
      clientToken: CLIENT_A,
      name: "Jane 🚀",
      email: "jane@example.com",
      description: "项目说明",
    });
    const leads = await t.run(async (ctx) => ctx.db.query("leads").collect());
    expect(leads[0].name).toBe("Jane 🚀");
    expect(leads[0].description).toBe("项目说明");
  });

  it("rejects malformed public requests generically before storing or scheduling", async () => {
    const logSpies = (["log", "info", "warn", "error", "debug"] as const).map((method) =>
      vi.spyOn(console, method).mockImplementation(() => undefined),
    );
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const valid = { name: "Jane", email: "jane@example.com", description: "Private free text." };
    // A caller without generated types can still send arbitrary Convex fields.
    const rawSubmitLead = makeFunctionReference<"mutation", Record<string, Value>>("leads:submitLead");
    const invalidRequests: Record<string, Value>[] = [
      ...["name", "email", "description", "budget"].flatMap((field) =>
        [null, false, 42, [], { private: "Wrong shape" }].map((value) => ({
          ...valid, [field]: value,
        })),
      ),
      { email: valid.email, description: valid.description },
      { name: valid.name, description: valid.description },
      { name: valid.name, email: valid.email },
      { ...valid, emailNotificationStatus: "sent" },
      { ...valid, email: `${"a".repeat(250)}@b.cd` },
      { ...valid, budget: " ".repeat(65) },
      { ...valid, name: "\r\nJane" },
      { ...valid, description: "\u000BPrivate free text." },
      { ...valid, description: "Private free text.\u000C" },
      {
        name: "Jane",
        email: "jane@example.com",
        description: "Valid description.",
        unexpected: "private extra field",
      },
      {
        name: { private: "Jane" },
        email: "jane@example.com",
        description: "Valid description.",
      },
      {
        name: "Jane\u0000Doe",
        email: "jane@example.com",
        description: "Valid description.",
      },
      {
        name: "Jane",
        email: "jane@example.com",
        description: " ".repeat(10_001),
      },
    ];

    for (const request of invalidRequests) {
      const t = convexTest(schema, modules);
      const error = await t
        .mutation(rawSubmitLead, request)
        .then(() => undefined)
        .catch((caught: unknown) => caught);

      expect(error).toBeDefined();
      expect(error).toMatchObject({ data: CONTACT_LEAD_VALIDATION_ERROR });
      expect(String(error)).not.toContain("private extra field");
      expect(String(error)).not.toContain(valid.description);
      const leads = await t.run(async (ctx) => ctx.db.query("leads").collect());
      const scheduled = await t.run(async (ctx) =>
        ctx.db.system.query("_scheduled_functions").collect(),
      );
      expect(leads).toHaveLength(0);
      expect(scheduled).toHaveLength(0);
    }
    for (const logSpy of logSpies) expect(logSpy).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("uses canonical values for storage, email jobs, and the email rate limit", async () => {
    vi.useFakeTimers();
    const t = convexTest(schema, modules);
    const canonical = {
      name: "Jane 👩‍💻",
      email: "canonical@example.com",
      budget: "€10k-€25k",
      description: "First line\n\tSecond line\nThird line",
    };
    for (const email of [" CANONICAL@EXAMPLE.COM ", "Canonical@example.com", canonical.email]) {
      await t.mutation(api.leads.submitLead, {
        clientToken: CLIENT_A,
        name: `  ${canonical.name}  `,
        email,
        budget: `  ${canonical.budget}  `,
        description: "  First line\r\n\tSecond line\rThird line  ",
      });
    }
    await expect(t.mutation(api.leads.submitLead, { ...canonical, clientToken: CLIENT_A })).rejects.toThrow(
      /This email already sent several messages recently/,
    );
    const leads = await t.run((ctx) => ctx.db.query("leads").collect());
    const jobs = await t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect());
    expect(leads).toHaveLength(3);
    expect(jobs).toHaveLength(3);
    for (const lead of leads) expect(lead).toMatchObject(canonical);
    for (const job of jobs) expect(job.args).toEqual([expect.objectContaining(canonical)]);
  });

  it("rejects 4th submit from same email within one hour", async () => {
    const t = convexTest(schema, modules);
    const input = {
      name: "Jane",
      email: "rate-limit@example.com",
      description: "Rate limit check.",
    clientToken: CLIENT_A,
    };
    for (let i = 0; i < 3; i++) {
      await t.mutation(api.leads.submitLead, input);
    }
    await expect(t.mutation(api.leads.submitLead, input)).rejects.toThrow(
      /This email already sent several messages recently/,
    );
    const leads = await t.run(async (ctx) => ctx.db.query("leads").collect());
    expect(leads).toHaveLength(3);
  });

  it("rejects submissions when the global contact throttle is full", async () => {
    const now = new Date("2026-06-15T12:00:00.000Z");
    vi.useFakeTimers();
    vi.setSystemTime(now);

    const t = convexTest(schema, modules);
    for (let i = 0; i < 30; i++) {
      await t.run(async (ctx) => {
        await ctx.db.insert("leads", {
          name: `Lead ${i}`,
          email: `global-${i}@example.com`,
          description: "Recent global contact.",
          createdAt: now.getTime() - 1,
        });
      });
    }

    await expect(
      t.mutation(api.leads.submitLead, {
        clientToken: CLIENT_A,
        name: "Jane",
        email: "global-limit@example.com",
        description: "Global throttle should reject.",
      }),
    ).rejects.toThrow(/The site is receiving too many requests/);
  });

  it("allows a submit when one prior lead is exactly on the rate-limit boundary", async () => {
    const now = new Date("2026-06-15T12:00:00.000Z");
    vi.useFakeTimers();
    vi.setSystemTime(now);

    const t = convexTest(schema, modules);
    const email = "boundary@example.com";
    const cutoff = now.getTime() - 3_600_000;

    await t.run(async (ctx) => {
      await ctx.db.insert("leads", {
        name: "Boundary",
        email,
        description: "Exactly one hour ago.",
        createdAt: cutoff,
      });
      await ctx.db.insert("leads", {
        name: "Recent One",
        email,
        description: "Inside the window.",
        createdAt: cutoff + 1,
      });
      await ctx.db.insert("leads", {
        name: "Recent Two",
        email,
        description: "Also inside the window.",
        createdAt: now.getTime() - 1,
      });
    });

    await expect(
      t.mutation(api.leads.submitLead, {
        clientToken: CLIENT_A,
        name: "Jane",
        email,
        description: "Boundary submit should pass.",
      }),
    ).resolves.toEqual({ success: true });

    const leads = await t.run(async (ctx) =>
      ctx.db
        .query("leads")
        .withIndex("by_email_and_createdAt", (q) => q.eq("email", email))
        .collect(),
    );
    expect(leads).toHaveLength(4);
  });

  it("CVX-013: allows parallel duplicate submits", async () => {
    const t = convexTest(schema, modules);
    const input = {
      name: "Jane",
      email: "jane@example.com",
      description: "Same inquiry twice.",
    clientToken: CLIENT_A,
    };
    await Promise.all([
      t.mutation(api.leads.submitLead, input),
      t.mutation(api.leads.submitLead, input),
    ]);
    const leads = await t.run(async (ctx) => ctx.db.query("leads").collect());
    expect(leads).toHaveLength(2);
  });

  it("drops a honeypot submission without storing a lead or scheduling email", async () => {
    const t = convexTest(schema, modules);
    for (const hpField of ["https://spam.example", "   "]) {
      const result = await t.mutation(api.leads.submitLead, {
        name: "Bot",
        email: "not-an-email",
        description: "",
        hp_field: hpField,
      clientToken: CLIENT_A,
      });
      expect(result).toEqual({ success: true });
    }
    const leads = await t.run(async (ctx) => ctx.db.query("leads").collect());
    const limits = await t.run(async (ctx) => ctx.db.query("contactRateLimits").collect());
    const scheduled = await t.run(async (ctx) => ctx.db.system.query("_scheduled_functions").collect());
    expect(leads).toHaveLength(0);
    expect(limits).toHaveLength(0);
    expect(scheduled).toHaveLength(0);
  });

  it("does not let one client flood block a different client", async () => {
    expect(CLIENT_RATE_LIMIT_MAX_SUBMISSIONS).toBeLessThan(GLOBAL_RATE_LIMIT_MAX_SUBMISSIONS);
    const t = convexTest(schema, modules);
    for (let i = 0; i < CLIENT_RATE_LIMIT_MAX_SUBMISSIONS; i++) {
      await t.mutation(api.leads.submitLead, {
        name: "Client A",
        email: `flood-a-${i}@example.com`,
        description: "Flood.",
      clientToken: CLIENT_A,
      });
    }
    await expect(
      t.mutation(api.leads.submitLead, {
        name: "Client A",
        email: "flood-a-extra@example.com",
        description: "Flood.",
      clientToken: CLIENT_A,
      }),
    ).rejects.toThrow(CLIENT_RATE_LIMIT_ERROR);
    await expect(
      t.mutation(api.leads.submitLead, {
        name: "Client B",
        email: "flood-b@example.com",
        description: "Still open.",
        clientToken: CLIENT_B,
      }),
    ).resolves.toEqual({ success: true });
    const leads = await t.run(async (ctx) => ctx.db.query("leads").collect());
    expect(leads).toHaveLength(CLIENT_RATE_LIMIT_MAX_SUBMISSIONS + 1);
    expect(leads.some((lead) => lead.email === "flood-b@example.com")).toBe(true);
  });

  it("removes expired rate-limit keys without deleting active keys or submitted leads", async () => {
    vi.useFakeTimers();
    const t = convexTest(schema, modules);
    const cutoff = Date.now() - 10 * 60 * 1000;
    await t.run(async (ctx) => {
      for (const createdAt of [cutoff - 1, cutoff, cutoff + 1]) {
        await ctx.db.insert("contactRateLimits", { clientKey: "fixture", createdAt });
      }
    });
    await t.mutation(api.leads.submitLead, {
      name: "Jane",
      email: "jane@example.com",
      description: "Valid description.",
      clientToken: CLIENT_A,
    });
    await t.mutation(internal.leads.purgeExpiredContactRateLimits, {});
    const limits = await t.run((ctx) => ctx.db.query("contactRateLimits").collect());
    expect(limits.map((row) => row.createdAt)).toEqual([cutoff + 1, Date.now()]);
    expect(await t.run((ctx) => ctx.db.query("leads").collect())).toHaveLength(1);
  });

  it("rejects a submission that has no client IP and no valid client token", async () => {
    const t = convexTest(schema, modules);
    await expect(
      t.mutation(api.leads.submitLead, {
        name: "Jane",
        email: "jane@example.com",
        description: "Valid description.",
      }),
    ).rejects.toThrow(CONTACT_LEAD_VALIDATION_ERROR);
    const leads = await t.run(async (ctx) => ctx.db.query("leads").collect());
    expect(leads).toHaveLength(0);
  });
});

describe("contact client key", () => {
  it("keeps one budget per IP and falls back to a validated token", () => {
    expect(resolveContactClientKey("203.0.113.5", CLIENT_A)).toBe("ip:203.0.113.5");
    expect(resolveContactClientKey(" 203.0.113.5 ", CLIENT_B)).toBe("ip:203.0.113.5");
    expect(resolveContactClientKey("203.0.113.9", CLIENT_A)).toBe("ip:203.0.113.9");
    expect(resolveContactClientKey(null, CLIENT_A)).toBe(`token:${CLIENT_A}`);
    expect(() => resolveContactClientKey(null, "not-a-token")).toThrow(CONTACT_LEAD_VALIDATION_ERROR);
    expect(() => resolveContactClientKey("", undefined)).toThrow(CONTACT_LEAD_VALIDATION_ERROR);
  });

  it("treats a non-empty honeypot as filled and strips abuse fields before validation", () => {
    expect(splitContactSubmission({
      name: "Jane",
      email: "jane@example.com",
      description: "Hello",
      hp_field: "",
    clientToken: CLIENT_A,
    })).toEqual({
      honeypotFilled: false,
      clientToken: CLIENT_A,
      clientTokenMalformed: false,
      lead: { name: "Jane", email: "jane@example.com", description: "Hello" },
    });
    expect(splitContactSubmission({ hp_field: "https://spam.example", clientToken: 12 }).honeypotFilled).toBe(true);
    expect(splitContactSubmission({ clientToken: 12 }).clientTokenMalformed).toBe(true);
  });
});

describe("contact email notification", () => {
  const leadId = "lead_123" as Id<"leads">;
  const lead = {
    leadId,
    name: "Jane Doe",
    email: "jane@example.com",
    budget: "€5k-€10k",
    description: "Need a CV pipeline for retail analytics.",
  };

  it("builds the Resend payload with sender, recipient, reply-to, subject, and body", () => {
    const payload = buildContactEmailPayload(lead, {
      from: "Portfolio Contact <hello@vivekapatel.com>",
      recipient: "vivek@example.com",
    });

    expect(payload).toMatchObject({
      from: "Portfolio Contact <hello@vivekapatel.com>",
      to: ["vivek@example.com"],
      reply_to: "jane@example.com",
      subject: "New lead from Jane Doe",
    });
    expect(payload.text).toContain("Name: Jane Doe");
    expect(payload.text).toContain("Email: jane@example.com");
    expect(payload.text).toContain("Budget: €5k-€10k");
    expect(payload.text).toContain("Need a CV pipeline for retail analytics.");
    expect(payload.text).toContain(`Lead ID: ${leadId}`);
  });

  it("logs and skips Resend when RESEND_API_KEY is missing", async () => {
    const fetchSpy = vi.fn();
    const logger = { error: vi.fn() };

    const result = await sendContactEmailNotification(lead, {
      env: {},
      fetch: fetchSpy as unknown as typeof fetch,
      logger,
    });

    expect(result).toEqual({ status: "missing-api-key" });
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalledWith(
      "sendContactEmail: RESEND_API_KEY is not set. Lead saved:",
      leadId,
    );
  });

  it("logs non-OK Resend responses", async () => {
    const fetchSpy = vi.fn(
      async () => new Response("bad sender", { status: 422 }),
    );
    const logger = { error: vi.fn() };

    const result = await sendContactEmailNotification(lead, {
      env: {
        RESEND_API_KEY: "test-key",
        CONTACT_RECIPIENT_EMAIL: "vivek@example.com",
        RESEND_FROM_EMAIL: "Portfolio Contact <hello@vivekapatel.com>",
      },
      fetch: fetchSpy as unknown as typeof fetch,
      logger,
    });

    expect(result).toEqual({
      status: "resend-error",
      httpStatus: 422,
      body: "bad sender",
    });
    expect(logger.error).toHaveBeenCalledWith(
      "sendContactEmail: Resend API error",
      422,
      "bad sender",
      "leadId:",
      leadId,
    );
  });

  it("builds a missing API key result that can be stored on the lead", async () => {
    const result = await sendContactEmailNotification(lead, {
      env: {},
      fetch: vi.fn() as unknown as typeof fetch,
      logger: { error: vi.fn() },
    });

    expect(result).toEqual({ status: "missing-api-key" });
  });
});

describe("email notification retry state", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("claims stale pending leads transactionally before retry scheduling", async () => {
    const now = new Date("2026-06-15T12:00:00.000Z");
    vi.useFakeTimers();
    vi.setSystemTime(now);

    const t = convexTest(schema, modules);
    const staleUpdatedAt = now.getTime() - 6 * 60 * 1000;
    const leadId = await t.run(async (ctx) =>
      ctx.db.insert("leads", {
        name: "Retry Me",
        email: "retry@example.com",
        description: "Pending too long.",
        createdAt: staleUpdatedAt,
        emailNotificationStatus: "pending",
        emailNotificationUpdatedAt: staleUpdatedAt,
      }),
    );

    const first = await t.mutation(
      internal.leads.claimStaleEmailNotificationRetries,
      { cutoff: now.getTime() - 5 * 60 * 1000 },
    );
    const second = await t.mutation(
      internal.leads.claimStaleEmailNotificationRetries,
      { cutoff: now.getTime() - 5 * 60 * 1000 },
    );

    expect(first).toHaveLength(1);
    expect(first[0]._id).toBe(leadId);
    expect(second).toHaveLength(0);

    const lead = await t.run(async (ctx) => ctx.db.get(leadId));
    expect(lead?.emailNotificationStatus).toBe("retrying");
    expect(lead?.emailNotificationUpdatedAt).toBe(now.getTime());
  });

  it("claiming an individual attempt prevents duplicate sends", async () => {
    const now = new Date("2026-06-15T12:00:00.000Z");
    vi.useFakeTimers();
    vi.setSystemTime(now);

    const t = convexTest(schema, modules);
    const leadId = await t.run(async (ctx) =>
      ctx.db.insert("leads", {
        name: "Send Once",
        email: "once@example.com",
        description: "Only one sender should claim this.",
        createdAt: now.getTime(),
        emailNotificationStatus: "pending",
        emailNotificationUpdatedAt: now.getTime(),
      }),
    );

    const first = await t.mutation(internal.leads.claimEmailNotificationAttempt, {
      leadId,
    });
    const second = await t.mutation(internal.leads.claimEmailNotificationAttempt, {
      leadId,
    });

    expect(first?._id).toBe(leadId);
    expect(second).toBeNull();
    const lead = await t.run(async (ctx) => ctx.db.get(leadId));
    expect(lead?.emailNotificationStatus).toBe("sending");
  });

  it("reclaims stale retrying leads that were claimed but not scheduled", async () => {
    const now = new Date("2026-06-15T12:00:00.000Z");
    vi.useFakeTimers();
    vi.setSystemTime(now);

    const t = convexTest(schema, modules);
    const staleUpdatedAt = now.getTime() - 6 * 60 * 1000;
    const leadId = await t.run(async (ctx) =>
      ctx.db.insert("leads", {
        name: "Retry Again",
        email: "retry-again@example.com",
        description: "Retrying state got stuck.",
        createdAt: staleUpdatedAt,
        emailNotificationStatus: "retrying",
        emailNotificationUpdatedAt: staleUpdatedAt,
      }),
    );

    const claimed = await t.mutation(
      internal.leads.claimStaleEmailNotificationRetries,
      { cutoff: now.getTime() - 5 * 60 * 1000 },
    );

    expect(claimed).toHaveLength(1);
    expect(claimed[0]._id).toBe(leadId);
  });

  it("reclaims stale sending leads that timed out", async () => {
    const now = new Date("2026-06-15T12:00:00.000Z");
    vi.useFakeTimers();
    vi.setSystemTime(now);

    const t = convexTest(schema, modules);
    const staleUpdatedAt = now.getTime() - 6 * 60 * 1000;
    const leadId = await t.run(async (ctx) =>
      ctx.db.insert("leads", {
        name: "Send Timeout",
        email: "timeout@example.com",
        description: "Sending state timed out.",
        createdAt: staleUpdatedAt,
        emailNotificationStatus: "sending",
        emailNotificationUpdatedAt: staleUpdatedAt,
      }),
    );

    const claimed = await t.mutation(
      internal.leads.claimStaleEmailNotificationRetries,
      { cutoff: now.getTime() - 5 * 60 * 1000 },
    );

    expect(claimed).toHaveLength(1);
    expect(claimed[0]._id).toBe(leadId);
    expect(claimed[0].name).toBe("Send Timeout");
  });

  it("keeps transient Resend responses retryable as pending", async () => {
    const now = new Date("2026-06-15T12:00:00.000Z");
    vi.useFakeTimers();
    vi.setSystemTime(now);

    const t = convexTest(schema, modules);
    const leadId = await t.run(async (ctx) =>
      ctx.db.insert("leads", {
        name: "Transient",
        email: "transient@example.com",
        description: "Retry later.",
        createdAt: now.getTime(),
        emailNotificationStatus: "sending",
        emailNotificationUpdatedAt: now.getTime(),
      }),
    );

    await t.mutation(internal.leads.markEmailNotificationStatus, {
      leadId,
      status: "pending",
      error: "Transient Resend API error 500: temporarily unavailable",
    });

    const lead = await t.run(async (ctx) => ctx.db.get(leadId));
    expect(lead?.emailNotificationStatus).toBe("pending");
    expect(lead?.emailNotificationError).toContain("Transient Resend API error");
    expect(lead?.emailNotificationUpdatedAt).toBe(now.getTime());
  });

  it("stops claiming a lead after three cron retries and uses resend_error", async () => {
    const now = new Date("2026-06-15T12:00:00.000Z");
    vi.useFakeTimers();
    vi.setSystemTime(now);

    const t = convexTest(schema, modules);
    const staleUpdatedAt = now.getTime() - 6 * 60 * 1000;
    const leadId = await t.run(async (ctx) =>
      ctx.db.insert("leads", {
        name: "Retry Cap",
        email: "retry-cap@example.com",
        description: "Transient failures should not retry forever.",
        createdAt: staleUpdatedAt,
        emailNotificationStatus: "pending",
        emailNotificationUpdatedAt: staleUpdatedAt,
      }),
    );

    const cutoff = now.getTime() - 5 * 60 * 1000;
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      const claimed = await t.mutation(internal.leads.claimStaleEmailNotificationRetries, {
        cutoff,
      });
      expect(claimed).toHaveLength(1);
      expect(claimed[0]._id).toBe(leadId);
      const afterClaim = await t.run(async (ctx) => ctx.db.get(leadId));
      expect(afterClaim?.emailNotificationAttemptCount).toBe(attempt);
      expect(afterClaim?.emailNotificationStatus).toBe("retrying");
      await t.run(async (ctx) => {
        await ctx.db.patch(leadId, {
          emailNotificationStatus: "pending",
          emailNotificationUpdatedAt: staleUpdatedAt,
        });
      });
    }

    const exhausted = await t.mutation(internal.leads.claimStaleEmailNotificationRetries, {
      cutoff,
    });
    expect(exhausted).toHaveLength(0);
    const lead = await t.run(async (ctx) => ctx.db.get(leadId));
    expect(lead?.emailNotificationStatus).toBe("resend_error");
    expect(lead?.emailNotificationError).toBe("Gave up after 3 email retries.");
    expect(lead?.emailNotificationError).not.toContain("Email notification retry claimed.");

    const secondPass = await t.mutation(internal.leads.claimStaleEmailNotificationRetries, {
      cutoff,
    });
    expect(secondPass).toHaveLength(0);
  });

  it("exhausts a hung sending reclaim against the same retry cap", async () => {
    const now = new Date("2026-06-15T12:00:00.000Z");
    vi.useFakeTimers();
    vi.setSystemTime(now);

    const t = convexTest(schema, modules);
    const staleUpdatedAt = now.getTime() - 6 * 60 * 1000;
    const leadId = await t.run(async (ctx) =>
      ctx.db.insert("leads", {
        name: "Hung Send",
        email: "hung-send@example.com",
        description: "Stuck in sending.",
        createdAt: staleUpdatedAt,
        emailNotificationStatus: "sending",
        emailNotificationUpdatedAt: staleUpdatedAt,
        emailNotificationAttemptCount: 3,
      }),
    );

    const claimed = await t.mutation(internal.leads.claimStaleEmailNotificationRetries, {
      cutoff: now.getTime() - 5 * 60 * 1000,
    });
    expect(claimed).toHaveLength(0);
    const lead = await t.run(async (ctx) => ctx.db.get(leadId));
    expect(lead?.emailNotificationStatus).toBe("resend_error");
    expect(lead?.emailNotificationError).toBe("Gave up after 3 email retries.");
  });

  it("reclaims a hung sending lead under the cap and increments the count", async () => {
    const now = new Date("2026-06-15T12:00:00.000Z");
    vi.useFakeTimers();
    vi.setSystemTime(now);

    const t = convexTest(schema, modules);
    const staleUpdatedAt = now.getTime() - 6 * 60 * 1000;
    const leadId = await t.run(async (ctx) =>
      ctx.db.insert("leads", {
        name: "Hung Under Cap",
        email: "hung-under@example.com",
        description: "Stuck in sending under cap.",
        createdAt: staleUpdatedAt,
        emailNotificationStatus: "sending",
        emailNotificationUpdatedAt: staleUpdatedAt,
        emailNotificationAttemptCount: 2,
      }),
    );

    const claimed = await t.mutation(internal.leads.claimStaleEmailNotificationRetries, {
      cutoff: now.getTime() - 5 * 60 * 1000,
    });
    expect(claimed).toHaveLength(1);
    const underCap = await t.run(async (ctx) => ctx.db.get(leadId));
    expect(underCap?.emailNotificationStatus).toBe("retrying");
    expect(underCap?.emailNotificationAttemptCount).toBe(3);
  });

  it("keeps the retry count when a transient bounce returns the row to pending", async () => {
    const now = new Date("2026-06-15T12:00:00.000Z");
    vi.useFakeTimers();
    vi.setSystemTime(now);

    const t = convexTest(schema, modules);
    const staleUpdatedAt = now.getTime() - 6 * 60 * 1000;
    const leadId = await t.run(async (ctx) =>
      ctx.db.insert("leads", {
        name: "Bounce Count",
        email: "bounce-count@example.com",
        description: "Count must survive pending bounce.",
        createdAt: staleUpdatedAt,
        emailNotificationStatus: "pending",
        emailNotificationUpdatedAt: staleUpdatedAt,
        emailNotificationAttemptCount: 2,
      }),
    );

    await t.mutation(internal.leads.claimStaleEmailNotificationRetries, {
      cutoff: now.getTime() - 5 * 60 * 1000,
    });
    await t.mutation(internal.leads.markEmailNotificationStatus, {
      leadId,
      status: "pending",
      error: "Transient Resend API error 429: rate limited",
    });

    const bounced = await t.run(async (ctx) => ctx.db.get(leadId));
    expect(bounced?.emailNotificationStatus).toBe("pending");
    expect(bounced?.emailNotificationAttemptCount).toBe(3);
  });

  it("does not increment the retry count on an individual send claim", async () => {
    const now = new Date("2026-06-15T12:00:00.000Z");
    vi.useFakeTimers();
    vi.setSystemTime(now);

    const t = convexTest(schema, modules);
    const leadId = await t.run(async (ctx) =>
      ctx.db.insert("leads", {
        name: "Send Claim",
        email: "send-claim@example.com",
        description: "Individual claim is not a cron retry.",
        createdAt: now.getTime(),
        emailNotificationStatus: "retrying",
        emailNotificationUpdatedAt: now.getTime(),
        emailNotificationAttemptCount: 2,
      }),
    );

    const claimed = await t.mutation(internal.leads.claimEmailNotificationAttempt, {
      leadId,
    });
    expect(claimed?._id).toBe(leadId);
    const afterSendClaim = await t.run(async (ctx) => ctx.db.get(leadId));
    expect(afterSendClaim?.emailNotificationStatus).toBe("sending");
    expect(afterSendClaim?.emailNotificationAttemptCount).toBe(2);
  });

  it("does not claim terminal email statuses even with a zero retry count", async () => {
    const now = new Date("2026-06-15T12:00:00.000Z");
    vi.useFakeTimers();
    vi.setSystemTime(now);

    const t = convexTest(schema, modules);
    const staleUpdatedAt = now.getTime() - 6 * 60 * 1000;
    await t.run(async (ctx) => {
      for (const status of ["sent", "missing_api_key", "resend_error", "unexpected_error"] as const) {
        await ctx.db.insert("leads", {
          name: status,
          email: `${status}@example.com`,
          description: "Terminal status must stay unclaimed.",
          createdAt: staleUpdatedAt,
          emailNotificationStatus: status,
          emailNotificationUpdatedAt: staleUpdatedAt,
          emailNotificationAttemptCount: 0,
        });
      }
    });

    const claimed = await t.mutation(internal.leads.claimStaleEmailNotificationRetries, {
      cutoff: now.getTime() - 5 * 60 * 1000,
    });
    expect(claimed).toHaveLength(0);
  });

  it("retries uncapped leads in a mixed batch and exhausts the capped one", async () => {
    const now = new Date("2026-06-15T12:00:00.000Z");
    vi.useFakeTimers();
    vi.setSystemTime(now);

    const t = convexTest(schema, modules);
    const staleUpdatedAt = now.getTime() - 6 * 60 * 1000;
    const [freshId, exhaustedId] = await t.run(async (ctx) => {
      const fresh = await ctx.db.insert("leads", {
        name: "Still Retrying",
        email: "fresh-retry@example.com",
        description: "Under the cap.",
        createdAt: staleUpdatedAt,
        emailNotificationStatus: "pending",
        emailNotificationUpdatedAt: staleUpdatedAt,
      });
      const exhausted = await ctx.db.insert("leads", {
        name: "Already Capped",
        email: "capped@example.com",
        description: "At the cap.",
        createdAt: staleUpdatedAt,
        emailNotificationStatus: "pending",
        emailNotificationUpdatedAt: staleUpdatedAt,
        emailNotificationAttemptCount: 3,
      });
      return [fresh, exhausted];
    });

    const claimed = await t.mutation(internal.leads.claimStaleEmailNotificationRetries, {
      cutoff: now.getTime() - 5 * 60 * 1000,
    });
    expect(claimed).toHaveLength(1);
    expect(claimed[0]._id).toBe(freshId);
    const exhausted = await t.run(async (ctx) => ctx.db.get(exhaustedId));
    expect(exhausted?.emailNotificationStatus).toBe("resend_error");
  });
});
