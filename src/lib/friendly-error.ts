// Keep technical details available in the browser console, not in teacher-facing alerts.
export function friendlyError(error: unknown): string {
  const message = error instanceof Error ? error.message :
    typeof error === "object" && error !== null && "message" in error ? String(error.message) : String(error);
  const week = message.match(/^(Week of \d{4}-\d{2}-\d{2}(?: \(\d+\/\d+\))?:\s*)/i)?.[1] ?? "";
  let simple: string | undefined;
  if (/schema cache|Verify the scheduling migration/i.test(message)) simple = "Feature unavailable. Contact admin.";
  else if (/statement timeout/i.test(message)) simple = "Request took too long. Please try again.";
  else if (/optimizer request exceeded|aborted due to timeout|TimeoutError|within the solve time/i.test(message)) simple = "Timetable generation took too long. Please try again.";
  else if (/fetch failed|failed to fetch|could not connect to the optimizer/i.test(message)) simple = "Connection failed. Please try again.";
  else if (/No schedule can satisfy all approved rules/i.test(message)) simple = "Unable to arrange all duties or lessons. Check teacher availability and timetable rules.";
  if (!simple) return message;
  console.warn("Application error:", message);
  return week + simple + (/no monthly draft was saved/i.test(message) ? " Monthly duties were not saved." : "");
}
