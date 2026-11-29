export function formatIST(isoString: string | Date): string {
  const d = typeof isoString === 'string' ? new Date(isoString) : isoString;
  if (Number.isNaN(d.getTime())) return String(isoString);
  const formatted = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(d);
  return `${formatted} IST`;
}
