import { test } from "node:test";
import assert from "node:assert/strict";
import { publicAreaFields } from "../server/area-privacy.js";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDatabase } from "../server/local-db.js";
import { seedCatalog, seedDemo } from "../server/seed.js";
import { createApi } from "../server/api.js";
import { processPhoto } from "../server/photo.js";

async function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "giasu-area-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const db = openDatabase(join(dir, "db.sqlite"));
  seedCatalog(db);
  await seedDemo(db, "TestStudy2026!");
  const app = createApi(db, { processPhoto, limit: false, sendEmail: async () => {} });
  const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const client = () => {
    let cookie = "";
    return {
      async request(path, method = "GET", body) {
        const r = await fetch(base + "/api" + path, {
          method,
          headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) },
          body: body === undefined ? undefined : JSON.stringify(body),
        });
        const set = r.headers.get("set-cookie");
        if (set) cookie = set.split(";")[0];
        return { status: r.status, data: r.status === 204 ? null : await r.json() };
      },
      async login(slug) {
        const r = await this.request("/auth/login", "POST", { email: `${slug}@demo.giasu.test`, password: "TestStudy2026!" });
        assert.equal(r.status, 200);
        return r.data.user;
      },
    };
  };
  return { db, client };
}

test("tutor profile saves the offline teaching area and hides exact coordinates publicly", async (t) => {
  const { client } = await fixture(t);
  const tutor = client();
  await tutor.login("chau");
  const profile = (await tutor.request("/tutor/profile")).data;
  const saved = await tutor.request("/tutor/profile", "PUT", {
    ...profile,
    mode: "both",
    area_lat: 21.0285,
    area_lng: 105.8542,
    area_km: 8,
  });
  assert.equal(saved.status, 200);
  const after = (await tutor.request("/tutor/profile")).data;
  assert.equal(after.area_lat, 21.0285);
  assert.equal(after.area_lng, 105.8542);
  assert.equal(after.area_km, 8);

  // The public card keeps the radius, but its center is the middle of a ~3 km map cell, not the tutor's pin.
  const publicView = (await tutor.request(`/tutors/${after.user_id}`)).data;
  assert.equal(publicView.area_km, 8);
  assert.equal(publicView.area_blurred, 1);
  assert.notEqual(publicView.area_lat, 21.0285);
  assert.notEqual(publicView.area_lng, 105.8542);
  const latDistance = Math.abs(publicView.area_lat - 21.0285) * 110.574;
  const lngDistance = Math.abs(publicView.area_lng - 105.8542) * 111.32 * Math.cos(21.0285 * Math.PI / 180);
  assert.ok(Math.hypot(latDistance, lngDistance) <= 2.5, "still the right neighbourhood");
  const repeat = (await tutor.request(`/tutors/${after.user_id}`)).data;
  assert.equal(repeat.area_lat, publicView.area_lat);
  assert.equal(repeat.area_lng, publicView.area_lng);
});

// N2: the shift used to come from the tutor's id alone, so anyone could subtract it and get the exact pin.
test("two tutors living in the same map cell look identical, so nobody can work back to a pin", () => {
  const at = (user_id, area_lat, area_lng) => { const f = publicAreaFields({ user_id, mode: "both", area_lat, area_lng, area_km: 5 }); return [f.area_lat, f.area_lng]; };
  const here = at(1, 10.7769, 106.7009);
  assert.deepEqual(at(2, 10.7769, 106.7009), here, "nothing depends on who the tutor is");
  assert.deepEqual(at(1, 10.7712, 106.6921), here, "a pin about a kilometre away gives the same point");
  assert.deepEqual(at(1, ...here), here, "blurring twice changes nothing");
  // Every pin of a grid over the city stays within one cell of its public point, and is never the point itself by rule.
  for (let i = 0; i < 400; i++) {
    const lat = 10.6 + i * 0.00071, lng = 106.5 + i * 0.00093, [a, b] = at(1, lat, lng);
    assert.ok(Math.abs(a - lat) <= 0.01501 && Math.abs(b - lng) <= 0.01501, `${lat},${lng}`);
  }
  assert.deepEqual(publicAreaFields({ user_id: 1, mode: "online", area_lat: 10, area_lng: 106, area_km: 5 }), {});
});

test("area fields reject out-of-range values", async (t) => {
  const { client } = await fixture(t);
  const tutor = client();
  await tutor.login("chau");
  const profile = (await tutor.request("/tutor/profile")).data;
  for (const bad of [
    { area_lat: 91 },
    { area_lat: -91 },
    { area_lng: 181 },
    { area_km: 0 },
    { area_km: 31 },
  ]) {
    const r = await tutor.request("/tutor/profile", "PUT", { ...profile, ...bad });
    assert.equal(r.status, 400, JSON.stringify(bad));
  }
});
