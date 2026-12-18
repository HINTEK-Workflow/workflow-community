import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/session";
import { ApiError, body, checkOrigin, failure } from "@/lib/kfid/server";
import { mailConfig } from "@/lib/mail/settings-server";
import { currentPushSettings } from "@/lib/push/settings-server";
import { availableNoticeKinds, chosenNoticeKinds, noticePreferenceInput, normalizeNoticeKinds, storedNoticeKinds } from "@/lib/workflow/notice-channels";
import { MACHINE_ALARM_KIND } from "@/lib/machine/alarm-notice";
import { ISSUES_VIEW } from "@ee/present";

/** The kinds the person may choose here: the product kinds for the superadmin, Mina ärenden where the installation has Ärenden. */
const offeredKinds = (user: { role: string }) => availableNoticeKinds({ superadmin: user.role === "SUPERADMIN", issues: Boolean(ISSUES_VIEW) });

/**
 * Before the person has saved anything, machine alarms already reach them (lib/machine/alarm-notice.ts alarmRecipients), so the
 * choice shows as on – a first save of other kinds must not turn the alarms off without the person seeing it (resa 2026-11-06).
 */
const UNSAVED_KINDS = [MACHINE_ALARM_KIND];

export const dynamic = "force-dynamic";

/**
 * Notiser per e-post och push (2026-10-07): the signed-in person's own choices – channel and kinds, nothing on
 * from the start. The row is the person's own (their id from the session, never one from the request).
 */
async function me() {
  const user = await getCurrentUser();
  if (!user) throw new ApiError(401, "Logga in för att fortsätta.");
  return user;
}

export async function GET() {
  try {
    const user = await me();
    const [preference, mail, push, devices] = await Promise.all([
      prisma.noticePreference.findUnique({ where: { userId: user.id } }),
      mailConfig(), currentPushSettings(), prisma.pushSubscription.count({ where: { userId: user.id } }),
    ]);
    const kinds = offeredKinds(user);
    // Mina ärenden (2026-12-03) is on until turned off (chosenNoticeKinds), whether the person saved anything before or not.
    return NextResponse.json({
      preference: { email: preference?.email ?? false, push: Boolean(preference?.push) && devices > 0, kinds: chosenNoticeKinds(preference ? preference.kinds : UNSAVED_KINDS, kinds.map((kind) => kind.key)), machineAlarmNight: preference?.machineAlarmNight ?? false, requiredNotices: preference?.requiredNotices ?? true, sms: preference?.sms ?? false },
      kinds,
      // The choice is saved whatever the installation can do now; this says what happens with it.
      email: { available: mail.delivery.notices && !mail.blockedReason,
        reason: mail.blockedReason ?? (mail.delivery.notices ? null : "E-postnotiser är inte påslagna på den här installationen ännu. Ditt val sparas och gäller när de slås på.") },
      push: { available: push.ready, publicKey: push.ready ? push.publicKey : "", devices,
        reason: push.blockedReason ?? (push.ready ? null : "Webbpush är inte påslaget på den här installationen.") },
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return failure(error);
  }
}

export async function PUT(request: Request) {
  try {
    checkOrigin(request);
    const user = await me();
    const input = noticePreferenceInput.parse(await body(request));
    const allowed = offeredKinds(user).map((kind) => kind.key);
    if (input.kinds.some((kind) => !(allowed as string[]).includes(kind))) throw new ApiError(400, "Den sortens notiser finns inte för dig.");
    const kinds = normalizeNoticeKinds(input.kinds, input.kinds);
    // A kind on from the start is stored only as turned off (storedNoticeKinds); the answer is the choice as the page shows it.
    const stored = storedNoticeKinds(kinds, allowed);
    // Push is switched on and off per device (./push); this saves e-mail, which kinds and (E6) the person's own yes to
    // machine alarms at night – only ever the person's own row, and only when the request says so.
    const night = input.machineAlarmNight === undefined ? {} : { machineAlarmNight: input.machineAlarmNight };
    const required = input.requiredNotices === undefined ? {} : { requiredNotices: input.requiredNotices };
    // SMS (2026-12-01): the person's own yes; it is used only where the company allows SMS and the number is verified.
    const sms = input.sms === undefined ? {} : { sms: input.sms };
    const saved = await prisma.noticePreference.upsert({ where: { userId: user.id }, update: { email: input.email, kinds: stored, ...night, ...required, ...sms }, create: { userId: user.id, email: input.email, kinds: stored, ...night, ...required, ...sms }, select: { machineAlarmNight: true, requiredNotices: true, sms: true } });
    return NextResponse.json({ email: input.email, kinds, machineAlarmNight: saved.machineAlarmNight, requiredNotices: saved.requiredNotices, sms: saved.sms });
  } catch (error) {
    return failure(error);
  }
}
