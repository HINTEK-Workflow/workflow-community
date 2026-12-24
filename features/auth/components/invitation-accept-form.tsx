"use client";

import Link from "next/link";
import { useActionState } from "react";
import { CheckCircle2, KeyRound } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { CheckboxRow } from "@/components/ui/checkbox-row";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { acceptInvitationAction } from "@/features/auth/actions";
import { initialAuthFormState } from "@/features/auth/form-state";
import { SubmitButton } from "@/features/auth/components/submit-button";

/** `hasAccount`: the address already has a confirmed account, which keeps its password – then nothing is asked for here. */
export function InvitationAcceptForm({ token, hasAccount = false }: { token: string; hasAccount?: boolean }) {
  const [state, formAction] = useActionState(
    acceptInvitationAction,
    initialAuthFormState,
  );
  if (state.status === "success")
    return (
      <Alert className="border-emerald-200 bg-emerald-50/80 text-emerald-950">
        <CheckCircle2 className="size-4" />
        <AlertTitle>Inbjudan är accepterad</AlertTitle>
        <AlertDescription className="space-y-3">
          <p>{state.message}</p>
          <Link href="/login" className="font-medium underline underline-offset-4">
            Fortsätt till inloggning
          </Link>
        </AlertDescription>
      </Alert>
    );

  return (
    <form action={formAction} className="space-y-5">
      <input type="hidden" name="token" value={token} />
      {state.status === "error" && (
        <Alert variant="destructive">
          <AlertTitle>Aktiveringen misslyckades</AlertTitle>
          <AlertDescription>{state.message}</AlertDescription>
        </Alert>
      )}
      {hasAccount ? <p className="text-sm text-muted-foreground" data-testid="invite-has-account">Du har redan ett konto med den här adressen. Efteråt loggar du in som vanligt.</p> : <>
      <div className="space-y-2">
        <Label htmlFor="invite-password">Välj lösenord</Label>
        <div className="relative">
          <KeyRound className="pointer-events-none absolute left-3 top-3 size-4 text-muted-foreground" />
          <Input
            id="invite-password"
            name="password"
            type="password"
            autoComplete="new-password"
            minLength={12}
            className="pl-10"
            required
          />
        </div>
        <p className="text-xs text-muted-foreground">
          Minst 12 tecken.
        </p>
      </div>
      <div className="space-y-2">
        <Label htmlFor="invite-confirm-password">Bekräfta lösenord</Label>
        <Input
          id="invite-confirm-password"
          name="confirmPassword"
          type="password"
          autoComplete="new-password"
          minLength={12}
          required
        />
      </div>
      </>}
      <CheckboxRow variant="card" name="newsletter" labelClassName="font-medium" label="Ja, skicka nyheter om Workflow till min e-post"
            descriptionClassName="text-xs" description="Ändringar och förbättringar i appen. Du kan ändra det när som helst under Mina inställningar." />
      <SubmitButton pendingLabel="Aktiverar…">Acceptera inbjudan</SubmitButton>
    </form>
  );
}
