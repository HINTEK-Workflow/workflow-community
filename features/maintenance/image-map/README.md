# Bildkarta (prototyp 2026-12-04, riktig funktion 2026-12-05, planritning 2026-12-07)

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

Från 1024 px och med rätt att ändra i Underhåll (servern säger `canEdit`): den gemensamma redigeringsraden och bandet
(`components/editor-ribbon.tsx`): **Rita** – Markera (V), Vägg (W), Dörr (D), Port (P), Text (T), Symbol (S); **Lägg till** – Knapp,
Ruta, Linje, Gå till; **Ritning** – Ny ritning, Sätt skala; Ta bort och Börja om; Ångra/Gör om (Ctrl+Z/Ctrl+Y) för varje steg. En rad
under bandet säger vad verktyget gör. Inställningspanelen står alltid bredvid bilden medan man redigerar.

### Planritningen (`lib/maintenance/floor-plan.ts`, `plan-layer.tsx`)

- **Ny ritning:** Rektangulär lokal (bredd × längd i m eller mm → de fyra ytterväggarna direkt, en marginal runt; 4 × 5 m och
  120 × 60 m görs likadant), Rita fritt (en tom rityta 20 × 12,5 m) eller en bild (uppladdad, delens bilder, exemplen Rumsritning och
  Objektsritning). En ritad plan ligger kvar ovanpå en ny bild.
- **Vägg:** klick för klick, hörn för hörn; levande längd vid pekaren; skriv en längd och Enter; fäster mot befintliga hörn (ring),
  45°/90° och ett 100 mm-rutnät (fyrkant); Alt släpper; dubbelklick eller Esc avslutar, tillbaka i första hörnet sluts ringen.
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
- **Markera flera** (`lib/maintenance/map-selection.ts`): Skift + klick eller Skift + dra en ruta. Flytta (dra en av dem eller pilarna;
  väggar som möter de markerade följer med), ta bort, justera och fördela symbolerna.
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
- **Med extern AI:** Ladda ned AI-paket (`/api/maintenance/symbol-ai-package`: instruktioner, symbolerna, svarsformatet och ett exempel –
  inget om företaget), klistra in eller öppna svaret, se varje ritning på brickan och välj Lägg till, Ersätt den inbyggda eller Hoppa över.
- Bara path-data tas emot (`sanitizeSymbolPath`: kommandon och tal, rätt antal, längd- och storleksgräns), i webbläsaren och igen på
  servern. Högst 60 egna symboler; en per inbyggd symbol kan ersättas. Lagras i `WorkspaceSettings.mapSymbols` (migrering
  `20261207160000_workspace_map_symbols`); en egen symbol heter `custom:<id>` på kartan.

### Dra från trädet

En maskin eller del från trädet (eller dess ikon i den hopfällda listen) till kartan blir en symbol som redan är kopplad, med symbol
efter maskinens typ (`symbolForType`), till en symbol kopplar den symbolen ("Kopplad till …"), och en plats (eller en maskin utanför
kartans underträd) blir en Gå till-knapp. Symbolen som får maskinen lyser medan man drar. Valrutan Mål finns kvar för tangentbord och
pekskärm.
Inget sparas förrän man trycker **Spara** (Spara-regeln). **Stäng**, flikar och länkar frågar "Kasta ändringarna?" när något är
ändrat. **Prova med exempel** lägger en exempelritning som ett utkast; den sparas först med Spara. **Börja om** tar bort kartan efter
en fråga.

En karta från prototypen som finns kvar i webbläsaren (localStorage) erbjuds en gång som utkast ("Öppna och spara den").

## Symbolerna

Material Symbols Rounded från Google (Apache-2.0), nedladdade från npm-paketet `@material-symbols/svg-400` 0.49.0 och sparade i
`material-symbols/`, och egna ritningar i samma rutnät (`own_*.svg`, Elcentral). De hämtas aldrig från Google i webbläsaren.

**Ett ställe väljer bilden:** `symbol-choice.json` har kandidaterna per symbol (bokstäver) och valet. Byt bokstav och kör
`node scripts/maintenance/image-map-symbols.mjs`, som skriver `material-symbol-paths.ts` (testet jämför vägarna med filerna). Med
`--html <fil>` skriver skriptet också valsidan (alla kandidater sida vid sida, kopiera valet som text), utan ett enda anrop utåt.
Gå till-knappens ikon är en Lucide-ikon ur samma tabell (`GotoIcon` i `symbols.tsx`).

**Valt sedan 2026-12-07: ägarens eget set** (`own_set_1207_*.svg`, 32 ifyllda ritningar i samma rutnät, ritade för HINTEK – inga
standardsymboler). Alla kartsymboler och Gå till (staplade lager, ritad som symbolerna av `GotoIcon`, `GOTO_SYMBOL_PATH`) använder
det. Tabellen nedan visar nycklarna och de tidigare Material-bilderna, som ligger kvar som kandidater på valsidan. Licensen: `public/licenses/material-symbols-Apache-2.0.txt` och avsnittet "Symboler i bildkartan" i
`public/third-party-licenses.txt` (följer med Community-exporten).

| Nyckel (sparas) | Namn | Symbol |
|---|---|---|
| sensor | Givare | sensors |
| temperature | Temperaturgivare | device_thermostat |
| pressure | Tryckgivare | speed |
| level | Nivågivare | water |
| flow | Flödesmätare | gas_meter |
| valve | Ventil | valve |
| pump | Pump | water_pump |
| fan | Fläkt | mode_fan |
| motor | Motor | manufacturing |
| panel | Elcentral | electrical_services |
| generator | Generator | electric_bolt |
| filter | Filter | filter_alt |
| extinguisher | Brandsläckare | fire_extinguisher |
| alarm | Larm | notifications |
| store | Förråd | warehouse |
| machine | Maskin | precision_manufacturing |
| estop | Nödstopp | stop_circle |
| door | Dörr | door_open |
| gate | Port | garage_door |
| outlet | Eluttag | outlet |
| light | Belysning | lightbulb |
| heating | Värme | mode_heat |
| cooling | Kyla | ac_unit |
| water | Vatten och avlopp | faucet |
| hoist | Kran och lyft | elevator |
| conveyor | Transportband | conveyor_belt |
| compressor | Tryckluft | propane_tank |
| smoke | Brandlarm | detector_smoke |
| charger | Laddplats | ev_station |

(Elcentral är sedan 2026-12-07 en egen ritning, own_elcentral: ett skåp med en blixt.)

Nycklarna är desamma som i prototypen; en okänd nyckel visas som Givare (`symbolOf`). På kartan sitter symbolen i en rund bricka
(40 px, 36 px på små bilder) i primärfärgen med en tunn kant i kortfärgen, så den syns på både ljus och mörk bakgrundsbild.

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

- `image-map-tab.tsx` – fliken: tom vy, reservkartan ovanför, titta, redigera, brödsmulor, bakgrundsdialogen, navigeringen.
- `image-map-canvas.tsx` – bilden med elementen, hovereffekt och etikett, kartmärke, markering, dra och släpp.
- `image-map-panel.tsx` – inställningar för det markerade: symbolrutnät, målväljare (underträdet), Gå till (hela trädet).
- `image-map-api.ts` – anropen till servern.
- `symbols.tsx`, `material-symbol-paths.ts`, `material-symbols/` – symbolerna.
- `sample-plan.tsx` – exempelritningarna (Rumsritning och Objektsritning).
- `plan-layer.tsx` – planritningen (väggar, dörrar, portar, mått, rumsnamn med yta, förhandsvisning och fästmärke).
- `use-map-view.ts` – zoom och panorering.
- `symbol-choice.json` – symbolvalet (se Symbolerna).
- `../../../lib/maintenance/floor-plan.ts` – planens modell och geometri (mått, skala, fästning, hörn som följer med, rum och ytor).
- Kopplingen: `../maintenance-page.tsx` (`useMapTabInAddress`, platskortets flikar `PLACE_TABS`, `mapTree`).
- **Inte Bildkarta:** ihopfällningen av trädet i sidled (`components/side-tree-fold.tsx`), en egen funktion; hopfälld visar listen
  trädets ikoner (`PlaceTreeView rail`), och de kan dras till kartan.

## Kvar till senare

- Väggar som korsar varandra utan gemensamt hörn delas inte (rummets yta räknas då inte genom korset); ett fristående rum inne i en
  hall dras inte av från hallens yta.

- Den gemensamma kanvas-hooken för tavlan och bildkartan (`useCanvasDrag` i `components/`): bildkartan följer tavlans mönster men
  delar ännu ingen kod med den.
- Driftrondens punkter visas per rond (rondens senaste protokoll), inte per kontrollpunkt i formuläret.

## Provning

`tests/image-map.test.ts` (modellen), `tests/floor-plan.test.ts` (planens geometri och skala), `tests/dxf.test.ts`,
`tests/map-selection.test.ts`, `tests/floors.test.ts`, `tests/image-map-symbols.test.ts`
(symbolerna, valtabellen och licensen), `tests/side-tree-fold.test.ts`,
`tests/image-map.integration.ts` (databasen) och `tests/image-map.browser.cjs` (skärmen).
