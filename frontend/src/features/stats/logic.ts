/** Share of filled tickets, rounded down to a whole percent so "100%" means every ticket. */
export function filledShare(filled: number, total: number): number {
  return total > 0 ? Math.floor((filled * 100) / total) / 100 : 0
}

/** "7 Dec" from "2026-12-07"; the date is a calendar day, so it is read and printed in UTC. */
export function dayLabel(
  day: string,
  format: (value: Date, opts: Intl.DateTimeFormatOptions) => string,
): string {
  return format(new Date(`${day}T00:00:00Z`), { day: '2-digit', month: '2-digit', timeZone: 'UTC' })
}
