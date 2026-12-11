import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc, updateDoc } from "firebase/firestore";
import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rules = fs.readFileSync(path.resolve(__dirname, "../firestore.rules"), "utf8");

let testEnv;

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: "marketflow-demo",
    firestore: {
      rules,
      host: "127.0.0.1",
      port: 8080,
    },
  });
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, "users", "u1"), {
      uid: "u1",
      email: "u1@example.com",
      display_name: "Student One",
      role: "user",
      is_active: true,
    });
    await setDoc(doc(db, "users", "u2"), {
      uid: "u2",
      email: "u2@example.com",
      display_name: "Student Two",
      role: "user",
      is_active: true,
    });
    await setDoc(doc(db, "events", "evt1"), {
      id: "evt1",
      title: "Sample Event",
      editorial_status: "published",
    });
    await setDoc(doc(db, "price_series", "RELIANCE_2025"), {
      symbol: "RELIANCE",
      year: 2025,
      rows: [],
    });
    await setDoc(doc(db, "replay_sessions", "sess1"), {
      id: "sess1",
      user_id: "u1",
    });
    await setDoc(doc(db, "journal_entries", "j1"), {
      id: "j1",
      user_id: "u1",
    });
  });
});

afterAll(async () => {
  await testEnv.cleanup();
});

describe("Firestore security rules", () => {
  it("denies unauthenticated reads and writes across all collections", async () => {
    const unauthDb = testEnv.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(unauthDb, "users", "u1")));
    await assertFails(getDoc(doc(unauthDb, "events", "evt1")));
    await assertFails(getDoc(doc(unauthDb, "price_series", "RELIANCE_2025")));
    await assertFails(setDoc(doc(unauthDb, "events", "evt2"), { title: "Hack" }));
  });

  it("allows user to read own profile only, and denies writing role or other users", async () => {
    const u1Db = testEnv.authenticatedContext("u1").firestore();
    await assertSucceeds(getDoc(doc(u1Db, "users", "u1")));
    await assertFails(getDoc(doc(u1Db, "users", "u2")));
    await assertFails(updateDoc(doc(u1Db, "users", "u1"), { role: "admin" }));
    await assertFails(setDoc(doc(u1Db, "users", "u1"), { role: "admin" }));
  });

  it("denies direct client reads and writes to all backend-owned collections", async () => {
    const u1Db = testEnv.authenticatedContext("u1").firestore();
    await assertFails(getDoc(doc(u1Db, "events", "evt1")));
    await assertFails(getDoc(doc(u1Db, "price_series", "RELIANCE_2025")));
    await assertFails(getDoc(doc(u1Db, "replay_sessions", "sess1")));
    await assertFails(getDoc(doc(u1Db, "journal_entries", "j1")));
    await assertFails(setDoc(doc(u1Db, "replay_sessions", "sess2"), { user_id: "u1" }));
    await assertFails(setDoc(doc(u1Db, "journal_entries", "j2"), { user_id: "u1" }));
  });
});
