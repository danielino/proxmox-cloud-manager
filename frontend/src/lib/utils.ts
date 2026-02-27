// Utility helpers (PatternFly-compatible, no Tailwind dependency)

export function cn(...classes: (string | undefined | null | false)[]): string {
  return classes.filter(Boolean).join(' ');
}
