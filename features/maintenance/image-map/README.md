# Bildkarta (prototyp 2026-12-04, riktig funktion 2026-12-05, planritning 2026-12-07, ritläge och fler ritfunktioner 2026-12-10)

En bild av anläggningen (planritning, foto eller skiss) och/eller en ritad planritning med väggar, dörrar och portar i mm, med
enkla byggverktyg, som en genväg in i underhållsträdet. Prototypen
blev en riktig funktion (beslut 2026-12-05): ingen dev-flagga, inget märke Förslag, kartorna sparas av servern.

## Var den syns

Fliken **Bildkarta** finns på varje nod i Underhålls träd:

- **Alla platser** = **huvudkartan** (platskortet har flikarna Översikt och Bildkarta).
- **Varje plats** (samma flikrad på platskortet).
- **Varje maskin och del** (mellan Bilder och Dokument).

Utan plats är ingen nod och har ingen karta. Varje karta är valfri.

## Regeln för vad en karta får visa (beslut 2026-12-05)

- En kartas knappar, rutor och symboler får bara peka på det som ligger **i nodens eget underträd**, på Förråd och på de
  driftronder som görs där (en rond vars arbetsorder står på en maskin eller del i underträdet).
- Målväljaren listar bara underträdet, med sökväg (`Hall 2 › Linje 1 › Press 4`), platserna först, sedan Förråd och Driftronder.
- Ett sparat mål som inte längre ligger i underträdet (efter en flytt) visas som **"Målet finns inte längre här"**. Servern låter
  det stå kvar på samma element när kartan sparas igen, men ett nytt element får aldrig peka dit.
- **Undantag: Gå till** (vägvisare och "Gå till Kontorshuset") får peka på vilken nod som helst i företagets träd, även huvudkartan.

## Titta och navigera

- Ett klick öppnar målet **på dess Bildkarta om det har en egen karta**, annars på Översikt. Förråd öppnar Förråd. En
  driftrondssymbol visar en liten ruta med rondens senaste status: Kontrollerad, Brist eller Ej kontrollerad, och dagen.
- **Hovereffekt:** ingenting flyttas eller växer; en lugn ring och en etikett om vart klicket leder ("Öppna kartan för Press 4").
- **Kartmärke** på element vars mål har en egen karta. **Brödsmulor** överst (Huvudkarta › … ), varje steg en länk uppåt.
- **Adressen:** `?part=`/`?place=` och `&flik=bildkarta`. Ett klick på kartan lägger till en post i historiken (Bakåt fungerar).
- **Nod utan egen karta:** närmaste karta ovanför som ritar noden (eller en nivå på vägen dit), med noden markerad och raden
  "Skapa en egen karta för …". Servern räknar ut den (`imageMapOf` → `mapAbove`).
- **Zooma och panorera** (`use-map-view.ts`): hjulet (när man redigerar, när kartan redan är inzoomad eller med Ctrl), två
  fingrar, knapparna −/+ och **Visa allt**; dra en tom yta (eller mellanslag + dra) för att panorera. Knappar och symboler behåller
  sin storlek på skärmen. **Skalstapeln** ("Skala 0–10 m") syns när kartan har en skala.
- **Lager:** Planlösning, Symboler och Gå till kan döljas (sparas inte), så en full ritning går att läsa.
- **Prick på symbolen:** en symbol kopplad till en maskin får en röd prick (Felanmäld, Ur drift) eller gul (Service snart), från
  trädet sidan redan har – inget extra anrop.
- Telefon och smala skärmar: titta, zooma och följa länkar; "Rita på en dator" i stället för verktygen.

## Redigera

Från 1024 px och med rätt att ändra i Underhåll (servern säger `canEdit`). **Redigera** öppnar **Ritläget**.

**Två steg (beslut 2026-12-11).** Först ritar man i sidan: redigeraren står under nodens kort (inte i det), med menyn och trädet kvar –
redigerarnas vanliga rad, ritytan som eget kort, egenskaperna som eget kort bredvid och statusraden under
(`EditorWorkspace placement="page"`, värden `data-map-editor-host` i `maintenance-page.tsx`). **Eget fönster** är steg två: ritytan
flyttar till ett eget fönster och fyller det (`placement="window"`, beskrivet nedan). I sidan dras maskiner från trädet, i fönstret från
kortet Platser och maskiner.

### Ritläget (beslut 2026-12-10; `components/editor-workspace.tsx`, motiverad variant i `docs/ui-system.md` avsnitt 13)

Önskemålet: "för mycket kort i kort – separera kort och verktygsfält" och "sidan får aldrig flytta sig när jag klickar". Förut låg
redigeringen inne på nodens kort: kortet → redigeringsradens kort → ritytans kort → bildens ram, och Redigera sköt in raden och
våningarna ovanför bilden så att allt under hoppade. Nu är redigeringen en arbetsyta över hela fönstret med fyra delar som inte
ligger i varandra:

- **Raden överst** (`EditorBar variant="workspace"`, en list och inget kort): Bildkarta · nodens namn, Ångra/Gör om, sparläget, Eget
  fönster, Stäng och Spara; under den bandet (`EditorRibbon`) och en rad med fast höjd för våningarna, Ny våning och verktygets
  hjälptext (högst två rader). Radens höjd ändras aldrig av ett klick. Byter man våning står ritläget kvar som det är (zoomen,
  Fäst/Räta vinklar/Rutnät, lagren och tangentbordets fokus); bara det som höll på att ritas släpps (`sheetKey`).
- **Ritytan** som ett eget fält, så stort som fönstret medger. Arket ligger helt inne i ytan vid Visa allt (`worldIn` i
  `use-map-view.ts`) och täcker den när man zoomar in. Hjulet zoomar ritningen, aldrig sidan.
- **Korten bredvid** (`WORKSPACE_CARD`): Inställningar för det markerade (tre femtedelar) och Platser och maskiner (två femtedelar).
  De har fasta andelar och rullar inuti sig själva, så ingenting flyttar sig när man markerar något.
- **Statusraden** nederst: pekarens plats (X, Y i mm), sträckan som ritas eller mäts (längd, vinkel, i sidled och höjdled), Fäst /
  Räta vinklar / Rutnät, lagren och zoomen. Varje del har egen bredd, så tal som ändras knuffar inget.

Sidan under ligger stilla (det gemensamma rullåset `components/scroll-lock.ts`) och behåller sin höjd medan ritläget är öppet, så
Stäng lämnar en exakt där man var. Dialoger, menyer och toasts ligger ovanför som vanligt. Under 1024 px (till exempel ett smalt eget
fönster) står korten i en rad under ritytan. Att titta på kartan sker som förut på nodens kort, utan egen ram runt bilden.

Bandet: **Rita** – Markera (V), Vägg (W), Dörr (D), Port (P), Fönster (F), Text (T), Symbol (S), Mät (M); **Lägg till** – Knapp, Ruta,
Linje, Gå till; **Ritning** – Ny ritning, Skriv ut, Sätt skala; **Ändra** – Kopiera, Klistra in, Duplicera, Rotera, Spegla, Ta bort;
**Karta** – Börja om. Ångra/Gör om (Ctrl+Z/Ctrl+Y) för varje steg; text som skrivs i inställningarna är ett steg, inte ett per bokstav.

### Ritfunktionerna (beslut 2026-12-10: "fler CAD-funktioner"; geometrin i `lib/maintenance/floor-plan.ts` och `map-selection.ts`)

| Funktion | Så gör man | Kod |
|---|---|---|
| Fäst (snäpp) med märke och ord | Hörn (ring), Mitt på vägg (triangel), På vägg (kryss), Vinkelrätt (vinkelhake), rutnät 100 mm (fyrkant). Fäst av/på i statusraden, Alt släpper tillfälligt | `snapPoint`, `SnapMark` |
| Räta vinklar | 0°/45°/90° från förra hörnet; av/på i statusraden, Skift tillfälligt. En vägg som ritas mot en annan slutar exakt på den | `snapPoint` (`ortho`, `walls`) |
| Skriv mått | Medan väggen ritas: `4500` + Enter (längd) eller `4500<30` (längd och vinkel, 0° åt höger, 90° uppåt) | `parseDrawInput`, `pointAtAngle` |
| Mät (M) | Två klick; längd, vinkel, ↔ och ↕ i statusraden och vid pekaren. Sparas inte | `angleOf` |
| Markera flera | Dra en ruta med musen: åt höger det som ligger helt i rutan, åt vänster även det rutan korsar. Skift lägger till. Ctrl+A allt | `itemsInBox` (`touch`), `allItems` |
| Flytta | Dra, pilarna (100 mm, Skift 10 mm; en knapp eller symbol som själv har fokus flyttas som förut en procent av arket) eller Flytta i menyn (klicka där det ska stå) | `moveSelection` |
| Kopiera, Klistra in, Duplicera | Ctrl+C, Ctrl+V, Ctrl+D; också mellan våningar. Väggar tar med sina dörrar | `copySelection`, `pasteClip` |
| Rotera, Spegla | R (Skift+R moturs), Spegla vågrätt/lodrätt; runt det markerades mitt, i mm | `transformSelection` |
| Dela väggen | Högerklick på väggen → Dela väggen här | `splitWall` |
| Lägg överst / underst | Högerklicksmenyn (knappar, rutor, symboler) | `orderElements` |
| Ta bort | Delete eller Backspace – fungerar utan att något har tangentbordsfokus | `removeSelection` |
| Zoom | Hjulet, +/−, Home = Visa allt, Z = Zooma till markerat (eller till ritningen) | `viewOfBox` |
| Panorera | Mittknappen eller mellanslag + dra (med finger: dra en tom yta) | `use-map-view.ts` |

Kortkommandona står i knapparnas tips och i högerklicksmenyn. Den sparade modellen är densamma som förut (ingen migrering).

### Högerklicksmenyn (beslut 2026-12-10; `EditorContextMenu` i `components/editor-workspace.tsx`, radix-ui `ContextMenu`)

Högerklick på en vägg, dörr, port, ett fönster, rumsnamn, en symbol, knapp, ruta eller linje markerar den först och ger: Redigera
(Enter), Koppla till … (K – målväljaren i Inställningar), Kopiera, Duplicera, Klistra in, Flytta, Rotera 90°, Spegla, Dela väggen här,
Lägg överst/underst och Ta bort, vart och ett med sitt kortkommando. På en tom yta: Klistra in här, Markera allt, Zooma till allt och
Zooma till markerat. Menyn öppnas också med menytangenten eller Skift+F10 och med långt tryck på pekskärm, och stängs med Esc eller
ett klick utanför. Den finns bara på ritytan; överallt annars gäller webbläsarens egen meny.

### Eget fönster (beslut 2026-12-10; `use-surface-window.ts`, `lib/maintenance/map-window.ts`)

**Eget fönster** i raden flyttar ritläget till ett eget webbläsarfönster (till exempel på en andra skärm); **Tillbaka till sidan**
där, eller **Ta tillbaka hit** på sidan, flyttar tillbaka det.

- Fönstret är samma sida i Workflow med `ritfonster=<kod>` i adressen. Ingen ny sida och inget nytt API: servern kontrollerar
  session, företag, medlemskap och roll som för sidan, och kartan läses och sparas genom samma anrop (`save_image_map` med
  optimistisk låsning och Origin-kontroll).
- De två fönstren pratar bara med varandra, över en `BroadcastChannel` med kodens namn (samma webbläsare, samma ursprung). Inget av
  det går till servern, och varje meddelande kontrolleras (`readWindowMessage`).
- En redigerar åt gången: medan fönstret är öppet visar sidan "Ritytan är öppen i ett eget fönster" med Visa fönstret och Ta
  tillbaka hit, och ritningen som den ser ut nu.
- Inget osparat tappas: fönstret skickar varje steg till sidan. Stängs fönstret fortsätter sidan med ritningen (och Ångra-stegen);
  stängs sidan fortsätter fönstret på egen hand och frågar då själv "Kasta ändringarna?". Spara i fönstret är samma Spara.
- Känd gräns: laddas fönstret om blir det en vanlig sida och ritningen går tillbaka till sidan den öppnades från.

### Planritningen (`lib/maintenance/floor-plan.ts`, `plan-layer.tsx`)

- **Ny ritning:** Rektangulär lokal (bredd × längd i m eller mm → de fyra ytterväggarna direkt, en marginal runt; 4 × 5 m och
  120 × 60 m görs likadant), Rita fritt (en tom rityta 20 × 12,5 m) eller en bild (uppladdad, delens bilder, exemplen Rumsritning och
  Objektsritning). En ritad plan ligger kvar ovanpå en ny bild.
- **Vägg:** klick för klick, hörn för hörn; levande längd och vinkel vid pekaren; skriv en längd (eller längd<vinkel) och Enter;
  fäster mot befintliga hörn (ring), mitten av en vägg, en punkt på en vägg, 45°/90° och ett 100 mm-rutnät (fyrkant) – se
  Ritfunktionerna ovan; Alt släpper; dubbelklick eller Esc avslutar, tillbaka i första hörnet sluts ringen.
- **Markera:** dra en vägg (hörnen som möts följer med), dra ett hörn, dra en dörr längs väggen, dra ett namn. Panelen: väggens längd och
  tjocklek i mm (skriv och Enter), dörrens/portens bredd och sida, rummets namn och yta.
- **Dörr/Port:** ett klick på en vägg; öppningen hålls inne i väggen. **Text:** ett rumsnamn; ringen av väggar runt det ger ytan i m².
- **Skala:** en ritad plan har sin rityta i mm (Rityta i panelen). En bild får skala med **Sätt skala**: två punkter och det verkliga
  avståndet ger bildens bredd i mm; väggarna ligger kvar på bilden och får rätt mått.

### Mer i ritningen

- **DXF-import** (`dxf-import.tsx`, `lib/maintenance/dxf.ts`): Ny ritning → Importera DXF. Filen läses i webbläsaren, inget skickas
  vidare. LINE, LWPOLYLINE, POLYLINE, ARC och CIRCLE blir väggar (bågar som korta stycken), block (INSERT) räknas men ritas inte.
  Förhandsvisning, val av lager, enhet från `$INSUNITS` (kan ändras), väggtjocklek; högst 15 MB och 2 000 väggar. DWG läses inte:
  "Spara som DXF i ert CAD-program".
- **Skriv ut** (`image-map-print.tsx`): A4 eller A3 liggande med rubrik, planen, symbolerna, skalstapeln och datum, som
  QR-etiketterna: ett ark direkt i sidan och utskriftsdialogen (som också sparar PDF), alltid i ljusa färger.
- **Markera flera** (`lib/maintenance/map-selection.ts`): Skift + klick, eller dra en ruta med musen (med finger eller penna: Skift +
  dra). Flytta (dra en av dem eller pilarna; väggar som möter de markerade följer med), ta bort, justera och fördela symbolerna. En
  ruta tar inte det som ligger på ett dolt lager.
- **Fönster (F):** en öppning i väggen som dörrar och portar, 1 200 mm.
- **Våningar** (`lib/maintenance/floors.ts`): Plan 1, Plan 2 … i flikar. Varje våning har egen ritning och egna symboler; bild, rityta
  och skala delas. Gå till kan leda till en av kartans våningar (`floor` i målet) och öppna en annan karta på en våning (`&vaning=`).
  Lagras i planen (`floorName`, `floors`) och i elementens `floor`; en karta utan våningar är Plan 1 som förut.
- **Översiktskarta:** hela ritningen litet i hörnet med en ram runt det som syns; klick eller drag flyttar vyn.

### Egna symboler

Per företag, från symbolväljaren → Egna symboler (`company-symbols-dialog.tsx`, regler och kontroller i `lib/maintenance/map-symbols.ts`):
- **Skapa med {operatör} AI:** beskriv symbolen, få två till fyra ritningar, behåll en. Ett AI-förslag av slaget `MAP_SYMBOL` genom den
  delade förslagsvägen (`lib/api-handlers/ai-proposals.ts`, `runStructuredAgent`): samma regler för AI på/av, delning, gränser, krediter
  och egen nyckel som andra förslag. Av med orsaken när företagets AI är av (`/api/ai/status` → `symbolAi`).
- **Med extern AI:** Ladda ned AI-paket (`/api/maintenance/symbol-ai-package`: instruktioner, symbolernas nycklar och namn, svarsformatet
  och ett eget exempel – inget om företaget och ingen annans ritning), klistra in eller öppna svaret, se varje ritning på brickan och välj Lägg till, Ersätt den inbyggda eller Hoppa över.
- Bara path-data tas emot (`sanitizeSymbolPath`: kommandon och tal, rätt antal, längd- och storleksgräns), i webbläsaren och igen på
  servern. Högst 60 egna symboler; en per inbyggd symbol kan ersättas. Lagras i `WorkspaceSettings.mapSymbols` (migrering
  `20261207160000_workspace_map_symbols`); en egen symbol heter `custom:<id>` på kartan.

### Lägg in platser och maskiner

I sidan dras platser och maskiner från trädet. I det egna fönstret finns inget träd, så det som kan läggas på ritningen står där i kortet **Platser och maskiner** bredvid ritytan
(`MapNodeList` i `image-map-panel.tsx`: nodens underträd med sökväg, sök när listan är lång, en bock på det som redan finns på
ritningen). Dra en rad till ritytan eller tryck + (då hamnar den mitt på arket). En maskin eller del blir en symbol som redan är
kopplad, med symbol efter maskinens typ (`symbolForType`); släppt på en symbol kopplar den symbolen ("Kopplad till …"); en plats (eller
en maskin utanför kartans underträd) blir en Gå till-knapp. Symbolen som får maskinen lyser medan man drar. Med ritytan i ett eget
fönster går det också att dra direkt från trädet på sidan till fönstret. Valrutan Mål och **Koppla till …** i högerklicksmenyn finns
för tangentbord och pekskärm.
Inget sparas förrän man trycker **Spara** (Spara-regeln). **Stäng**, flikar och länkar frågar "Kasta ändringarna?" när något är
ändrat. **Prova med exempel** lägger en exempelritning som ett utkast; den sparas först med Spara. På en maskin eller del är exemplet en
ritad lokal i verkliga mått (`samplePremises` i `lib/maintenance/floor-plan.ts`, beslut 2026-12-11: "förslagsritningen måste vara
mycket bättre"): 21 × 12 m med pumprum, elrum, kontrollrum, kontor, entré och förråd – väggar, dörrar, portar, fönster och rumsnamn
som går att välja och ändra – med rör, matning och symboler. På huvudkartan och en plats är det objektsritningen (`SampleSite`):
ett inhägnat område på 160 × 100 m med fyra byggnader, förråd, infart, körytor, parkering och träd, med skala så att Mät ger meter. **Börja om** tar bort kartan efter
en fråga.

En karta från prototypen som finns kvar i webbläsaren (localStorage) erbjuds en gång som utkast ("Öppna och spara den").

## Symbolerna

Sedan 2026-12-11 (beslut 2026-12-10: inga ikoner från Google) är symbolerna **Lucide-ikoner** (`lucide-react`, samma ikoner som i resten av
appen, ISC) och, där Lucide inte har någon bild av saken, **egna ritningar** i `drawn-symbols.ts`: några streck i Lucides rutnät
och stil (24 × 24, linje 2, rundade ändar och hörn, `currentColor`), gjorda till ikoner med Lucides `createLucideIcon`, så att
allt ser ut som en familj. De egna ritningarna är enkla bilder av saken: inte avritade ur någon ikonuppsättning och inte
symboler ur en standard eller ett symbolblad (en ventil är ett ventilhus med ratt, inte två trianglar). Inget hämtas utifrån.

**Ett ställe väljer bilden:** tabellen `SYMBOL_ICON` i `symbols.tsx`. Byt ikon där; nyckeln som kartorna sparar ändras aldrig, så
en sparad karta får den nya bilden utan att något i databasen ändras. Gå till-knappens ikon är `GotoIcon` i samma fil (Lucides
`Layers`, staplade lager; ingen pil på en textknapp).

| Nyckel (sparas) | Namn | Bild |
|---|---|---|
| sensor | Givare | Lucide `Radio` |
| temperature | Temperaturgivare | Lucide `Thermometer` |
| pressure | Tryckgivare | Lucide `Gauge` |
| level | Nivågivare | egen: öppen tank med vätskeyta och en givare ned mot ytan |
| flow | Flödesmätare | egen: rör med två vinklar som visar flödets riktning |
| alarm | Larm | Lucide `BellRing` |
| smoke | Brandlarm | Lucide `AlarmSmoke` |
| machine | Maskin | Lucide `Cog` |
| motor | Motor | Lucide `Engine` |
| pump | Pump | egen: runt pumphus med utlopp, axel och fot |
| fan | Fläkt | Lucide `Fan` |
| valve | Ventil | egen: ventilhus i ett rör med spindel och ratt |
| filter | Filter | Lucide `Funnel` |
| compressor | Tryckluft | egen: liggande lufttank på fötter med kompressor och manometer |
| conveyor | Transportband | egen: band på rullar med en låda |
| hoist | Kran och lyft | egen: lyftkrok i sitt öga |
| panel | Elcentral | egen: skåp med en blixt |
| substation | Nätstation | egen: liten stationsbyggnad med en blixt |
| transformer | Transformator | egen: transformatorlåda med blixt, tre genomföringar och kylflänsar |
| outlet | Eluttag | Lucide `Plug` |
| light | Belysning | Lucide `Lightbulb` |
| generator | Generator | Lucide `Zap` |
| charger | Laddplats | Lucide `EvCharger` |
| heating | Värme | Lucide `Heater` |
| cooling | Kyla | Lucide `Snowflake` |
| water | Vatten och avlopp | Lucide `Faucet` |
| door | Dörr | Lucide `DoorOpen` |
| gate | Port | egen: rullport, halvöppen i sin karm |
| estop | Nödstopp | Lucide `OctagonX` |
| extinguisher | Brandsläckare | Lucide `FireExtinguisher` |
| store | Förråd | Lucide `Warehouse` |

Nycklarna är desamma som i prototypen; en okänd nyckel visas som Givare (`symbolOf`). På kartan sitter symbolen i en rund bricka
(40 px, 36 px på små bilder) i primärfärgen med en tunn kant i kortfärgen, så den syns på både ljus och mörk bakgrundsbild.
Linjeikonen ritas i en ruta på 26 av brickans 40 enheter med Lucides linje 2, alltså drygt 2 px på skärmen. Samma ritning
(`SymbolBadge`, `SymbolGlyph`) används på kartan, i symbolväljaren, i utskriften och i Egna symboler.

**Företagets egna symboler** (se Egna symboler ovan) är som förut ifyllda ritningar som path-data i sitt eget rutnät
(`SYMBOL_VIEWBOX` i `lib/maintenance/map-symbols.ts`), så de som redan är sparade ritas oförändrade. Reglerna som AI:n får ber om
samma utseende som linjeikonerna (jämn linjetjocklek, rundade ändar), och AI-paketets exempel är en egen ritning
(`SYMBOL_AI_EXAMPLE`); paketet nämner ingen ikonuppsättning.

Historik: 2026-12-05 till 2026-12-11 låg en nedladdad ikonuppsättning från Google (Material Symbols, Apache-2.0) och ett eget
ifyllt set i samma rutnät i mappen `material-symbols/`, med valtabellen `symbol-choice.json` och ett skript som skrev en
tabell med path-data. Allt det är borttaget, liksom licenstexten och avsnittet i `public/third-party-licenses.txt`;
`tests/image-map-symbols.test.ts` vaktar att inget av det kommer tillbaka.

## Lagring och server

- Tabellerna `MaintenanceImageMap` (en per nod: `scope` ALL/PLACE/PART, ägaren genom `[id, organizationId]`, en huvudkarta per
  företag, bakgrund, `aspect`, `elements` som JSON, `plan` som JSON eller null, `version`) och `MaintenanceMapImage` (uppladdade
  bakgrundsbilder). Migreringar `20261205130000_maintenance_image_maps` och `20261207120000_maintenance_image_map_plan` (kolumnen
  `plan` och bakgrunden `plan` i CHECK), bara tillägg.
- `lib/maintenance/image-map.ts`: modellen utan databas (typer, zod-schema, underträd, vägen ner, reservkartan, serverns
  målkontroll, geometri, exempel, prototypens gamla kartor).
- `lib/maintenance/image-map-server.ts`: `imageMapOf` (läsrätt), `saveImageMap` och `deleteImageMap` (ändringsrätt, optimistisk
  låsning, målkontroll), `roundsOf` (driftronderna och deras status), bakgrundsbilderna (`addMapImage`, `readableMapImage`,
  `unusedMapImages`).
- API: `GET /api/maintenance?part=image_map&scope=all|place|part&id=`, `POST /api/maintenance` med `save_image_map` och
  `delete_image_map`, `POST /api/maintenance/map-images` (uppladdning) och `GET /api/maintenance/map-images/[id]`.
- En bakgrundsbild som ingen karta använder tas bort när kartan byter bild eller tas bort, och annars vid nästa uppladdning
  när den är äldre än ett dygn.

## Filer

- `image-map-tab.tsx` – fliken: tom vy, reservkartan ovanför, titta, redigera (utkastet, Ångra, bandet, åtgärderna, eget fönster),
  brödsmulor, bakgrundsdialogen, navigeringen.
- `image-map-canvas.tsx` – bilden med elementen, hovereffekt och etikett, kartmärke, markering, dra och släpp; i ritläget
  arbetsytan, tangenterna, högerklicksmenyn och statusraden.
- `image-map-panel.tsx` – korten bredvid ritytan: inställningar för det markerade (symbolrutnät, målväljare för underträdet, Gå till
  för hela trädet) och listan Platser och maskiner.
- `use-surface-window.ts` – ritytan i ett eget fönster (sidans och fönstrets sida); protokollet i
  `../../../lib/maintenance/map-window.ts`.
- `../../../components/editor-workspace.tsx` – Ritläget (`EditorWorkspace`, `WORKSPACE_CARD`) och högerklicksmenyn
  (`EditorContextMenu`), gemensamma komponenter.
- `image-map-api.ts` – anropen till servern.
- `symbols.tsx` (tabellen, brickan, Gå till) och `drawn-symbols.ts` (de egna ritningarna) – symbolerna.
- `sample-plan.tsx` – exempelritningarna (Rumsritning och Objektsritning).
- `plan-layer.tsx` – planritningen (väggar, dörrar, portar, mått, rumsnamn med yta, förhandsvisning och fästmärke).
- `use-map-view.ts` – zoom och panorering.
- `../../../lib/maintenance/floor-plan.ts` – planens modell och geometri (mått, skala, fästning, hörn som följer med, rum och ytor).
- Kopplingen: `../maintenance-page.tsx` (`useMapTabInAddress`, platskortets flikar `PLACE_TABS`, `mapTree`).
- **Inte Bildkarta:** ihopfällningen av trädet i sidled (`components/side-tree-fold.tsx`), en egen funktion; hopfälld visar listen
  trädets ikoner (`PlaceTreeView rail`), och de kan dras till ritytan när den står i ett eget fönster.

## Kvar till senare

- Väggar som korsar varandra utan gemensamt hörn delas inte (rummets yta räknas då inte genom korset); ett fristående rum inne i en
  hall dras inte av från hallens yta.

- Den gemensamma kanvas-hooken för tavlan och bildkartan (`useCanvasDrag` i `components/`): bildkartan följer tavlans mönster men
  delar ännu ingen kod med den.
- Driftrondens punkter visas per rond (rondens senaste protokoll), inte per kontrollpunkt i formuläret.

## Provning

`tests/image-map.test.ts` (modellen, zoom och ritlägets vy), `tests/floor-plan.test.ts` (planens geometri, skala, fästning, vinklar,
skrivna mått, dela vägg), `tests/dxf.test.ts`, `tests/map-selection.test.ts` (markera, kopiera och klistra in, rotera, spegla,
ordning), `tests/map-window.test.ts` (eget fönster: adressen, meddelandena, Ångra-stegen), `tests/floors.test.ts`, `tests/image-map-symbols.test.ts`
(symbolerna: varje nyckel har en ritning, brickan, sparade kartor och att inget av Googles ikoner finns kvar),
`tests/map-symbols.test.ts` (företagets egna symboler), `tests/side-tree-fold.test.ts`,
`tests/image-map.integration.ts` (databasen) och `tests/image-map.browser.cjs` (skärmen).
