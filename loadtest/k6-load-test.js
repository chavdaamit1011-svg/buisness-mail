import http from "k6/http";
import { check, sleep } from "k6";

const BASE_URL = (__ENV.BASE_URL || "http://127.0.0.1:3333").replace(/\/+$/, "");

if (/kalpitevolution\.in/i.test(BASE_URL)) {
  throw new Error("SAFETY ABORT: Point BASE_URL only at local or staging, never production.");
}

export const options = {
  stages: [
    { duration: "1m", target: 20 },
    { duration: "2m", target: 20 },
    { duration: "1m", target: 50 },
    { duration: "2m", target: 50 },
    { duration: "1m", target: 100 },
    { duration: "2m", target: 100 },
    { duration: "1m", target: 0 },
  ],
  thresholds: {
    http_req_duration: ["p(95)<500"],
    http_req_failed: ["rate<0.01"],
  },
};

export default function runLoadTest() {
  // 1. Open Login Page
  const loginPage = http.get(`${BASE_URL}/login`);
  check(loginPage, { "login page 200": (r) => r.status === 200 });
  sleep(0.5);

  // 2. Health Check (cached 10s)
  const health = http.get(`${BASE_URL}/api/health`);
  check(health, { "health 200": (r) => r.status === 200 });
  sleep(0.5);

  // 3. Optional Authenticated Flow (set TEST_EMAIL & TEST_PASS env vars)
  if (__ENV.TEST_EMAIL && __ENV.TEST_PASS) {
    const loginRes = http.post(
      `${BASE_URL}/api/auth/login`,
      JSON.stringify({ email: __ENV.TEST_EMAIL, password: __ENV.TEST_PASS }),
      { headers: { "Content-Type": "application/json" } }
    );
    check(loginRes, {
      "login ok or rate-limited": (r) => r.status === 200 || r.status === 429,
    });
    sleep(0.8);

    if (loginRes.status === 200) {
      // 4. Load Settings & Labels
      const settingsRes = http.get(`${BASE_URL}/api/settings`);
      check(settingsRes, { "settings 200": (r) => r.status === 200 });
      sleep(0.5);

      const labelsRes = http.get(`${BASE_URL}/api/labels`);
      check(labelsRes, { "labels 200": (r) => r.status === 200 });
      sleep(0.5);

      // 5. Save Preference (idempotent update)
      const saveRes = http.patch(
        `${BASE_URL}/api/settings`,
        JSON.stringify({ pageSize: 50, density: "comfortable" }),
        { headers: { "Content-Type": "application/json" } }
      );
      check(saveRes, { "save settings 200": (r) => r.status === 200 });
    }
  }

  sleep(1);
}
