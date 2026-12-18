import "dotenv/config";
import { runRoundReminderWorker } from "../../lib/workflow/round-reminder-worker";
import { fillProtocolDeviationsOnce } from "../../lib/self-inspection/protocol-deviation-fill";

// Once each morning (2026-09-30): e-mail today's rounds to their responsible person (off until
// ROUND_EMAIL_DELIVERY_ENABLED is set). Prints counts only, never addresses. Since 2026-10-27 (punkt 3) the job makes no
// work orders: a round is held by a work order a person made for a period.
// Brister i äldre protokoll (2026-12-06): after the reminders, once, the brister of protocols färdigställda before Avvikelser got
// them get their entries (lib/self-inspection/protocol-deviation-fill.ts); later mornings it only sees that it is done.
async function main() {
  const result = await runRoundReminderWorker();
  let fill: unknown;
  try { fill = await fillProtocolDeviationsOnce(); }
  catch (error) { fill = { error: error instanceof Error ? error.name : "ProtocolDeviationFillError" }; process.exitCode = 1; }
  console.log(JSON.stringify({ reminders: result, protocolDeviations: fill }));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.name : "RoundReminderWorkerError");
  process.exitCode = 1;
});
