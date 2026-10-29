import { expect, test } from "bun:test";
import { registrarAvisos } from "../src/lib/push-registration";

function setup() {
  let renewals = 0;
  let creates = 0;
  const subscription = (endpoint: string) => ({
    toJSON: () => ({ endpoint, keys: { p256dh: "test-public-key", auth: "test-auth" } }),
    unsubscribe: async () => { renewals++; return true; },
  }) as unknown as PushSubscription;
  const active = { pushManager: {
    getSubscription: async () => subscription("old"),
    subscribe: async () => { creates++; return subscription("new"); },
  } } as unknown as ServiceWorkerRegistration;
  const inactive = { pushManager: { getSubscription: () => { throw new Error("wrong worker"); } } } as unknown as ServiceWorkerRegistration;
  return { active, inactive, stats: () => ({ renewals, creates }) };
}
test("uses the active ready registration", async () => {
  const s = setup();
  await registrarAvisos(async () => s.inactive, async () => s.active, new Uint8Array(), async () => null);
  expect(s.stats()).toEqual({ renewals: 0, creates: 0 });
});
test("renew local subscription after cross-account RLS conflict without claiming old endpoint", async () => {
  const s = setup(); const saved: string[] = [];
  await registrarAvisos(async () => s.inactive, async () => s.active, new Uint8Array(), async json => {
    saved.push(json.endpoint ?? "");
    return json.endpoint === "old" ? { code: "42501" } : null;
  });
  expect(saved).toEqual(["old", "new"]);
  expect(s.stats()).toEqual({ renewals: 1, creates: 1 });
});
test("does not renew or report success for unrelated persistence failures", async () => {
  const s = setup();
  await expect(registrarAvisos(async () => s.inactive, async () => s.active, new Uint8Array(), async () => ({ code: "network" }))).rejects.toEqual({ code: "network" });
  expect(s.stats().renewals).toBe(0);
});