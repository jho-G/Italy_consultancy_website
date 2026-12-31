import { z } from "zod";

if (typeof window !== "undefined") {
  throw new Error("lib/env.ts is server-only and must not be imported in client code.");
}

const postgresUrlSchema = z
  .string()
  .min(1, "DATABASE_URL is required")
  .refine(
    (value) => value.startsWith("postgres://") || value.startsWith("postgresql://"),
    "DATABASE_URL must start with postgres:// or postgresql://",
  );

export const databaseEnvSchema = z.object({
  DATABASE_URL: postgresUrlSchema,
});

export const authEnvSchema = z.object({
  NEXTAUTH_URL: z.url("NEXTAUTH_URL must be a valid URL"),
  NEXTAUTH_SECRET: z.string().min(32, "NEXTAUTH_SECRET must be at least 32 characters"),
  // Left empty in .env files when Google login is not set up.
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  MFA_ENCRYPTION_KEY: z.string().min(32, "MFA_ENCRYPTION_KEY must be at least 32 characters"),
});

export const storageEnvSchema = z.object({
  SUPABASE_URL: z.url("SUPABASE_URL must be a valid URL"),
  SUPABASE_SECRET_KEY: z.string().min(1),
  SUPABASE_STORAGE_BUCKET: z.string().min(1),
});

export const emailEnvSchema = z.object({
  RESEND_API_KEY: z.string().min(1),
  EMAIL_FROM: z.string().min(1),
  RESEND_API_URL: z.url().default("https://api.resend.com"),
});

export const jobsEnvSchema = z.object({
  CRON_SECRET: z.string().min(32, "CRON_SECRET must be at least 32 characters"),
});

type EnvSource = Record<string, string | undefined>;

function formatIssues(error: z.ZodError): string {
  return error.issues
    .map((issue) => `${issue.path.join(".") || "env"}: ${issue.message}`)
    .join("; ");
}

export function parseDatabaseEnv(env: EnvSource) {
  const parsed = databaseEnvSchema.safeParse(env);
  if (!parsed.success) {
    throw new Error(`Invalid database environment: ${formatIssues(parsed.error)}`);
  }
  return parsed.data;
}

export function parseAuthEnv(env: EnvSource) {
  const parsed = authEnvSchema.safeParse(env);
  if (!parsed.success) {
    throw new Error(`Invalid auth environment: ${formatIssues(parsed.error)}`);
  }
  return parsed.data;
}

export function parseStorageEnv(env: EnvSource) {
  const parsed = storageEnvSchema.safeParse(env);
  if (!parsed.success) {
    throw new Error(`Invalid storage environment: ${formatIssues(parsed.error)}`);
  }
  return parsed.data;
}

export function parseEmailEnv(env: EnvSource) {
  const parsed = emailEnvSchema.safeParse(env);
  if (!parsed.success) {
    throw new Error(`Invalid email environment: ${formatIssues(parsed.error)}`);
  }
  return parsed.data;
}

export function parseJobsEnv(env: EnvSource) {
  const parsed = jobsEnvSchema.safeParse(env);
  if (!parsed.success) {
    throw new Error(`Invalid jobs environment: ${formatIssues(parsed.error)}`);
  }
  return parsed.data;
}

/** Lazy getters so static builds don't fail before runtime secrets exist. */
export const getDatabaseEnv = () => parseDatabaseEnv(process.env);
export const getAuthEnv = () => parseAuthEnv(process.env);
export const getStorageEnv = () => parseStorageEnv(process.env);
export const getEmailEnv = () => parseEmailEnv(process.env);
export const getJobsEnv = () => parseJobsEnv(process.env);
