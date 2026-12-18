/**
 * Anläggningsmallar som ramverk (2026-11-27, K5.1): a starting point for a machine in Underhåll – the plant with suggested
 * machine parts under it and suggested round points in its notes. Our own plain, generic words: nothing from a standard, a manual or
 * a manufacturer, and no limit values or intervals (the company sets them in its own forms, plans and limit profile). Everything made
 * from a template is an ordinary machine afterwards: renamed, moved or removed like any other. Pure, so the page, the server and the
 * tests read the same.
 *
 * Ärende #13, Ny maskin (2026-12-03): "Maskin skall byggas på och anpassas efter de uppgifter som finns i programmet och stödja
 * de verksamheter som systemet är tänkt att användas till, risk att det blir många så gör en förbättrad urvalfunktion och sökfunktion".
 * So the catalogue covers the trades the built-in rounds and controls serve (el, ventilation och kyla, värme och tryck, vatten och
 * avlopp, reservkraft och vattenkraft, industri, truck och lyft, hiss, brandskydd, fastighet): plants with typical parts under them,
 * and single objects without parts. Each has a trade (`category`), search words (`synonyms`) and the facts worth noting when the
 * machine is made (`facts`, generic labels such as Serienummer and Tillverkningsår; the person writes the values, they land first in
 * the notes). The picker's search, chips and Senast använda are the pure functions at the end.
 */

/** The trades (verksamheter) a template belongs to, in the chip row's order. */
export const PLANT_CATEGORIES = ["el", "ventilation", "varme", "vatten", "kraft", "industri", "lyft", "brand", "fastighet"] as const;
export type PlantCategory = (typeof PLANT_CATEGORIES)[number];
export const PLANT_CATEGORY_LABELS: Record<PlantCategory, string> = {
  el: "El", ventilation: "Ventilation och kyla", varme: "Värme, VVS och tryck", vatten: "Vatten och avlopp", kraft: "Kraft och energi",
  industri: "Industri och verkstad", lyft: "Lyft och transport", brand: "Brand och säkerhet", fastighet: "Fastighet",
};

export type PlantTemplate = {
  key: string; name: string; category: PlantCategory; description: string;
  /** Other words people use for it, for the search only. */
  synonyms: readonly string[];
  /** Facts to note when the machine is made (the labels only; the person writes the values, they land in the notes). */
  facts: readonly string[];
  /** The parts made under the machine; none = a single object. */
  parts: readonly string[];
  roundPoints: readonly string[];
};

// The facts most objects share: what it is and when it was made. A unit in a label says what to write, never a value.
const IDENTITY = ["Tillverkare och modell", "Serienummer", "Tillverkningsår"] as const;

export const PLANT_TEMPLATES: readonly PlantTemplate[] = [
  // ---------- Vatten och avlopp ----------
  {
    key: "pump_station", name: "Pumpstation", category: "vatten", description: "Pumpstation för vatten eller avlopp.",
    synonyms: ["avloppspumpstation", "spillvattenpumpstation", "dagvattenpumpstation", "pumpgrop"],
    facts: ["Antal pumpar", "Pumpeffekt (kW)", "Tillverkningsår"],
    parts: ["Pump A", "Pump B", "Nivågivare", "Elskåp och styrning", "Ventiler och backventiler", "Ventilation", "Larmöverföring"],
    roundPoints: ["Pumparna går och växlar som de ska", "Inga ovanliga ljud, vibrationer eller lukter", "Nivågivaren visar ett rimligt värde", "Inga läckor vid pumpar, rör och ventiler",
      "Elskåpet är torrt och utan larm", "Larmöverföringen fungerar", "Utrymmet är rent, låst och utan skador", "Drifttimmar avlästa"],
  },
  {
    key: "treatment_plant", name: "Reningsverk", category: "vatten", description: "Reningsverk för avloppsvatten.",
    synonyms: ["avloppsreningsverk", "avloppsrening", "slam"],
    facts: ["Anslutna personekvivalenter", "Driftsatt"],
    parts: ["Inlopp och galler", "Sandfång", "Försedimentering", "Biologisk rening", "Eftersedimentering", "Slambehandling", "Kemikaliedosering", "Blåsmaskiner", "Pumpar", "Styrsystem"],
    roundPoints: ["Gallret är rensat och går fritt", "Flöden och nivåer ser normala ut", "Dosering och kemikalielager kontrollerade", "Blåsmaskiner och omrörare går utan anmärkning",
      "Slamhanteringen fungerar", "Prover tagna enligt företagets provtagningsplan", "Larmen i styrsystemet genomgångna", "Skyddsutrustning och nödduschar på plats"],
  },
  {
    key: "reservoir", name: "Reservoar", category: "vatten", description: "Reservoar eller vattentorn för dricksvatten.",
    synonyms: ["vattentorn", "högreservoar", "lågreservoar", "dricksvatten"],
    facts: ["Volym (m³)", "Driftsatt"],
    parts: ["Vattenkammare", "Inlopp och utlopp", "Nivågivare", "Ventiler", "Ventilation och luftfilter", "Luckor och lås", "Larm och övervakning"],
    roundPoints: ["Luckor och lås är hela och låsta", "Inga tecken på intrång eller skadegörelse", "Ventilationens filter är hela", "Nivån följer det vanliga mönstret",
      "Inga läckor vid ventiler och rör", "Larm och övervakning fungerar"],
  },
  {
    key: "waterworks", name: "Vattenverk", category: "vatten", description: "Vattenverk som gör dricksvatten.",
    synonyms: ["dricksvattenverk", "vattenberedning", "råvatten", "dricksvatten"],
    facts: ["Kapacitet", "Driftsatt"],
    parts: ["Råvattenintag", "Filter", "Desinfektion", "Kemikaliedosering", "Rentvattenpumpar", "Styrsystem", "Reservkraft"],
    roundPoints: ["Flöden och nivåer ser normala ut", "Filtren arbetar utan larm", "Desinfektionen fungerar och kemikalielagret räcker", "Prover tagna enligt företagets provtagningsplan",
      "Inga läckor vid pumpar och rör", "Byggnaden är låst och utan tecken på intrång", "Larmen i styrsystemet genomgångna"],
  },
  {
    key: "booster_station", name: "Tryckstegringsstation", category: "vatten", description: "Station som höjer trycket i vattenledningen.",
    synonyms: ["tryckstegring", "tryckstegringspump", "boosterstation", "booster"],
    facts: ["Antal pumpar", "Tillverkningsår"],
    parts: ["Pump A", "Pump B", "Tryckgivare", "Tryckkärl", "Backventiler", "Styrning"],
    roundPoints: ["Pumparna går och växlar som de ska", "Trycket ser normalt ut", "Inga läckor vid pumpar och ventiler", "Inga larm i styrningen", "Utrymmet är rent, torrt och låst"],
  },
  {
    key: "pump", name: "Pump", category: "vatten", description: "En pump som står för sig själv.",
    synonyms: ["cirkulationspump", "dränkbar pump", "dränpump", "länspump", "doseringspump", "centrifugalpump", "vvs"],
    facts: [...IDENTITY, "Effekt (kW)", "Används till"],
    parts: [],
    roundPoints: ["Pumpen går utan ovanliga ljud, vibrationer eller värme", "Inga läckor vid tätningar och kopplingar", "Ventiler och backventil fungerar", "Drifttimmar avlästa"],
  },
  {
    key: "grease_separator", name: "Fettavskiljare", category: "vatten", description: "Fettavskiljare för avlopp från kök.",
    synonyms: ["avskiljare", "restaurang", "storkök"],
    facts: ["Volym (liter)", "Töms av"],
    parts: [],
    roundPoints: ["Tömd enligt företagets plan", "Locket är helt och sluter tätt", "Nivålarmet fungerar", "Inget fett och ingen lukt runt avskiljaren"],
  },
  {
    key: "oil_separator", name: "Oljeavskiljare", category: "vatten", description: "Olje- eller slamavskiljare för dagvatten och tvätthallar.",
    synonyms: ["bensinavskiljare", "slamavskiljare", "avskiljare", "tvätthall"],
    facts: ["Volym (liter)", "Töms av"],
    parts: [],
    roundPoints: ["Tömd enligt företagets plan", "Larmet för olja och slam fungerar", "Locket är helt och sluter tätt", "Provtagningsbrunnen går att nå"],
  },

  // ---------- El ----------
  {
    key: "grid_station", name: "Nätstation", category: "el", description: "Nätstation i elnätet.",
    synonyms: ["transformatorstation", "kiosk", "elnät"],
    facts: ["Märkeffekt (kVA)", "Spänning (kV)", "Tillverkningsår"],
    parts: ["Transformator", "Ställverk", "Lågspänningsfördelning", "Skyddsutrustning", "Stationsbyggnad", "Jordning"],
    roundPoints: ["Dörrar och lås är hela och skyltningen på plats", "Inga ovanliga ljud, lukter eller värme", "Transformatorn är utan läckage", "Inga larm eller utlösta skydd",
      "Ventilationen är fri", "Inget vatten och inga djur i stationen"],
  },
  {
    key: "switching_station", name: "Kopplingsstation", category: "el", description: "Kopplings- eller fördelningsstation i elnätet.",
    synonyms: ["fördelningsstation", "mottagningsstation", "elnät"],
    facts: ["Spänning (kV)", "Tillverkningsår"],
    parts: ["Ställverk", "Brytare", "Frånskiljare", "Kontrollutrustning", "Batteri och likström", "Stationsbyggnad"],
    roundPoints: ["Brytarlägena stämmer med driftläget", "Inga larm i kontrollutrustningen", "Batteriet är utan anmärkning", "Byggnad, dörrar och lås är hela", "Rent och torrt i stationen"],
  },
  {
    key: "switchboard", name: "Elcentral", category: "el", description: "Elcentral eller fördelningscentral i en byggnad.",
    synonyms: ["gruppcentral", "fördelningscentral", "elskåp", "huvudcentral", "mätarskåp"],
    facts: ["Märkström (A)", "Matas från", "Tillverkningsår"],
    parts: ["Huvudbrytare", "Säkringar och dvärgbrytare", "Jordfelsbrytare", "Överspänningsskydd", "Energimätare", "Kapsling och dörr"],
    roundPoints: ["Dörr och lås är hela och centralen är märkt", "Gruppförteckningen finns och stämmer", "Inga tecken på värme, lukt eller missfärgning", "Jordfelsbrytarna provade med sin testknapp",
      "Inga utlösta skydd utan känd orsak", "Fritt framför centralen, rent och torrt"],
  },
  {
    key: "switchgear", name: "Ställverk", category: "el", description: "Ställverk för hög- eller mellanspänning.",
    synonyms: ["högspänning", "mellanspänning", "kopplingsutrustning", "fördelningsanläggning"],
    facts: ["Spänning (kV)", "Märkström (A)", "Tillverkningsår"],
    parts: ["Inkommande fack", "Utgående fack", "Brytare", "Frånskiljare och jordningskopplare", "Reläskydd", "Mättransformatorer", "Hjälpkraft och batteri"],
    roundPoints: ["Brytarlägena stämmer med driftläget", "Inga larm eller utlösta reläskydd", "Inga ovanliga ljud, lukter eller värme", "Batteri och laddare är utan anmärkning",
      "Låst, rent och torrt i utrymmet", "Skyddsutrustning och skyltning på plats"],
  },
  {
    key: "transformer", name: "Transformator", category: "el", description: "En transformator som står för sig själv.",
    synonyms: ["krafttransformator", "distributionstransformator", "trafo"],
    facts: [...IDENTITY, "Märkeffekt (kVA)", "Spänning (kV)", "Kylning"],
    parts: [],
    roundPoints: ["Inga läckage och oljenivån ser normal ut", "Inga ovanliga ljud eller värme", "Genomföringar och anslutningar är utan anmärkning", "Fritt och rent runt transformatorn"],
  },
  {
    key: "ups", name: "UPS-anläggning", category: "el", description: "Avbrottsfri kraft med batterier.",
    synonyms: ["ups", "avbrottsfri kraft", "batteribackup", "reservström"],
    facts: [...IDENTITY, "Effekt (kVA)", "Batterierna installerade"],
    parts: ["UPS-enhet", "Batterier", "Förbikoppling", "Fördelning"],
    roundPoints: ["Inga larm på UPS-enheten", "UPS-enheten går i normal drift, inte förbikopplad", "Batterierna är utan svullnad, läckage eller värme", "Ventilation och temperatur i rummet är utan anmärkning"],
  },
  {
    key: "solar_plant", name: "Solcellsanläggning", category: "el", description: "Solceller med växelriktare på tak eller mark.",
    synonyms: ["solceller", "solpaneler", "solkraft", "växelriktare"],
    facts: ["Toppeffekt (kWp)", "Antal moduler", "Driftsatt"],
    parts: ["Solcellsmoduler", "Växelriktare", "Strängar och kopplingslådor", "Brytare och skydd", "Produktionsmätare"],
    roundPoints: ["Växelriktarna är utan larm", "Produktionen ser rimlig ut för vädret", "Moduler och fästen är utan synliga skador", "Kablar och kopplingslådor är hela", "Brytarna går att nå och är märkta"],
  },
  {
    key: "charging_site", name: "Laddplats", category: "el", description: "Flera laddpunkter för elfordon med gemensam matning.",
    synonyms: ["laddgata", "laddstation", "laddinfrastruktur", "elbil"],
    facts: ["Antal laddpunkter", "Matande säkring (A)", "Driftsatt"],
    parts: ["Laddpunkter", "Elcentral", "Lastbalansering", "Kommunikation och betalning", "Markering och påkörningsskydd"],
    roundPoints: ["Alla laddpunkter går att starta", "Inga larm i lastbalanseringen", "Kablar och kontakter är utan skador", "Påkörningsskydd och markering är hela", "Kommunikationen fungerar"],
  },
  {
    key: "charger", name: "Laddbox", category: "el", description: "Laddbox eller laddstolpe för elfordon.",
    synonyms: ["laddstolpe", "laddare", "elbilsladdare", "laddpunkt", "elbil"],
    facts: [...IDENTITY, "Effekt (kW)"],
    parts: [],
    roundPoints: ["Kabel och kontakt är utan skador", "Laddboxen startar en laddning", "Inga larm eller felkoder", "Skyltning och markering på plats"],
  },
  {
    key: "lighting", name: "Belysningsanläggning", category: "el", description: "Utomhus- eller områdesbelysning med egen styrning.",
    synonyms: ["utomhusbelysning", "gatubelysning", "områdesbelysning", "armaturer", "belysning"],
    facts: ["Antal armaturer", "Tänds av"],
    parts: ["Armaturer", "Stolpar och fästen", "Styrning och skymningsrelä", "Elcentral"],
    roundPoints: ["Alla armaturer lyser", "Stolpar och fästen sitter fast och är hela", "Tändtiderna stämmer", "Luckor och kopplingar är stängda"],
  },
  {
    key: "drive", name: "Frekvensomriktare", category: "el", description: "Omriktare som styr en motors varvtal.",
    synonyms: ["omriktare", "varvtalsreglering", "mjukstartare"],
    facts: [...IDENTITY, "Effekt (kW)", "Driver"],
    parts: [],
    roundPoints: ["Inga larm eller felkoder", "Kylfläkt och filter är rena", "Inga tecken på värme eller fukt i skåpet"],
  },

  // ---------- Ventilation och kyla ----------
  {
    key: "ventilation_unit", name: "Ventilationsaggregat", category: "ventilation", description: "Aggregat för till- och frånluft.",
    synonyms: ["luftbehandlingsaggregat", "ftx", "aggregat", "fläktrum", "ventilation", "luftbehandling"],
    facts: [...IDENTITY, "Betjänar", "Filterstorlek"],
    parts: ["Tilluftsfläkt", "Frånluftsfläkt", "Tilluftsfilter", "Frånluftsfilter", "Värmeväxlare", "Värmebatteri", "Kylbatteri", "Spjäll", "Styr och regler"],
    roundPoints: ["Aggregatet går utan ovanliga ljud eller vibrationer", "Filtren är hela och bytta vid behov", "Remmar, lager och fästen kontrollerade", "Värmeväxlaren är ren och fungerar",
      "Inga larm i styrningen", "Kondensavloppet är fritt", "Fläktrummet är rent och används inte som förråd"],
  },
  {
    key: "fan", name: "Fläkt", category: "ventilation", description: "En fläkt som står för sig själv.",
    synonyms: ["frånluftsfläkt", "takfläkt", "kanalfläkt", "köksfläkt", "imkanal"],
    facts: [...IDENTITY, "Effekt (kW)", "Betjänar"],
    parts: [],
    roundPoints: ["Fläkten går utan ovanliga ljud eller vibrationer", "Inga larm", "Fästen, remmar och skydd är hela", "Ren och fri från smuts"],
  },
  {
    key: "chiller", name: "Kylaggregat", category: "ventilation", description: "Aggregat som gör kyla till en byggnad eller en process.",
    synonyms: ["kylmaskin", "kylanläggning", "vätskekylaggregat", "kyla", "köldmedium"],
    facts: [...IDENTITY, "Köldmedium", "Köldmediemängd (kg)", "Kyleffekt (kW)"],
    parts: ["Kompressor", "Kondensor", "Förångare", "Expansionsventil", "Pumpar", "Styrning"],
    roundPoints: ["Inga larm i styrningen", "Inga oljefläckar eller andra tecken på läckage", "Kondensorn är ren och fri runt om", "Inga ovanliga ljud eller vibrationer",
      "Temperaturerna i styrningen ser normala ut", "Läckagekontrollen är gjord enligt företagets plan"],
  },
  {
    key: "cold_room", name: "Kyl- och frysrum", category: "ventilation", description: "Kylrum eller frysrum med eget aggregat.",
    synonyms: ["kylrum", "frysrum", "kylcell", "frys", "storkök", "köldmedium"],
    facts: ["Köldmedium", "Köldmediemängd (kg)", "Tillverkningsår"],
    parts: ["Kylaggregat", "Förångare", "Dörr och tätningslist", "Larm", "Temperaturgivare"],
    roundPoints: ["Temperaturen avläst och normal för rummet", "Dörren stänger och tätningslisten är hel", "Ingen ispåbyggnad på förångaren", "Larmet fungerar", "Golv och hyllor är rena"],
  },

  // ---------- Värme, VVS och tryck ----------
  {
    key: "heating_substation", name: "Undercentral", category: "varme", description: "Undercentral för fjärrvärme i en byggnad.",
    synonyms: ["värmeundercentral", "fjärrvärme", "vvs"],
    facts: ["Effekt (kW)", "Tillverkningsår"],
    parts: ["Värmeväxlare för värme", "Värmeväxlare för tappvarmvatten", "Styrventiler", "Cirkulationspumpar", "Reglerutrustning", "Energimätare", "Expansionskärl", "Filter och smutsfångare"],
    roundPoints: ["Inga läckor vid värmeväxlare och kopplingar", "Pumparna går utan ovanliga ljud", "Reglerutrustningen är utan larm", "Energimätaren avläst",
      "Filter och smutsfångare rensade vid behov", "Rummet är torrt och utan skador"],
  },
  {
    key: "boiler_room", name: "Värmecentral", category: "varme", description: "Värmecentral med egen panna i en byggnad.",
    synonyms: ["panncentral", "pannrum", "värmeanläggning", "panna", "vvs"],
    facts: ["Effekt (kW)", "Bränsle", "Tillverkningsår"],
    parts: ["Panna", "Brännare", "Cirkulationspumpar", "Expansionskärl", "Säkerhetsventil", "Shuntventil", "Reglerutrustning", "Varmvattenberedare"],
    roundPoints: ["Panna och brännare är utan larm", "Tryck och temperaturer ser normala ut", "Pumparna går utan ovanliga ljud", "Inga läckor vid rör och kopplingar",
      "Säkerhetsventilen droppar inte", "Pannrummet är rent och fritt från brännbart material"],
  },
  {
    key: "heat_pump", name: "Värmepump", category: "varme", description: "Värmepump för värme och varmvatten.",
    synonyms: ["bergvärme", "luftvärmepump", "frånluftsvärmepump", "jordvärme", "köldmedium", "vvs"],
    facts: [...IDENTITY, "Effekt (kW)", "Köldmedium"],
    parts: ["Kompressor", "Förångare", "Kondensor", "Cirkulationspumpar", "Varmvattenberedare", "Kollektor eller utedel", "Styrning"],
    roundPoints: ["Inga larm i styrningen", "Inga läckor vid rör och kopplingar", "Inga ovanliga ljud", "Utedelen eller kollektorn är utan anmärkning", "Temperaturerna ser normala ut"],
  },
  {
    key: "steam_boiler", name: "Ångpanna", category: "varme", description: "Ång- eller hetvattenpanna i en process eller ett värmeverk.",
    synonyms: ["ånganläggning", "hetvattenpanna", "pannanläggning", "ånga", "panna"],
    facts: ["Tillverkningsnummer", "Tillverkningsår", "Effekt (kW)", "Högsta tillåtna tryck enligt märkskylten (bar)", "Kontrollklass"],
    parts: ["Panna", "Brännare", "Matarvattenpump", "Säkerhetsventiler", "Nivåvakter", "Vattenbehandling", "Kondensatsystem", "Styrning"],
    roundPoints: ["Inga larm i styrningen", "Vattennivån ser normal ut", "Nivåvakterna provade enligt företagets rutin", "Säkerhetsventilerna läcker inte",
      "Vattenbehandlingen kontrollerad", "Inga läckor vid rör och kopplingar", "Pannrummet är rent och fritt"],
  },
  {
    key: "pressure_vessel", name: "Tryckkärl", category: "varme", description: "Ett tryckkärl som står för sig själv.",
    synonyms: ["tryckbehållare", "tryckluftsbehållare", "luftbehållare", "ackumulator", "expansionskärl", "trycksatt anordning"],
    facts: ["Tillverkningsnummer", "Tillverkningsår", "Volym (liter)", "Högsta tillåtna tryck enligt märkskylten (bar)", "Kontrollklass"],
    parts: [],
    roundPoints: ["Märkskylten sitter kvar och går att läsa", "Inga rostangrepp, bucklor eller läckor", "Säkerhetsventil och manometer är hela", "Fästen och anslutningar är utan anmärkning"],
  },
  {
    key: "water_heater", name: "Varmvattenberedare", category: "varme", description: "Beredare eller ackumulatortank för varmvatten.",
    synonyms: ["beredare", "varmvatten", "ackumulatortank", "vvs"],
    facts: ["Tillverkare och modell", "Tillverkningsår", "Volym (liter)", "Effekt (kW)"],
    parts: [],
    roundPoints: ["Inga läckor vid beredaren och kopplingarna", "Säkerhetsventilen provad", "Varmvattnet håller den temperatur företaget har bestämt", "Isolering och mantel är hela"],
  },

  // ---------- Kraft och energi ----------
  {
    key: "reserve_power", name: "Reservkraftaggregat", category: "kraft", description: "Reservkraft med motor och generator.",
    synonyms: ["reservaggregat", "dieselaggregat", "generator", "elverk", "reservkraft", "nödström"],
    facts: [...IDENTITY, "Effekt (kVA)", "Bränsle"],
    parts: ["Motor", "Generator", "Startbatterier", "Bränslesystem", "Kylsystem", "Avgassystem", "Automatik och omkopplare", "Förvärmning"],
    roundPoints: ["Aggregatet står i automatik och utan larm", "Bränslenivån avläst", "Olja och kylvätska kontrollerade", "Startbatterierna och laddaren är utan anmärkning",
      "Förvärmningen fungerar", "Inga läckor av olja, bränsle eller kylvätska", "Provkörning gjord enligt företagets plan", "Drifttimmar avlästa"],
  },
  {
    key: "power_station", name: "Kraftstation", category: "kraft", description: "Vattenkraftstation.",
    synonyms: ["vattenkraftstation", "vattenkraft", "kraftverk", "damm", "turbin"],
    facts: ["Effekt (MW)", "Antal aggregat", "Driftsatt"],
    parts: ["Intag och grind", "Turbin", "Generator", "Transformator", "Lager och smörjning", "Hydraulsystem", "Kontrollutrustning", "Dammluckor"],
    roundPoints: ["Intagsgrinden är rensad", "Turbin och generator går utan ovanliga ljud eller vibrationer", "Lager och smörjning kontrollerade", "Inga oljeläckage",
      "Inga larm i kontrollutrustningen", "Dammluckor och vattennivå kontrollerade", "Driftdata avlästa"],
  },
  {
    key: "heating_plant", name: "Fjärrvärmecentral", category: "kraft", description: "Anläggning som producerar fjärrvärme.",
    synonyms: ["fjärrvärmeverk", "värmeverk", "kraftvärmeverk", "hetvattencentral", "fjärrvärme"],
    facts: ["Effekt (MW)", "Bränsle", "Driftsatt"],
    parts: ["Panna", "Brännare", "Cirkulationspumpar", "Expansionssystem", "Vattenbehandling", "Rökgasrening", "Styr- och övervakningssystem", "Bränslehantering"],
    roundPoints: ["Panna och brännare är utan larm", "Tryck och temperaturer ser normala ut i styrsystemet", "Pumparna går utan ovanliga ljud", "Inga läckor vid rör och kopplingar",
      "Vattenbehandlingen kontrollerad", "Bränslelagret kontrollerat", "Rökgasreningen är utan anmärkning"],
  },
  {
    key: "battery_storage", name: "Batterilager", category: "kraft", description: "Energilager med batterier och växelriktare.",
    synonyms: ["energilager", "batterisystem", "batterier"],
    facts: ["Kapacitet (kWh)", "Effekt (kW)", "Driftsatt"],
    parts: ["Batterimoduler", "Växelriktare", "Kylning", "Brandskydd", "Styrning"],
    roundPoints: ["Inga larm i styrningen", "Temperaturen i utrymmet ser normal ut", "Kylningen fungerar", "Inga tecken på svullnad, läckage eller värme", "Utrymmet är låst och skyltat"],
  },

  // ---------- Industri och verkstad ----------
  {
    key: "compressed_air", name: "Tryckluftsanläggning", category: "industri", description: "Kompressorer, tork och rörnät för tryckluft.",
    synonyms: ["tryckluft", "kompressorrum", "kompressorcentral"],
    facts: ["Effekt (kW)", "Tillverkningsår"],
    parts: ["Kompressor", "Lufttork", "Tryckluftsbehållare", "Filter", "Kondensatavledare", "Rörnät och uttag", "Styrning"],
    roundPoints: ["Kompressorn går utan larm eller ovanliga ljud", "Inga hörbara läckor i rörnätet", "Kondensatavledarna fungerar", "Torken arbetar utan larm",
      "Filtren bytta vid behov", "Drifttimmar avlästa"],
  },
  {
    key: "compressor", name: "Kompressor", category: "industri", description: "En kompressor som står för sig själv.",
    synonyms: ["luftkompressor", "skruvkompressor", "kolvkompressor", "tryckluft"],
    facts: [...IDENTITY, "Effekt (kW)"],
    parts: [],
    roundPoints: ["Går utan larm eller ovanliga ljud", "Oljenivån kontrollerad", "Luftintag och filter är rena", "Drifttimmar avlästa"],
  },
  {
    key: "production_line", name: "Produktionslinje", category: "industri", description: "En linje med flera maskiner efter varandra.",
    synonyms: ["linje", "tillverkningslina", "produktionslina", "tillverkning"],
    facts: ["Tillverkar", "Driftsatt"],
    parts: ["Inmatning", "Transportband", "Bearbetning", "Kontroll och mätning", "Utmatning", "Skydd och nödstopp", "Styrsystem"],
    roundPoints: ["Nödstoppen provade", "Skydd och förreglingar på plats och hela", "Inga ovanliga ljud eller vibrationer", "Inga läckor av olja eller luft",
      "Rent runt linjen och fria gångvägar", "Larmen i styrsystemet genomgångna"],
  },
  {
    key: "hydraulic_unit", name: "Hydraulaggregat", category: "industri", description: "Hydraulaggregat med pump, tank och ventiler.",
    synonyms: ["hydraulik", "hydraulsystem", "hydraulpump"],
    facts: [...IDENTITY, "Effekt (kW)", "Oljevolym (liter)", "Oljesort"],
    parts: ["Hydraulpump", "Motor", "Tank", "Filter", "Ventiler", "Slangar och rör", "Oljekylare"],
    roundPoints: ["Oljenivån kontrollerad", "Inga läckor vid slangar, rör och kopplingar", "Slangarna är utan skador och nötning", "Filterindikatorn visar inget byte", "Inga ovanliga ljud eller värme"],
  },
  {
    key: "press", name: "Press", category: "industri", description: "Press för formning eller stansning.",
    synonyms: ["hydraulpress", "excenterpress", "kantpress", "stans"],
    facts: [...IDENTITY, "Presskraft (ton)"],
    parts: ["Stativ", "Verktyg", "Hydraulik", "Skydd och ljusridå", "Nödstopp", "Styrning"],
    roundPoints: ["Nödstopp och ljusridå provade", "Skydd och förreglingar är hela", "Verktyget sitter fast och är helt", "Inga läckor i hydrauliken", "Inga ovanliga ljud"],
  },
  {
    key: "machine_tool", name: "Verktygsmaskin", category: "industri", description: "Svarv, fräs eller annan bearbetande maskin.",
    synonyms: ["svarv", "fräs", "cnc", "bearbetningscenter", "borrmaskin", "slipmaskin", "verkstad"],
    facts: [...IDENTITY],
    parts: ["Spindel", "Axlar och styrningar", "Kylvätska och smörjning", "Spånhantering", "Skydd och nödstopp", "Styrsystem"],
    roundPoints: ["Nödstoppet provat", "Skydd och luckor är hela och förreglade", "Kylvätskan har rätt nivå och ser ren ut", "Centralsmörjningen fungerar", "Spånorna bortforslade", "Inga ovanliga ljud"],
  },
  {
    key: "robot_cell", name: "Robotcell", category: "industri", description: "Robot med skydd och styrning.",
    synonyms: ["robot", "industrirobot", "automation"],
    facts: [...IDENTITY],
    parts: ["Robot", "Gripdon", "Skyddsstängsel och grindar", "Ljusridå", "Nödstopp", "Styrsystem"],
    roundPoints: ["Nödstopp och grindbrytare provade", "Stängsel och grindar är hela", "Gripdonet är utan skador", "Kablar och slangar är utan nötning", "Inga larm i styrsystemet"],
  },
  {
    key: "dust_extraction", name: "Utsug och spånsug", category: "industri", description: "Utsug som tar hand om damm, rök eller spån från maskiner.",
    synonyms: ["spånsug", "punktutsug", "processventilation", "filteraggregat", "svetsrök"],
    facts: ["Effekt (kW)", "Betjänar"],
    parts: ["Fläkt", "Filter", "Spånbehållare", "Rörsystem", "Spjäll", "Styrning"],
    roundPoints: ["Suget fungerar vid alla anslutna maskiner", "Filtret är helt och rensat", "Spånbehållaren tömd", "Inga läckor i rörsystemet", "Inga ovanliga ljud"],
  },
  {
    key: "conveyor", name: "Transportband", category: "industri", description: "Ett transportband som står för sig själv.",
    synonyms: ["bandtransportör", "rullbana", "transportör", "skruvtransportör"],
    facts: ["Längd (m)", "Motoreffekt (kW)", "Tillverkningsår"],
    parts: [],
    roundPoints: ["Bandet går rakt och är utan skador", "Nödstopp och linbrytare provade", "Rullar och lager är utan ovanliga ljud", "Skydden på plats"],
  },
  {
    key: "motor", name: "Elmotor", category: "industri", description: "En motor som står för sig själv.",
    synonyms: ["motor", "drivmotor", "asynkronmotor"],
    facts: [...IDENTITY, "Effekt (kW)", "Varvtal (r/min)", "Spänning (V)"],
    parts: [],
    roundPoints: ["Inga ovanliga ljud, vibrationer eller värme", "Lager och smörjning kontrollerade", "Fläkt och kylflänsar är rena", "Anslutningar och skydd är hela"],
  },
  {
    key: "gearbox", name: "Växellåda", category: "industri", description: "En växel som står för sig själv.",
    synonyms: ["växel", "reduktionsväxel", "kuggväxel"],
    facts: [...IDENTITY, "Utväxling", "Oljesort"],
    parts: [],
    roundPoints: ["Oljenivån kontrollerad", "Inga läckor", "Inga ovanliga ljud eller värme"],
  },

  // ---------- Lyft och transport ----------
  {
    key: "forklift", name: "Truck", category: "lyft", description: "Truck för lyft och transport av gods.",
    synonyms: ["gaffeltruck", "motviktstruck", "skjutstativtruck", "ledstaplare", "staplare", "plocktruck", "palldragare"],
    facts: [...IDENTITY, "Drivning", "Lyftkapacitet (kg)"],
    parts: [],
    roundPoints: ["Gafflar, kedjor och mast är utan skador", "Hjul och däck är hela", "Bromsar, styrning och signalhorn fungerar", "Inga läckor av olja eller batterivätska",
      "Batteri eller bränsle kontrollerat", "Skyltning och lastdiagram på plats"],
  },
  {
    key: "elevator", name: "Hiss", category: "lyft", description: "Person- eller varuhiss i en byggnad.",
    synonyms: ["personhiss", "varuhiss", "plattformshiss", "trapphiss", "fastighet"],
    facts: [...IDENTITY, "Märklast (kg)", "Antal plan"],
    parts: ["Maskineri", "Korg", "Dörrar", "Styrsystem", "Larm och kommunikation", "Schakt"],
    roundPoints: ["Hissen stannar jämnt i alla plan", "Dörrarna öppnar och stänger utan att hugga", "Larmknappen kopplar fram till larmmottagaren", "Belysningen i korgen fungerar",
      "Inga ovanliga ljud", "Maskinrummet är låst och rent"],
  },
  {
    key: "overhead_crane", name: "Traverskran", category: "lyft", description: "Travers eller annan kran med lyftblock.",
    synonyms: ["travers", "kran", "lyftblock", "telfer", "portalkran", "svängkran"],
    facts: [...IDENTITY, "Lyftkapacitet (kg)"],
    parts: ["Lyftblock", "Lina eller kätting", "Krok med säkring", "Löpkatt", "Kranbana", "Manöverdon", "Gränslägesbrytare"],
    roundPoints: ["Kroken och säkringsspärren är hela", "Lina eller kätting är utan skador", "Gränslägesbrytarna fungerar", "Manöverdonet och nödstoppet fungerar",
      "Inga ovanliga ljud i block och löpkatt", "Märkningen med lyftkapacitet sitter kvar"],
  },
  {
    key: "lift_table", name: "Lyftbord", category: "lyft", description: "Lyftbord, billyft eller annan lyftplattform.",
    synonyms: ["lyftplattform", "billyft", "pelarlyft", "saxlyft"],
    facts: [...IDENTITY, "Lyftkapacitet (kg)"],
    parts: [],
    roundPoints: ["Rör sig jämnt upp och ned", "Inga läckor i hydrauliken", "Skydd och klämskydd på plats", "Nödstoppet fungerar"],
  },
  {
    key: "aerial_platform", name: "Skylift", category: "lyft", description: "Mobil arbetsplattform.",
    synonyms: ["arbetsplattform", "bomlift", "saxlift", "personlyft"],
    facts: [...IDENTITY, "Arbetshöjd (m)"],
    parts: [],
    roundPoints: ["Korgen och räckena är hela", "Nödsänkningen fungerar", "Inga läckor i hydrauliken", "Däck och stödben är utan skador"],
  },
  {
    key: "pallet_rack", name: "Pallställ", category: "lyft", description: "Pallställ eller grenställ i ett lager.",
    synonyms: ["lagerställ", "hyllställ", "grenställ", "lager"],
    facts: ["Tillverkare och modell", "Antal sektioner", "Bärförmåga per fack enligt skylten (kg)"],
    parts: [],
    roundPoints: ["Stolpar och balkar är utan påkörningsskador", "Balksäkringarna sitter på plats", "Lastskyltarna sitter uppe", "Påkörningsskydden är hela"],
  },

  // ---------- Brand och säkerhet ----------
  {
    key: "fire_alarm", name: "Brandlarmscentral", category: "brand", description: "Centralen för ett brandlarm.",
    synonyms: ["brandlarm", "larmcentral", "rökdetektorer", "detektorer", "brandskydd"],
    facts: ["Tillverkare och modell", "Antal sektioner", "Larmet går till", "Driftsatt"],
    parts: [],
    roundPoints: ["Centralen visar normal drift utan fel eller frånkopplingar", "Larmöverföringen fungerar", "Reservbatterierna är utan anmärkning", "Tablå och nycklar för räddningstjänsten på plats",
      "Detektorerna är inte övertäckta eller skadade"],
  },
  {
    key: "sprinkler", name: "Sprinkleranläggning", category: "brand", description: "Sprinkler med central, ventiler och vattenkälla.",
    synonyms: ["sprinkler", "sprinklercentral", "vattensprinkler", "brandskydd"],
    facts: ["Antal sektioner", "Driftsatt"],
    parts: ["Larmventil", "Sprinklerpump", "Vattenkälla", "Flödesvakter", "Sprinklerhuvuden", "Larm och övervakning"],
    roundPoints: ["Ventilerna står i rätt läge och är låsta", "Trycket ser normalt ut på manometrarna", "Inga larm i övervakningen", "Sprinklerhuvudena är fria och inte övermålade",
      "Pumpen provkörd enligt företagets plan"],
  },
  {
    key: "smoke_ventilation", name: "Brandgasventilation", category: "brand", description: "Fläktar och luckor som för ut brandgaser.",
    synonyms: ["brandgasfläkt", "brandgaslucka", "rökevakuering", "rökluckor", "brandskydd"],
    facts: ["Driftsatt"],
    parts: ["Brandgasfläktar", "Brandgasluckor", "Manöverpanel", "Batterier", "Tilluftsöppningar"],
    roundPoints: ["Manöverpanelen är utan fel", "Luckor och fläktar provade enligt företagets plan", "Batterierna är utan anmärkning", "Tilluftsöppningarna är fria"],
  },
  {
    key: "emergency_lighting", name: "Nödbelysning", category: "brand", description: "Nödbelysning och vägledande skyltar.",
    synonyms: ["nödljus", "vägledande markering", "utrymningsskyltar", "utrymning", "brandskydd"],
    facts: ["Antal armaturer", "Driftsatt"],
    parts: ["Armaturer", "Vägledande skyltar", "Centralbatteri", "Övervakning"],
    roundPoints: ["Alla skyltar och armaturer lyser", "Provningen gjord enligt företagets plan", "Inga felindikeringar", "Skyltarna syns och är inte övertäckta"],
  },
  {
    key: "fire_extinguisher", name: "Brandsläckare", category: "brand", description: "Handbrandsläckare eller inomhusbrandpost.",
    synonyms: ["handbrandsläckare", "pulversläckare", "kolsyresläckare", "skumsläckare", "brandpost", "brandskydd"],
    facts: ["Typ", "Tillverkningsår", "Senaste service"],
    parts: [],
    roundPoints: ["Sitter på sin plats och syns", "Plomb och säkring är hela", "Manometern visar laddad", "Inga skador på slang eller behållare"],
  },
  {
    key: "fire_door", name: "Branddörr", category: "brand", description: "Dörr i en brandcellsgräns.",
    synonyms: ["dörrstängare", "brandcellsgräns", "magnethållare", "brandskydd"],
    facts: ["Klass enligt märkningen"],
    parts: [],
    roundPoints: ["Dörren stänger och går i lås av sig själv", "Inget håller upp dörren", "Tätningslisterna är hela", "Magnethållaren släpper vid larm"],
  },

  // ---------- Fastighet ----------
  {
    key: "door", name: "Port", category: "fastighet", description: "Garageport, industriport eller grind med motor.",
    synonyms: ["garageport", "industriport", "rullport", "vikport", "skjutport", "grind", "portautomatik"],
    facts: [...IDENTITY, "Drivning"],
    parts: [],
    roundPoints: ["Porten går jämnt och stannar i ändlägena", "Klämskydd och fotocell fungerar", "Fjädrar, linor och gångjärn är hela", "Nödöppningen fungerar"],
  },
  {
    key: "automatic_door", name: "Dörrautomatik", category: "fastighet", description: "Automatisk dörr i en entré.",
    synonyms: ["automatdörr", "skjutdörr", "karuselldörr", "dörröppnare", "entrédörr"],
    facts: [...IDENTITY],
    parts: [],
    roundPoints: ["Dörren öppnar och stänger jämnt", "Givare och klämskydd fungerar", "Nödöppningen fungerar", "Inget skräp i spåren"],
  },
  {
    key: "laundry", name: "Tvättstuga", category: "fastighet", description: "Gemensam tvättstuga i en fastighet.",
    synonyms: ["tvättmaskin", "torktumlare", "torkskåp", "grovtvätt"],
    facts: ["Antal maskiner"],
    parts: ["Tvättmaskiner", "Torktumlare", "Torkskåp", "Mangel", "Bokningssystem", "Golvbrunn"],
    roundPoints: ["Alla maskiner startar och går klart", "Luddfiltren rensade", "Golvbrunnen är fri", "Bokningssystemet fungerar", "Rent och utan läckor"],
  },
  {
    key: "roof_safety", name: "Taksäkerhet", category: "fastighet", description: "Takstegar, glidskydd och förankringar på ett tak.",
    synonyms: ["takstege", "glidskydd", "snörasskydd", "förankringspunkt", "gångbrygga", "tak"],
    facts: ["Taktyp"],
    parts: ["Takstegar", "Glidskydd", "Snörasskydd", "Förankringspunkter", "Gångbryggor"],
    roundPoints: ["Allt sitter fast och är helt", "Förankringspunkterna är utan skador", "Inga lösa delar efter storm eller snö", "Vägen upp till taket är fri"],
  },
];

export const PLANT_TEMPLATE_KEYS = PLANT_TEMPLATES.map((template) => template.key);
export const plantTemplate = (key: string | null | undefined): PlantTemplate | null => PLANT_TEMPLATES.find((template) => template.key === key) ?? null;
/** A single object: no parts under it. */
export const isSingleTemplate = (template: PlantTemplate) => template.parts.length === 0;

/** The line under the round points: the company decides limits and intervals itself. */
export const PLANT_TEMPLATE_NOTE = "Gränsvärden och intervall anger företaget i sina egna formulär och planer.";

/** The machine's notes from a template: the suggested round points, to build the company's own round from. */
export function plantTemplateNotes(template: PlantTemplate): string {
  return ["Förslag på rondpunkter:", ...template.roundPoints.map((point) => `- ${point}`), "", PLANT_TEMPLATE_NOTE].join("\n");
}

/** The longest value one fact keeps in the notes. */
export const PLANT_FACT_MAX = 120;
/**
 * The facts the person wrote (Uppgifter) first in the notes: "Uppgifter:" and one line per fact with a value, in the template's order;
 * an empty fact is left out. Nothing written gives the notes as they are.
 */
export function notesWithFacts(template: PlantTemplate | null, values: Readonly<Record<string, string>>, notes: string): string {
  const lines = (template?.facts ?? [])
    .map((fact) => [fact, (values[fact] ?? "").replace(/\s+/g, " ").trim().slice(0, PLANT_FACT_MAX)] as const)
    .filter(([, value]) => value).map(([fact, value]) => `${fact}: ${value}`);
  if (!lines.length) return notes;
  return [["Uppgifter:", ...lines].join("\n"), notes.trim()].filter(Boolean).join("\n\n");
}

// ---------- the picker: search, trade chips and Senast använda ----------

/** Case and accents ignored, so "varme" finds Värmecentral and "ANG" finds Ångpanna. */
const fold = (text: string) => text.toLocaleLowerCase("sv-SE").normalize("NFD").replace(/[̀-ͯ]/g, "");

/**
 * How well a template answers the search, lower is better; null = not at all. Every word must be found somewhere: in the name (from
 * its start best), the search words, the trade, and last the description, the parts and the facts.
 */
export function plantTemplateRank(template: PlantTemplate, query: string): number | null {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return 0;
  const name = fold(template.name);
  const synonyms = template.synonyms.map(fold);
  const category = fold(PLANT_CATEGORY_LABELS[template.category]);
  const rest = [template.description, ...template.parts, ...template.facts].map(fold);
  let worst = 0;
  for (const word of words) {
    const rank = name.startsWith(word) ? 0 : name.includes(word) ? 1 : synonyms.some((text) => text.includes(word)) ? 2 : category.includes(word) ? 3 : rest.some((text) => text.includes(word)) ? 4 : null;
    if (rank === null) return null;
    worst = Math.max(worst, rank);
  }
  return worst;
}

export type PlantTemplatePick = {
  /** Senast använda that the search and the chip let through, most recent first. */
  recent: PlantTemplate[];
  /** The rest that matches: the best match first while searching, else in the trades' order. */
  rest: PlantTemplate[];
  /** How many match the search per trade, and in all ("all"): the chips' counts. */
  counts: Record<PlantCategory | "all", number>;
};

type Ranked = { template: PlantTemplate; index: number; rank: number };

/** The picker's list: the search over everything, the counts per trade, then the chosen trade, with Senast använda first. */
export function pickPlantTemplates(templates: readonly PlantTemplate[], options: { q: string; category: PlantCategory | "all"; recent: readonly string[] }): PlantTemplatePick {
  const ranked: Ranked[] = [];
  templates.forEach((template, index) => { const rank = plantTemplateRank(template, options.q); if (rank !== null) ranked.push({ template, index, rank }); });
  const counts = { all: ranked.length } as PlantTemplatePick["counts"];
  for (const category of PLANT_CATEGORIES) counts[category] = ranked.filter((row) => row.template.category === category).length;
  const searching = Boolean(options.q.trim());
  const order = (row: Ranked) => searching ? row.rank : PLANT_CATEGORIES.indexOf(row.template.category);
  const shown = ranked.filter((row) => options.category === "all" || row.template.category === options.category)
    .sort((a, b) => order(a) - order(b) || (searching ? a.template.name.localeCompare(b.template.name, "sv") : a.index - b.index));
  const recent = options.recent.map((key) => shown.find((row) => row.template.key === key)?.template).filter((template): template is PlantTemplate => Boolean(template));
  return { recent, rest: shown.map((row) => row.template).filter((template) => !recent.includes(template)), counts };
}

/** How many templates Senast använda shows. */
export const RECENT_TEMPLATE_LIMIT = 4;
/**
 * Senast använda: the templates this person chose last on this device (newest first), then the ones the company's machines already
 * are (a machine made from a template has its name as Typ), the most used first. Unknown keys are dropped; never more than the limit.
 */
export function recentPlantTemplateKeys(stored: unknown, machineTypes: readonly string[], limit = RECENT_TEMPLATE_LIMIT): string[] {
  const known = new Set(PLANT_TEMPLATE_KEYS);
  const mine = Array.isArray(stored) ? stored.filter((key): key is string => typeof key === "string" && known.has(key)) : [];
  const used = new Map<string, number>();
  for (const type of machineTypes) {
    const wanted = fold(type.trim());
    const template = wanted ? PLANT_TEMPLATES.find((row) => fold(row.name) === wanted) : undefined;
    if (template) used.set(template.key, (used.get(template.key) ?? 0) + 1);
  }
  const company = [...used.entries()].sort((a, b) => b[1] - a[1]).map(([key]) => key);
  return [...new Set([...mine, ...company])].slice(0, limit);
}

/** The stored list after a template was used: it first, the others after it, a few kept. */
export function rememberPlantTemplate(stored: unknown, key: string, keep = 8): string[] {
  const before = Array.isArray(stored) ? stored.filter((item): item is string => typeof item === "string" && item !== key) : [];
  return [key, ...before].slice(0, keep);
}
