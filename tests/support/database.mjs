// Builds a throwaway database from the real migrations, next to the local
// development database, so tests never touch its data.
import { readdir, readFile } from "node:fs/promises";
import pg from "pg";

const SERVER = process.env.TEST_DATABASE_SERVER ?? "postgresql://postgres:postgres@127.0.0.1:54332";
const LOGIN = SERVER.replace(/\/\/[^@]*@/, "//app_login:app_login@");

async function run(database, work) {
  const client = new pg.Client({ connectionString: `${SERVER}/${database}` });
  await client.connect();
  try {
    return await work(client);
  } finally {
    await client.end();
  }
}

export async function createTestDatabase(name) {
  // DROP DATABASE follows, so refuse any name that is not clearly for tests.
  if (!/^yg_test_[a-z0-9_]+$/.test(name)) throw new Error(`Not a test database name: ${name}`);
  await dropTestDatabase(name);
  await run("postgres", (db) => db.query(`CREATE DATABASE ${name}`));
  await run(name, async (db) => {
    const folder = new URL("../../supabase/migrations/", import.meta.url);
    for (const file of (await readdir(folder)).filter((entry) => entry.endsWith(".sql")).sort()) {
      await db.query(await readFile(new URL(file, folder), "utf8"));
    }
    await db.query(await readFile(new URL("../../supabase/seed.sql", import.meta.url), "utf8"));
  });
  return { ownerUrl: `${SERVER}/${name}`, appUrl: `${LOGIN}/${name}` };
}

export async function dropTestDatabase(name) {
  if (!/^yg_test_[a-z0-9_]+$/.test(name)) throw new Error(`Not a test database name: ${name}`);
  await run("postgres", (db) => db.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`));
}
