import { beforeEach, describe, expect, it, vi } from "vitest";

const { query, release, connect } = vi.hoisted(() => {
  const query = vi.fn();
  const release = vi.fn();
  return { query, release, connect: vi.fn(async () => ({ query, release })) };
});

vi.mock("pg", () => ({
  Client: vi.fn(),
  Pool: class {
    connect = connect;
    on = vi.fn();
  },
  types: { setTypeParser: vi.fn(), builtins: { DATE: 1082 } },
}));

import { withAppUser } from "@/lib/db";

const userId = "a0000000-0000-4000-8000-000000000001";

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("DATABASE_URL", "postgresql://test:test@localhost:5432/test");
  query.mockImplementation(async (sql: string) => ({ command: sql }));
});

describe("withAppUser input validation", () => {
  it("rejects malformed userId before opening a DB connection", async () => {
    await expect(
      withAppUser({ userId: "not-a-uuid", role: "app_student" }, async () => "ok"),
    ).rejects.toThrow(/Invalid UUID/);
    expect(connect).not.toHaveBeenCalled();
  });

  it("rejects unexpected PostgreSQL roles", async () => {
    await expect(
      withAppUser(
        {
          userId,
          // @ts-expect-error testing runtime role allow-list guard
          role: "postgres",
        },
        async () => "ok",
      ),
    ).rejects.toThrow(/app_staff/);
    expect(connect).not.toHaveBeenCalled();
  });
});

describe("withAppUser transactions", () => {
  it("sets the role and user before the callback, then commits", async () => {
    const result = await withAppUser({ userId, role: "app_staff" }, async (client) => {
      await client.query("SELECT 1");
      return "ok";
    });
    expect(result).toBe("ok");
    expect(query.mock.calls).toEqual([
      ["BEGIN"],
      ["SET LOCAL ROLE app_staff"],
      ["SELECT set_config('app.user_id', $1, true)", [userId]],
      ["SELECT 1"],
      ["COMMIT"],
    ]);
    expect(release).toHaveBeenCalledWith(false);
  });

  it("throws when PostgreSQL turns COMMIT into ROLLBACK after a swallowed error", async () => {
    query.mockImplementation(async (sql: string) => ({ command: sql === "COMMIT" ? "ROLLBACK" : sql }));
    await expect(withAppUser({ userId, role: "app_staff" }, async () => "ok")).rejects.toThrow(/rolled back/);
  });

  it("rolls back and passes on the callback's error", async () => {
    await expect(
      withAppUser({ userId, role: "app_staff" }, async () => {
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    expect(query).toHaveBeenLastCalledWith("ROLLBACK");
    expect(release).toHaveBeenCalledWith(false);
  });

  it("destroys the connection when it cannot roll back", async () => {
    query.mockImplementation(async (sql: string) => {
      if (sql === "ROLLBACK") throw new Error("connection lost");
      return { command: sql };
    });
    await expect(
      withAppUser({ userId, role: "app_staff" }, async () => {
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    expect(release).toHaveBeenCalledWith(true);
  });
});
