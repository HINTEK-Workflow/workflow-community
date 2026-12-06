# Bildkarta (prototyp 2026-12-04, riktig funktion 2026-12-05)

En bild av anläggningen (planritning, foto eller skiss) med enkla byggverktyg, som en genväg in i underhållsträdet. Prototypen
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
- Telefon och smala skärmar: bara titta.

## Redigera

Från 1024 px och med rätt att ändra i Underhåll (servern säger `canEdit`): den gemensamma redigeringsraden och bandet
(`components/editor-ribbon.tsx`) med Knapp, Ruta, Linje, Symbol, Gå till, Bakgrundsbild, Ta bort och Börja om; Ångra/Gör om.
Inget sparas förrän man trycker **Spara** (Spara-regeln). **Stäng**, flikar och länkar frågar "Kasta ändringarna?" när något är
ändrat. **Prova med exempel** lägger en exempelritning som ett utkast; den sparas först med Spara. **Börja om** tar bort kartan efter
en fråga.

En karta från prototypen som finns kvar i webbläsaren (localStorage) erbjuds en gång som utkast ("Öppna och spara den").

## Symbolerna

Material Symbols Rounded från Google (Apache-2.0), nedladdade från npm-paketet `@material-symbols/svg-400` 0.49.0 och sparade i
`material-symbols/`; vägarna i `material-symbol-paths.ts` (testet jämför dem med filerna). De hämtas aldrig från Google i
webbläsaren. Licensen: `public/licenses/material-symbols-Apache-2.0.txt` och avsnittet "Symboler i bildkartan" i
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

Nycklarna är desamma som i prototypen; en okänd nyckel visas som Givare (`symbolOf`). På kartan sitter symbolen i en rund bricka
(40 px, 36 px på små bilder) i primärfärgen med en tunn kant i kortfärgen, så den syns på både ljus och mörk bakgrundsbild.

## Lagring och server

- Tabellerna `MaintenanceImageMap` (en per nod: `scope` ALL/PLACE/PART, ägaren genom `[id, organizationId]`, en huvudkarta per
  företag, bakgrund, `aspect`, `elements` som JSON, `version`) och `MaintenanceMapImage` (uppladdade bakgrundsbilder). Migrering
  `20261205130000_maintenance_image_maps`, bara tillägg.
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
- `sample-plan.tsx` – exempelritningarna (rumsritning och översiktsritning).
- Kopplingen: `../maintenance-page.tsx` (`useMapTabInAddress`, platskortets flikar `PLACE_TABS`, `mapTree`).
- **Inte Bildkarta:** ihopfällningen av trädet i sidled (`components/side-tree-fold.tsx`), en egen funktion.

## Kvar till senare

- Den gemensamma kanvas-hooken för tavlan och bildkartan (`useCanvasDrag` i `components/`): bildkartan följer tavlans mönster men
  delar ännu ingen kod med den.
- Driftrondens punkter visas per rond (rondens senaste protokoll), inte per kontrollpunkt i formuläret.

## Provning

`tests/image-map.test.ts` (modellen), `tests/image-map-symbols.test.ts` (symbolerna och licensen), `tests/side-tree-fold.test.ts`,
`tests/image-map.integration.ts` (databasen) och `tests/image-map.browser.cjs` (skärmen).
