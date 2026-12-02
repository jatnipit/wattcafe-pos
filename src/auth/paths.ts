/** รับเฉพาะ path ภายในเว็บ กัน open redirect ผ่าน ?next= */
export function safeNextPath(value: string | null | undefined): string {
  if (!value) return "/";
  if (!value.startsWith("/") || value.startsWith("//")) return "/";
  if (value.includes("\\") || value.length > 512) return "/";
  return value;
}
