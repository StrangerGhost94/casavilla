/** Which reminder a charge is due for today: 3 days before, on the day, then 3 and 7 days late. */
export function reminderStage(daysUntilDue: number): "due3" | "due0" | "late3" | "late7" | null {
  if (daysUntilDue >= 1 && daysUntilDue <= 3) return "due3";
  if (daysUntilDue === 0) return "due0";
  if (daysUntilDue <= -7 && daysUntilDue >= -30) return "late7";
  if (daysUntilDue <= -3 && daysUntilDue > -7) return "late3";
  return null;
}
