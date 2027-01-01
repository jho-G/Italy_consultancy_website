import { EventEmitter } from "node:events";
import { afterEach, expect, it, vi } from "vitest";

const clients = vi.hoisted(() => [] as import("node:events").EventEmitter[]);

vi.mock("pg", () => ({
  Client: class extends EventEmitter {
    constructor() {
      super();
      clients.push(this);
    }
    connect = async () => {};
    query = async () => ({ rows: [] });
    // Cloudflare's socket reports its own closing as an error.
    end = async () => void this.emit("error", new Error("This socket has been closed."));
  },
  Pool: class {},
  types: { setTypeParser: vi.fn(), builtins: { DATE: 1082 } },
}));
vi.mock("@opennextjs/cloudflare", () => ({
  getCloudflareContext: () => ({ env: { HYPERDRIVE: { connectionString: "postgresql://test" } } }),
}));

afterEach(() => vi.unstubAllGlobals());

it("handles connection errors in a Worker, and stays quiet about a normal close", async () => {
  vi.stubGlobal("navigator", { userAgent: "Cloudflare-Workers" });
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  vi.resetModules();
  const { checkDatabaseConnection } = await import("@/lib/db");

  await checkDatabaseConnection();
  expect(clients).toHaveLength(1);
  expect(log).not.toHaveBeenCalled();
  // Without a listener, emitting "error" would throw here.
  expect(clients[0]!.listenerCount("error")).toBe(1);
});
