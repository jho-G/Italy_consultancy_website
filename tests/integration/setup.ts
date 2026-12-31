import { createTestDatabase, dropTestDatabase } from "../support/database.mjs";

export default async function setup() {
  await createTestDatabase("yg_test_integration");
  return () => dropTestDatabase("yg_test_integration");
}
