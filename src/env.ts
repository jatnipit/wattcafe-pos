export class MissingEnvError extends Error {
  constructor(name: string) {
    super(`missing environment variable: ${name}`);
    this.name = "MissingEnvError";
  }
}

/**
 * อ่าน env โดยอ้าง `NEXT_PUBLIC_*` แบบ static
 *
 * bundler แทนค่า `process.env.NEXT_PUBLIC_X` ตอน build ได้เฉพาะเมื่อเขียนชื่อ
 * ตรง ๆ ส่วน `process.env[name]` จะไม่ถูกแทน ทำให้บน Cloudflare Workers
 * (ซึ่งไม่มีไฟล์ .env ตอน runtime) อ่านค่าไม่เจอ
 *
 * ค่าที่เป็นความลับยังคงอ่านแบบ dynamic เพื่อให้ Worker secrets ใส่เข้ามา
 * ตอน runtime ได้
 */
function readEnv(name: string): string | undefined {
  if (name === "NEXT_PUBLIC_SUPABASE_URL") {
    return process.env.NEXT_PUBLIC_SUPABASE_URL;
  }
  if (name === "NEXT_PUBLIC_SUPABASE_ANON_KEY") {
    return process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  }
  return process.env[name];
}

export function requireEnv(name: string): string {
  const value = readEnv(name);
  if (!value) throw new MissingEnvError(name);
  return value;
}

export function optionalEnv(name: string): string | undefined {
  const value = readEnv(name);
  return value ? value : undefined;
}
