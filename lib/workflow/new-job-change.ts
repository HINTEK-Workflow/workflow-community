/**
 * Osparade ändringar i ett jobb (rond på telefon, 2026-11-30): a job differs from what was saved, or – for a new job – from the
 * blank start. A new job also fills in fields by itself while it opens (the work order's customer and place, the place's name in
 * the protocol, the responsible person, the form's own defaults), and it may even start over once when its form arrives. None of
 * that is the person's change: a new job counts as changed only once the person has typed, picked or tapped something in it
 * (the same touch that lets its autosave start, R2-KTR-01), or when a draft of their own has been brought back. Otherwise the
 * page's guard switched on and off while the job opened, and the phone's back guard took its own step off its history entry
 * for the person's Bakåt and asked "Kasta ändringarna?" before anything had been done.
 */
export function jobHasUnsavedChange(input: {
  /** The job exists already (opened by its id): any difference from the saved job is a change. */
  saved: boolean;
  /** The person has typed, picked or tapped something in the new job, or a draft of theirs was brought back. */
  touched: boolean;
  /** The job's fields differ from the saved job, or from the new job's blank start. */
  differs: boolean;
}): boolean {
  return input.differs && (input.saved || input.touched);
}
