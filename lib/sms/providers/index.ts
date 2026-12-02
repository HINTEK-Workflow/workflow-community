import { elks46 } from "@/lib/sms/providers/elks46";
import { gatewayApi } from "@/lib/sms/providers/gatewayapi";
import { genericMobile } from "@/lib/sms/providers/generic";
import { proSms } from "@/lib/sms/providers/prosms";
import type { FetchLike, SmsCredentials, SmsProvider } from "@/lib/sms/providers/types";
import type { SmsProviderId } from "@/lib/sms/settings";

/** The adapter for a provider, on the company's key. A later Cloud service (Workflow's account) would be one more entry here. */
export function smsProvider(id: SmsProviderId, credentials: SmsCredentials, fetchImpl?: FetchLike): SmsProvider {
  switch (id) {
    case "46elks": return elks46(credentials, fetchImpl);
    case "generic": return genericMobile(credentials, fetchImpl);
    case "gatewayapi": return gatewayApi(credentials, fetchImpl);
    case "prosms": return proSms(credentials, fetchImpl);
  }
}
