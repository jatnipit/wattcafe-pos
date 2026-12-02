import { execSync } from "node:child_process";

/**
 * เทสต์ทุกตัวคุยกับ Postgres จริง (Supabase local) ไม่ใช่ฐานข้อมูลจำลอง
 * ค่าจึงอ่านจาก stack ที่รันอยู่ ไม่ hardcode ไว้ในโค้ด
 */
function readSupabaseStatus(): Record<string, string> {
  let output: string;

  try {
    output = execSync("npx supabase status -o env", {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch {
    throw new Error(
      "อ่านสถานะ Supabase local ไม่ได้: ให้รัน `npx supabase start` ก่อน หรือใช้ `npm test`",
    );
  }

  const values: Record<string, string> = {};

  for (const line of output.split(/\r?\n/)) {
    const match = /^([A-Z0-9_]+)="?(.*?)"?$/.exec(line.trim());
    if (match) values[match[1]] = match[2];
  }

  return values;
}

/**
 * Supabase CLI บางเวอร์ชันไม่ส่ง `API_URL` ใน `status -o env` แล้ว
 * จึงอนุมานจาก origin ของ `STORAGE_S3_URL` ซึ่งอยู่ host/port เดียวกับ API
 */
function resolveApiUrl(status: Record<string, string>): string | undefined {
  if (status.API_URL) return status.API_URL;

  if (status.STORAGE_S3_URL) {
    try {
      return new URL(status.STORAGE_S3_URL).origin;
    } catch {
      // ปล่อยให้การตรวจด้านล่างรายงานว่าค่าไม่ครบ
    }
  }

  return undefined;
}

/**
 * เขียนเฉพาะเมื่อยังไม่มีค่า
 *
 * ห้ามเขียน `process.env.X = undefined` เพราะ Node จะแปลงเป็นสตริง "undefined"
 * ซึ่ง truthy ทำให้การตรวจด้านล่างผ่านทั้งที่ค่าใช้ไม่ได้
 */
function assignIfMissing(name: string, value: string | undefined): void {
  if (!process.env[name] && value) process.env[name] = value;
}

const needed = [
  "DATABASE_URL",
  "SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
];

if (needed.some((name) => !process.env[name])) {
  const status = readSupabaseStatus();
  const apiUrl = resolveApiUrl(status);

  assignIfMissing("DATABASE_URL", status.DB_URL);
  assignIfMissing("SUPABASE_URL", apiUrl);
  assignIfMissing("NEXT_PUBLIC_SUPABASE_URL", apiUrl);
  assignIfMissing("SUPABASE_SERVICE_ROLE_KEY", status.SERVICE_ROLE_KEY);
  assignIfMissing("NEXT_PUBLIC_SUPABASE_ANON_KEY", status.ANON_KEY);
}

for (const name of [
  "DATABASE_URL",
  "SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
]) {
  if (!process.env[name]) {
    throw new Error(
      `ไม่มี ${name}: รัน \`npx supabase start\` ก่อนแล้วลองใหม่`,
    );
  }
}
