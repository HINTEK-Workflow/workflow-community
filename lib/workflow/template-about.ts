import type { TemplateSlug } from "./template-bank-list";

/**
 * What stands beside the picture of a filled-in protocol on a template's public page (2026-12-12: search words "på ett bra
 * sätt"): `title` is the page's title in the search engines, `about` says in ordinary sentences what the template is used for, in the
 * words people look for. Plain Swedish, nothing the template does not have, no names of makers or organisations, no limit values.
 * The owner may write another text for a template in the landing editor.
 */
export const TEMPLATE_ABOUT: Record<TemplateSlug, { title: string; about: string }> = {
  skyddsrond: {
    title: "Skyddsrond – mall och checklista som PDF",
    about: "En checklista för skyddsrond på verkstad, lager, kontor och byggarbetsplats. Arbetsgivaren och skyddsombudet går igenom arbetsmiljön tillsammans, skriver upp bristerna och bestämmer vem som åtgärdar vad och när. Protokollet visar sedan vad som är gjort till nästa rond.",
  },
  riskbedomning: {
    title: "Riskbedömning – mall med riskmatris som PDF",
    about: "En mall för riskbedömning inför ett arbete, till exempel service, reparation eller elarbete. Varje risk bedöms med sannolikhet och konsekvens i en riskmatris, före och efter skyddsåtgärden. Det syns direkt vilka risker som måste åtgärdas innan arbetet får börja.",
  },
  brandskydd: {
    title: "Brandskyddsrond – checklista och mall som PDF",
    about: "En checklista för egenkontroll av brandskyddet i en byggnad, som en del av det systematiska brandskyddsarbetet. Ronden går igenom utrymningsvägar, brandsläckare, branddörrar, brandlarm och brandrisker. Det som inte stämmer skrivs upp och följs upp.",
  },
  "lyft-och-fallskydd": {
    title: "Kontroll av lyftredskap och fallskydd – mall som PDF",
    about: "En mall för kontroll av fallskydd och lyftredskap: selar, linor, lyftband, rundslingor, kättingar och schacklar. Varje redskap får en egen rad med märkning, skick och datum för nästa kontroll. Det som inte håller måttet kasseras och noteras i protokollet.",
  },
  "daglig-tillsyn-truck": {
    title: "Daglig tillsyn av truck – checklista som PDF",
    about: "En checklista för daglig tillsyn av truck, som föraren gör före dagens körning. Den passar truckar med el, gasol eller diesel och går igenom gafflar, mast, bromsar, styrning, signalhorn och batteri. Sist svarar föraren på om trucken är säker att använda.",
  },
  reservkraft: {
    title: "Provkörning av reservkraft – mall och protokoll som PDF",
    about: "En mall för tillsyn och provkörning av reservkraftverk. Protokollet tar upp bränslenivå, startbatteri, larm och oljenivå, och vid prov med last även starttid, effekt, spänning och frekvens. Så finns det ett samlat underlag från varje prov.",
  },
  "tillsyn-vattenkraft": {
    title: "Tillsyn av vattenkraftstation – mall för driftrond",
    about: "En mall för driftrond och rondering i ett vattenkraftverk. Ronden går igenom vattennivåer, damm, luckor, intagsgaller, turbin och generator, och mätvärdena skrivs in på plats. Den går att använda för ett aggregat i taget eller för hela stationen.",
  },
  "tillsyn-pumpstation": {
    title: "Tillsyn av pumpstation – checklista och mall som PDF",
    about: "En checklista för tillsyn och rondering av pumpstationer för avlopp, dagvatten och dricksvatten. Den tar upp pumpar, drifttid, nivåer, larm, bräddning, ventiler och säker nedstigning. Passar kommunens driftpersonal och företag som sköter pumpstationer åt andra.",
  },
  "tillsyn-ventilation": {
    title: "Tillsyn av ventilationsaggregat – checklista som PDF",
    about: "En checklista för tillsyn och skötsel av ventilationsaggregat och fläktrum mellan OVK-besiktningarna. Filter, fläktar, remmar, värmeåtervinning och larm kontrolleras, och tryckfall och temperatur skrivs in. Anmärkningar från OVK följs upp i samma protokoll.",
  },
  "tillsyn-tryckkarl": {
    title: "Tillsyn av tryckkärl och pannor – mall som PDF",
    about: "En mall för fortlöpande tillsyn av tryckkärl, kompressorer, pannor och expansionskärl. Protokollet tar upp tryck, temperatur, säkerhetsventil, läckage och korrosion, och datum för nästa återkommande kontroll. Sist bedöms om anordningen får användas.",
  },
  "tillsyn-hiss": {
    title: "Tillsyn av hiss – checklista och journal som PDF",
    about: "En checklista för fastighetsägarens tillsyn av hissar mellan besiktningarna. Larmknapp, dörrar, belysning och att korgen stannar i rätt nivå provas, och driftstopp och tillbud skrivs upp. Protokollen blir tillsammans hissens journal.",
  },
};
