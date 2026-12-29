// Nepali mobile numbers: 98..., 97... or 96..., with or without +977. Kept as +97798...
export function normalPhone(input: string): string | null {
  const digits = input.replace(/[\s\-()]/g, "").replace(/^(\+|00)/, "");
  const local = digits.startsWith("977") ? digits.slice(3) : digits;
  return /^9[678]\d{8}$/.test(local) ? `+977${local}` : null;
}
