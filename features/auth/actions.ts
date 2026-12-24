"use server";

import { z } from "zod";
// Swedish zod texts (A1, review 2026-10-20), as for the API routes.
import "@/lib/validation/zod-swedish";
import type { AuthFormState } from "@/features/auth/form-state";
import { getCurrentUser } from "@/lib/auth/session";
import {
  requestPasswordReset,
  resetPasswordWithToken,
  sendVerificationEmail,
} from "@/lib/auth/service";
import { acceptInvitationWithToken } from "@/lib/auth/invitations";
import { COMMON_PASSWORD_REFUSAL, isCommonPassword } from "@/lib/auth/common-password";
import { headers } from "next/headers";
import { hitRateLimit, RATE_RULES } from "@/lib/security/rate-limit";
import { clientIp, UNKNOWN_CLIENT_IP } from "@/lib/security/client-ip";

/**
 * Mail anyone can ask for (security review 2026-10-04): at most three per address and twenty per IP address an hour.
 * Past that nothing is sent, and the answer is the same as when it is, so the limit tells nothing about the address.
 */
async function mailAllowed(email: string) {
  const ip = clientIp(await headers());
  const [perAddress, perIp] = await Promise.all([hitRateLimit(RATE_RULES.mailAccount, email), ip === UNKNOWN_CLIENT_IP ? Promise.resolve({ allowed: true }) : hitRateLimit(RATE_RULES.mailIp, ip)]);
  return perAddress.allowed && perIp.allowed;
}

const emailSchema = z.object({
  email: z.string().email("Ange en giltig e-postadress."),
});

const passwordResetSchema = z
  .object({
    token: z.string().min(1, "Återställningslänken är ofullständig."),
    password: z
      .string()
      .min(12, "Lösenordet måste vara minst 12 tecken.")
      .refine((value) => !isCommonPassword(value), COMMON_PASSWORD_REFUSAL),
    confirmPassword: z.string().min(12, "Bekräfta ditt lösenord."),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "Lösenorden matchar inte.",
    path: ["confirmPassword"],
  });

const invitationTokenSchema = z.object({ token: z.string().min(1, "Inbjudningslänken är ofullständig.") });
const invitationSchema = z
  .object({
    token: z.string().min(1, "Inbjudningslänken är ofullständig."),
    password: z.string().min(12, "Lösenordet måste vara minst 12 tecken.").refine((value) => !isCommonPassword(value), COMMON_PASSWORD_REFUSAL),
    confirmPassword: z.string().min(12, "Bekräfta ditt lösenord."),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "Lösenorden matchar inte.",
    path: ["confirmPassword"],
  });

export async function requestPasswordResetAction(
  _previousState: AuthFormState,
  formData: FormData,
) {
  const parsed = emailSchema.safeParse({
    email: formData.get("email"),
  });

  if (!parsed.success) {
    return {
      status: "error",
      message: parsed.error.issues[0]?.message ?? "Formuläret kunde inte läsas.",
    } satisfies AuthFormState;
  }

  try {
    if (await mailAllowed(parsed.data.email)) await requestPasswordReset(parsed.data.email);
  } catch {
    return {
      status: "error",
      message: "Kunde inte skicka återställningslänken just nu.",
    } satisfies AuthFormState;
  }

  return {
    status: "success",
    message:
      "Om adressen finns i systemet har en återställningslänk skickats via e-post.",
  } satisfies AuthFormState;
}

export async function resetPasswordAction(
  _previousState: AuthFormState,
  formData: FormData,
) {
  const parsed = passwordResetSchema.safeParse({
    token: formData.get("token"),
    password: formData.get("password"),
    confirmPassword: formData.get("confirmPassword"),
  });

  if (!parsed.success) {
    return {
      status: "error",
      message: parsed.error.issues[0]?.message ?? "Kunde inte uppdatera lösenordet.",
    } satisfies AuthFormState;
  }

  const result = await resetPasswordWithToken(
    parsed.data.token,
    parsed.data.password,
  );

  return {
    status: result.ok ? "success" : "error",
    message: result.message,
  } satisfies AuthFormState;
}

export async function resendVerificationAction(
  _previousState: AuthFormState,
  formData: FormData,
) {
  const user = await getCurrentUser();
  const emailField = formData.get("email");
  const emailValue = typeof emailField === "string" ? emailField : "";
  const email = (emailValue || user?.email || "").trim();

  if (!email) {
    return {
      status: "error",
      message: "Ange e-postadressen som ska verifieras.",
    } satisfies AuthFormState;
  }

  try {
    if (await mailAllowed(email)) await sendVerificationEmail(email);
  } catch {
    return {
      status: "error",
      message: "Kunde inte skicka verifieringslänken just nu.",
    } satisfies AuthFormState;
  }

  return {
    status: "success",
    message:
      "Om adressen finns och inte redan är verifierad har en ny verifieringslänk skickats.",
  } satisfies AuthFormState;
}

export async function acceptInvitationAction(
  _previousState: AuthFormState,
  formData: FormData,
) {
  // Without the password fields (an account with a confirmed address) only the link is sent; the server decides whether that is enough.
  const parsed = formData.has("password") ? invitationSchema.safeParse({
    token: formData.get("token"),
    password: formData.get("password"),
    confirmPassword: formData.get("confirmPassword"),
  }) : invitationTokenSchema.safeParse({ token: formData.get("token") });
  if (!parsed.success)
    return {
      status: "error",
      message: parsed.error.issues[0]?.message ?? "Formuläret kunde inte läsas.",
    } satisfies AuthFormState;

  const result = await acceptInvitationWithToken(
    parsed.data.token,
    "password" in parsed.data && typeof parsed.data.password === "string" ? parsed.data.password : null,
    { newsletter: formData.get("newsletter") === "on" },
  );
  return {
    status: result.ok ? "success" : "error",
    message: result.message,
  } satisfies AuthFormState;
}
