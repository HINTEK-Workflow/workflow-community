/**
 * Versionsnyheter (2026-10-06: "Vid varje uppdatering ska en kort presentation av förbättringarna sammanställas
 * i ett veckobrev"): what each version brings, in plain words for the people who use Workflow. One source for the
 * help page ("Nytt i version …"), the notice after an update, the newsletter, the website's version block and the
 * post draft made at a new version.
 *
 * Writing a note: follow docs/regler/versionstexter.md (2026-11-12) – natural Swedish, what the user can do or what
 * works better, a short summary and short points, no internal details, no company, customer or domain names from
 * development. Newest first. Every version in package.json gets a note (tests/release-notes.test.ts checks it).
 *
 * Only the progression and the improvements (2026-11-22): the summary and the few most important things a user notices,
 * normally one to four points. Small fixes, wording and anything that was later removed or replaced are left out.
 */
export type ReleaseNote = {
  version: string;
  /** The day the version was finished, YYYY-MM-DD. */
  date: string;
  /** One short sentence about the version as a whole. */
  summary: string;
  items: string[];
  /**
   * Optional short lines for the public start page's block Nytt i systemet (at most three are shown). Without them the block
   * shows the first points (releaseHighlights).
   */
  highlights?: string[];
};

export const RELEASE_NOTES: ReleaseNote[] = [
  {
    version: "0.99.30",
    date: "2026-12-24",
    summary: "Sökningen förstår vad du menar, även när du stavar fel, och det är lättare att hitta rätt knapp i telefonen.",
    items: [
      "I Sök kan du skriva vardagsord och stava fel. Skriver du till exempel jobb eller anställda hittar du rätt sida, och du kan söka fram en enskild inställning, som Tema.",
      "I telefonen finns samma plusknapp uppe till höger i listorna. I ett fakturaunderlag står Skapa faktura under summan.",
      "Listan har hela bredden tills du väljer en rad, och då visas Förhandsvisning bredvid. Ett kompetenskort öppnas för läsning. Tryck på Redigera när du vill ändra något.",
      "På fler sidor finns ett (i) intill fält och knappar. Tryck på det, så ser du en kort förklaring.",
    ],
  },
  {
    version: "0.99.29",
    date: "2026-12-24",
    summary: "Det går snabbare att skapa en arbetsorder, offerten följer med till fakturan och HINTEGO ai förstår dina bilder bättre.",
    items: [
      "I Ny arbetsorder fyller du i det viktigaste och trycker Skapa. På kundens sida finns knapparna Ny arbetsorder och Ny offert, och kunden är redan ifylld.",
      "Har arbetsordern en accepterad offert väljer du om fakturaunderlaget ska göras Enligt offerten eller Enligt tid och material.",
      "Fotografera till exempel en följesedel eller en skylt på en maskin och skicka bilden till HINTEGO ai. Du får ett förslag, och inget sparas förrän du har godkänt det.",
      "Du får ett mejl när lösenordet eller något annat i din inloggning ändras. Den som laddar ner hela företagets uppgifter bekräftar först med lösenord, kod eller passkey.",
    ],
  },
  {
    version: "0.99.28",
    date: "2026-12-23",
    summary: "Listornas filter fälls ut som menyer, och Notiser fungerar som en inkorg i e-posten.",
    items: [
      "Filtren och sorteringen ovanför listorna är knappar som fälls ut som menyer. När det är trångt samlas alla filter under Mer, och Rader och Kort visas som ikoner.",
      "I Notiser visar Oläst bara olästa notiser. En notis du öppnar blir läst, och du kan markera flera och välja Markera som läst, Markera som oläst eller Ta bort.",
      "Raden som visas bredvid listan är markerad på samma sätt i alla listor. Kompetenskort och Användare har kryssrutor, och under Tavlor har Skärmar fått sökning, Rader och Kort och Förhandsvisning.",
      "På sidan Mallar kan du trycka Förhandsgranska när du har ändrat en mall. Då ser du hur den fylls i, med exempeldata om du vill.",
    ],
  },
  {
    version: "0.99.27",
    date: "2026-12-22",
    summary: "Notiser är en inkorg, kunden har egna undersidor och i listorna markerar du flera på en gång.",
    items: [
      "I listorna finns en kryssruta på varje rad. Markera en eller flera, så gör knapparna överst i listan samma sak med alla, till exempel Kopiera eller Ta bort. Statusknappar som inte får plats ligger under Mer.",
      "Notiser visar olästa och lästa i samma lista, med sökning och Förhandsvisning. Under Till mig ser du dina egna och under Teamet det som väntar på teamet. Påminn om 7 dagar lägger undan en notis så länge.",
      "En kund har flikarna Översikt, Uppgifter, Projekt, Offerter, Dokument och Anläggningar. Tryck på en rad, så visas innehållet bredvid listan.",
      "Under Inställningar › Företag står alla företagsuppgifter i ett enda kort. I Ställ in Workflow finns snabbval för vad ni ska använda Workflow till, och Tillbaka, Fortsätt och Hoppa över står på samma plats i alla steg.",
    ],
  },
  {
    version: "0.99.26",
    date: "2026-12-21",
    summary: "Påbörjat arbete går att avsluta även när en modul är avstängd, och Förråd och Tid visar innehållet bredvid listan.",
    items: [
      "När ni stänger av en modul kan ni ändå göra klart det som är påbörjat. Du kan till exempel avsluta en rond, ta emot ett inköp eller markera ett underlag som fakturerat. Inget nytt kan startas i en modul som är av.",
      "Under Förråd har Artiklar och Saldo per plats Förhandsvisning, och det har också Tid › Teamet. Tryck på en rad, så visas innehållet bredvid listan.",
      "På en liggande surfplatta använder operatörssidan hela skärmen. Jour, Mina felanmälningar och Mina maskiner står direkt under maskinträdet.",
      "När HINTEGO föreslår en planering ser du under Inte med i förslaget vilka uppgifter som inte kom med, och varför. Ett färdigt formulärförslag finns kvar även om resten av svaret bryts.",
    ],
  },
  {
    version: "0.99.25",
    date: "2026-12-21",
    summary: "Filmer schemaläggs som inlägg, en grupp kan publicera varannan dag, och fler listor visar innehållet bredvid.",
    items: [
      "Under Webb och inlägg › Filmer schemalägger du filmer på samma sätt som inlägg: i grupper med egen rytm, och du drar en film för att ändra ordningen. Rutan Innehåller AI-genererat ljud eller bild märker filmen som AI-genererad på YouTube.",
      "I en grupps rytm kan du under Hur ofta välja Var N:e dag i stället för veckodagar, till exempel varannan dag från ett visst datum. Det gäller både inlägg och filmer.",
      "Nyheter, Rapportarkiv, Driftronder, Underhållsplaner, Kompetenskort, Rollbeskrivningar och Inhyrd personal har Förhandsvisning: tryck på en rad, så visas innehållet bredvid listan. Ordningen i en lista ändrar du genom att dra i handtaget i stället för med pilar.",
      "Under Inställningar › Kopplingar › Fler kopplingar kan en koppling anslutas med en inloggning hos det andra systemet, och Visa senaste anrop visar vad kopplingen har gjort. Ett nytt val avgör om företagets egna AI-appar får använda kopplingen.",
    ],
  },
  {
    version: "0.99.24",
    date: "2026-12-20",
    summary: "Administratören bestämmer om HINTEGO får använda företagets kopplingar till andra system.",
    items: [
      "Under Inställningar › Kopplingar › Fler kopplingar har varje påslagen koppling två nya val. Det första låter HINTEGO hämta uppgifter genom kopplingen och visa dem för den som frågar. Det andra avgör om uppgifterna också får skickas till AI-leverantören. Båda är avstängda från början.",
      "HINTEGO ändrar aldrig något i ett annat system på egen hand. Du får ett förslag, och inget händer förrän du trycker Godkänn.",
    ],
  },
  {
    version: "0.99.23",
    date: "2026-12-19",
    summary: "Du kan begära support direkt i Workflow, elinstallatören får ansvaret för egenkontrollprogrammet, och ett slutfört protokoll ligger fast.",
    items: [
      "Under Användare › Säkerhet trycker administratören Begär support. Då kan supporten hjälpa er som administratör i 24 timmar. Allt supporten öppnar och ändrar visas där, och du kan återkalla åtkomsten när som helst.",
      "Den som är elinstallatör för regelefterlevnad i egenkontrollprogrammet kan ändra programmet, nivåerna och formulären för kontroll före idrifttagning. Bara elinstallatören och administratören kan markera en avvikelse i elinstallationen som klar.",
      "Ett slutfört protokoll sparas som en låst PDF och kan inte tas bort. Ändras värdena efter signeringen tas signaturen bort, och gränsvärdena hämtas från företagets gränsprofil.",
      "Redigerarnas verktygsfält har flikar, och blocken kan dras direkt i förhandsvisningen. Inställningssidorna har en lagom bredd på datorn.",
    ],
  },
  {
    version: "0.99.22",
    date: "2026-12-18",
    summary: "Du kan byta företag i profilmenyn och sortera listor genom att dra raderna, och listorna får alltid plats när Förhandsvisning är öppen.",
    items: [
      "Är du med i flera företag väljer du Byt företag i profilmenyn. Det fungerar för alla som är med i företagen, inte bara för administratörer. Den nya yrkesprofilen Elinstallatör visar Egenkontroll, jobb och avvikelser först.",
      "Listor med Flytta upp och Flytta ned kan du också sortera genom att dra i greppet framför raden, till exempel i Utskick, riskfrågorna, artikellistorna, tidstyperna och landningssidans redigerare.",
      "När Förhandsvisning är öppen och platsen inte räcker smalnar menyerna och förhandsvisningen, så att listan alltid får plats. Flikarna Arbetsordrar och Uppgifter står still när du byter mellan dem.",
      "Varje funktion har en egen färg och symbol som är samma överallt. I kalkylatorn Effekt och ström väljer du 3-fas 400 V eller 1-fas 230 V, och HINTEGO:s svar står i en rundad ram.",
    ],
  },
  {
    version: "0.99.21",
    date: "2026-12-17",
    summary: "Kontakta oss på startsidan har fått ett nytt utseende, och flikarna i Översikt står still när sidan laddas.",
    items: [
      "Under Kontakta oss på startsidan väljer du Chatt, Formulär eller Frågor och svar. E-post, Ring oss och nyhetsbrevet finns bredvid. Planerna har fått var sin färg, och Cloud står i mitten.",
      "I Översikt står flikarna Jag, Teamet, Ekonomi och Kunder still medan siffrorna laddas. Fliken visar antalet, och hela texten syns när du håller muspekaren över siffran.",
      "När du öppnar HINTEGO står det att AI kan svara fel. Kontrollera alltid svaret mot gällande standard. Beslut om säkerhet fattas av en behörig person.",
    ],
  },
  {
    version: "0.99.20",
    date: "2026-12-17",
    summary: "HINTEGO gör nu klart det du ber om i flera steg, och du kan dra tillbaka ärenden du har rapporterat.",
    items: [
      "Ber du HINTEGO lägga upp något i flera steg, till exempel en maskin med en del och en årlig kontroll, samlas allt i ett kort som du godkänner en gång. Det du redan har sagt eller skickat, som en bild, följer med, och HINTEGO frågar inte om det igen.",
      "Under Ärenden kan den som rapporterade ett ärende, och företagets administratör, trycka Dra tillbaka eller Ta bort. Ärendet avslutas då och bilderna tas bort. Ta bort döljer det också ur listan.",
      "På telefonen redigerar du en mall eller ett formulär en punkt i taget, med Föregående och Nästa. Det fungerar även utan konto på sidan Mallar.",
      "På startsidan finns Kontakta oss och Vanliga frågor nu samlade. Du väljer Chatt eller Formulär i samma kort, och där finns också e-post, telefon och nyhetsbrevet.",
    ],
  },  {
    version: "0.99.19",
    date: "2026-12-16",
    summary: "Workflow har fått mer färg och listor som ser likadana ut överallt, och Tid har fått en ny översikt för teamet.",
    items: [
      "Sidornas rubriker och kort tonar från blått till färgen på sidans ikon. Under Inställningar › Mina inställningar › Utseende kan du slå av Färgtoning. I Inställningar öppnas allt bredvid menyn, som alltid är kvar.",
      "Listorna har samma sökrad överallt, med statusknappar, sök och vyerna Rader och Kort. På datorn kan du öppna en förhandsvisning bredvid listan. Det gäller nu också Tid, där Teamet visar månadens timmar, frånvaro och det som väntar på godkännande överst.",
      "Nytt projekt fylls i i tre steg med Tillbaka och Avbryt, och fönstret behåller sin storlek. Exportera öppnar samma ruta överallt, där du väljer vad som ska med och i vilket format.",
      "Använder företaget en egen Azure-nyckel och kräver att uppgifterna behandlas inom EU behöver administratören intyga det på nytt under Inställningar › Arbetssätt. Intyget gäller nu också att modellen körs inom EU. AI är pausad för företaget tills det är gjort.",
    ],
    highlights: [
      "Mer färg, som du kan slå av under Utseende",
      "Samma sökrad och förhandsvisning i alla listor",
      "Tid › Teamet som översikt",
    ],
  },
  {
    version: "0.99.18",
    date: "2026-12-14",
    summary: "Webbplatsen har fått en kontaktsida, och du kan fråga assistenten om Workflow utan att logga in.",
    items: [
      "På sidan Kontakta oss skickar du ett meddelande direkt till oss. Där finns också vår e-postadress och vårt telefonnummer.",
      "På Kontakta oss och Vanliga frågor kan du ställa en fråga till assistenten. Den svarar utifrån texterna på webbplatsen och visar vilken sida du kan läsa mer på.",
      "Assistenten i demot är samma assistent. Du kan ställa ett visst antal frågor per dygn sammanlagt.",
    ],
  },
  {
    version: "0.99.17",
    date: "2026-12-14",
    summary: "Startsidan på webbplatsen är kortare, och varje funktion har en egen sida som är lätt att hitta till.",
    items: [
      "På startsidan bläddrar du mellan funktionerna med pilarna. Tryck på ett kort så öppnas sidan om just den funktionen.",
      "Kom igång, Funktioner, Planer och Vanliga frågor har fått egna sidor. Du hittar dem i menyn högst upp.",
      "Under Tre sätt att arbeta går du direkt till assistenten i demot, till hela demot eller till mallarna.",
    ],
  },
  {
    version: "0.99.16",
    date: "2026-12-13",
    summary: "Du kan läsa en offert, en kund eller en uppgift bredvid listan, och agenterna kan börja arbeta när en ny arbetsorder skapas.",
    items: [
      "När du trycker på en rad i Arbetsordrar, Uppgifter, Projekt, Kunder, Offerter, Inköp, Fakturor eller Fakturaunderlag visas innehållet bredvid listan på en bred skärm. Vill du hellre öppna hela sidan stänger du av Förhandsvisning ovanför listan.",
      "En agent kan nu starta när en ny arbetsorder skapas. Agenten läser arbetsordern och lämnar förslag, och inget ändras förrän du har godkänt det.",
      "Ändringar som en agent föreslår på sin sida kan du nu ångra efter att du har godkänt dem.",
      "I chatten kan du be assistenten att komma ihåg något eller att meddela en kollega. Du ser texten först och trycker på Godkänn innan den sparas eller skickas.",
    ],
  },
  {
    version: "0.99.15",
    date: "2026-12-13",
    summary: "Förråd är lättare att hitta i, och mallarna kan du ändra utan att ha ett konto.",
    items: [
      "Förråd är nu uppbyggt som Anläggning. Platserna ligger till vänster och flikarna högst upp, så att du hittar på samma sätt i hela Underhåll.",
      "När du skapar eller ändrar något står rubriken och knapparna på samma plats som på alla andra sidor, i en rad högst upp.",
      "På sidan Mallar kan du öppna en mall, ändra den som du vill och spara den som PDF eller skriva ut den, utan konto. Lägg in er egen logga och ert företagsnamn, så står de överst.",
      "Varje mall visas nu med en bild av ett ifyllt protokoll, så att du ser hur det blir innan du laddar ner.",
      "De tomma mallarna går att fylla i för hand: det finns rutor att kryssa i och rader att skriva på.",
      "Flera av Workflows egna mallar har fått tydligare frågor. Vid nedstigning i en pumpstation frågar mallen nu också om någon står vakt och om räddningsutrustning finns på plats.",
      "Svarar du Nej på en säkerhetsfråga om elarbete i riskbedömningen får du en varning, och du beskriver vad som görs åt det innan du slutför.",
      "I Kontroll före idrifttagning kan du välja selektiv jordfelsbrytare. Den bedöms mot egna gränser, som ni fyller i under Värden och referenser.",
      "Prova i demon öppnar mallen du tittar på direkt, så att du kan fortsätta med den där.",
    ],
  },
  {
    version: "0.99.14",
    date: "2026-12-12",
    summary: "Chatten är lugnare, och med serverlagring har den fått ett eget ansikte: HINTEGO.",
    items: [
      "I Cloud heter assistenten i chatten nu HINTEGO. Figuren högst upp i chatten ser sig omkring medan den letar efter svaret och blir glad när svaret är klart.",
      "När du öppnar en tom chatt ser du tre korta förslag ovanför fältet. De byts ut efter en stund, och du trycker på ett förslag för att ställa frågan eller börja skriva.",
      "Driftronderna visas nu som en lista över hela bredden, på samma sätt som arbetsordrarna. Vill du hellre ha kort väljer du Kort ovanför listan.",
    ],
  },
  {
    version: "0.99.13",
    date: "2026-12-12",
    summary: "Nytt utseende med undermeny och samma topprad på alla sidor, arbetsordrar som tavla eller tidslinje, Workflow AI som gör flera steg i ett svar och en ny sida med mallar.",
    items: [
      "Inställningar och Underhåll har fått en undermeny bredvid sidan. Inställningar är nu en lista med sökfält, och både huvudmenyn och undermenyn kan fällas in så att bara ikonerna syns. Varje sida har sin rubrik och sina knappar på en rad högst upp.",
      "Arbetsordrar kan nu visas som Tavla och Tidslinje. På tavlan står arbetsordrarna i en kolumn per status, och du byter status genom att dra kortet. På breda skärmar öppnas en arbetsorder bredvid listan, så att listan står kvar med dina filter.",
      "En maskin i Underhåll har fått flikarna Arbetsordrar och Ronder, så att du ser maskinens arbetsordrar och ronder direkt på maskinen. Bilderna ligger nu under Dokument, och Planer heter Underhållsplaner.",
      "Workflow AI kan nu föreslå flera saker i ett svar, till exempel en maskin med delar och en underhållsplan utifrån en bild. Du ser stegen i ett kort och godkänner alla med ett tryck på Godkänn. Har företaget slagit på Tidigare frågor i samma konversation kan du fortsätta med en följdfråga eller en ändring.",
      "På startsidan finns den nya sidan Mallar, som du når från sidfoten. Där ser du mallarna för driftronder, tillsyn och riskbedömning som följer med Workflow. Du kan läsa vad varje mall innehåller och ladda ner den som tom PDF eller som formulärfil.",
    ],
    highlights: [
      "Undermeny och samma topprad på alla sidor",
      "Arbetsordrar som tavla och tidslinje",
      "Workflow AI gör flera steg i ett kort",
    ],
  },
  {
    version: "0.99.12",
    date: "2026-12-11",
    summary: "Rita bildkartan direkt i sidan eller i ett eget fönster, med nya symboler, och skriv ut QR-etiketter i det format du vill.",
    items: [
      "På Bildkarta ritar du nu direkt i sidan, med menyn och trädet kvar. Dra in maskiner från trädet. Välj Eget fönster när du vill ha hela skärmen till ritningen.",
      "Dra en ruta med musen för att markera flera saker på en gång. Du flyttar ritningen med mittknappen eller mellanslag, och zoomen står kvar när du byter våning.",
      "Prova med exempel visar en riktig planritning med rum, dörrar, portar, ledningar och symboler. Symbolerna på kartan är nya och ritade i samma stil som resten av Workflow.",
      "QR-etiketterna till en driftrond skriver du ut på A4-ark eller etikettskrivare. Du väljer format, ser hur etiketten blir och kan spara egna format och profiler.",
    ],
  },
  {
    version: "0.99.11",
    date: "2026-12-10",
    summary: "Rensa bland notiserna och låt Workflow AI lägga upp underhåll åt dig.",
    items: [
      "Under Notiser markerar du flera på en gång. Markera som lästa under Oläst, och under Läst tar du bort det du inte behöver se igen.",
      "Be Workflow AI lägga upp en maskin med sina delar och en återkommande kontroll, till exempel varje mars. Det blir en underhållsplan som du godkänner.",
      "Logga ut frågar en gång om något inte är sparat, inte två.",
    ],
  },
  {
    version: "0.99.10",
    date: "2026-12-09",
    summary: "Workflow AI förstår sidan du står på, gör mer i hela Workflow och ändrar ingenting förrän du trycker Godkänn.",
    items: [
      "Fråga om den här kunden, offerten eller arbetsordern direkt. Förslag visar före och efter, och Godkänn eller Avvisa gäller också ändringar från din egen AI-app.",
      "Chatten visar vad den gör medan den arbetar, kan svara med tabeller, föreslår nästa fråga och har Kopiera, Svara om och sök i konversationerna.",
      "Agenter skapar du i chatten och hittar i en enkel lista. De inbyggda agenterna och valet mellan Workflow AI och egen AI-nyckel finns under Arbetssätt › Workflow AI.",
      "Workflow AI kan räkna över alla dina arbetsordrar och arbeta i Underhåll, förrådet, offerter och driftronder. Roller, nycklar, loggar och säkerhet kan den aldrig ändra.",
    ],
  },
  {
    version: "0.99.9",
    date: "2026-12-09",
    summary: "AI-funktionerna fungerar med Workflow AI, rondens arbetsorder är lättare att läsa och fler listor visar hur mycket som visas.",
    items: [
      "Agenter, import, maskinförklaringar och chatten fungerar med Workflow AI, och Använd på ett förslag skapar bara en arbetsorder även om du trycker två gånger.",
      "Rondens arbetsorder heter som ronden, och när ronden gäller tills vidare står det Tills vidare i stället för ett datum fem år fram.",
      "Tavlor, Agenter och Nyheter visar Visar X av Y under listan, och rubrikraden på Ny underhållsplan säger Ny underhållsplan.",
      "Skriver du en adress som inte finns när du är inloggad leder sidan tillbaka till Workflow i stället för att be dig logga in.",
    ],
  },
  {
    version: "0.99.8",
    date: "2026-12-08",
    summary: "Sidorna visas alltid i mobilen, listorna är ännu mer lika och Färdigställ säger vilken punkt som saknar brist.",
    items: [
      "I mobilen visas sidan direkt efter varje byte, flikraden längst ner är täckande och krysset i bladen syns tydligt.",
      "Sidorna öppnas snabbare när du trycker på en länk, och samma uppgift visas bara en gång på kundkortet och i Tid.",
      "Listorna visar Visar X av Y även på datorn. Projekt har Alla, och Underhållsplaner har Mina och Alla.",
      "Ärenden, Nyheter, Dokument, Agenter och Tavlor har samma rubrikrad som listorna, och Ny maskin visar mallarna med listornas filter och sökfält.",
      "Är en punkt Ej OK utan registrerad brist säger Färdigställ vilken punkt det gäller, och Registrera brist tar dig dit.",
      "När du ritar i Bildkartan står sidan still, och långa namn i underhållsträdet visas på två rader i stället för att klippas.",
      "En adress som inte finns visar Sidan finns inte, och du loggas inte längre ut av misstag precis efter en uppdatering.",
    ],
  },
  {
    version: "0.99.7",
    date: "2026-12-08",
    summary: "Listorna ser likadana ut överallt, offertsummor visas exklusive moms och fakturaunderlag har en egen adress.",
    items: [
      "Listorna har samma rubrikrad, samma ordning i Sortera, Alla sist bland filtren och Visa fler längst ner, som Arbetsordrar.",
      "Underhållsplanerna kan sorteras och visas som rader eller kort. Avvikelser visar allvarlighetsgraden med samma märke som arbetsordrarnas prioritet.",
      "I Planering kan du välja en grupp som ansvarig och se allt som är tilldelat gruppen.",
      "Offertens summa visas exklusive moms överallt i Workflow, i listor, på kundkortet och i mobilen. Kunden ser fortfarande både exklusive och inklusive moms.",
      "Ett fakturaunderlag har en egen adress. Du kan ladda om sidan, öppna det i en ny flik eller skicka länken till en kollega.",
      "Har en film en YouTube-länk kan du välja Se på YouTube under Dela, och nätverken visas med sina egna ikoner.",
    ],
  },
  {
    version: "0.99.6",
    date: "2026-12-08",
    summary: "Bildkartan blir en riktig planritning, underhållsplaner har en egen sida och driftronder kan göras vid användning.",
    items: [
      "I Bildkarta ritar du lokalen med väggar, dörrar, portar, fönster och rum i millimeter, med skala och zoom. Stora hallar får en översiktskarta, och flera våningar ligger i egna flikar.",
      "Dra en maskin från trädet till kartan så blir den en symbol, eller en plats så blir den en Gå till-länk. Du kan markera flera symboler och flytta, justera eller ta bort dem tillsammans.",
      "Bildkartan kan läsa in en DXF-fil från ett ritprogram som planritning och skrivas ut på A4 eller A3, eller sparas som PDF.",
      "Symbolerna har fått ett nytt, enhetligt utseende, och Nätstation och Transformator är nya. Företaget kan också skapa egna symboler, med ett paket för en annan AI, genom import eller med Skapa med AI.",
      "Ny underhållsplan och Ändra underhållsplan är en egen sida med samma Hur ofta som driftronderna. Du kan ladda om sidan eller dela länken.",
      "En driftrond kan göras vid användning: före varje användning eller en gång per användningsdag. Maskinsidan visar vilka kontroller som gäller nu, och du kan starta kontrollen direkt därifrån.",
      "Maskinsidan har knapparna samlade vid maskinens namn, kortare nyckeltal och en tydlig text på varje tom flik. Ny maskin visar mallarna i ett vanligt rutnät.",
      "Bilder och dokument kan dras och släppas på maskinen, och alla knappar för att välja en fil ser likadana ut.",
    ],
  },
  {
    version: "0.99.5",
    date: "2026-12-07",
    summary: "Tillbaka går dit den säger, varje faktura har en egen adress och samma ord betyder samma sak överallt.",
    items: [
      "Tillbaka-knappen visar alltid namnet på sidan den faktiskt öppnar, även efter flera sidbyten och efter omladdning.",
      "En öppnad faktura har en egen adress. Du kan ladda om sidan, öppna fakturan i en ny flik eller skicka länken till en kollega.",
      "Offertlistan visar samma summa exklusive moms på dator och i telefonen. Exportera ligger under listan, och Visa fler laddar bara fler offerter.",
      "Samma handling heter samma sak överallt: Redigera, PDF, Exportera, Mer och Spara, och sökfälten börjar med Sök. I Dagens tidslinje skiljer Gör dagens rond och Öppna rondens arbetsorder på vad som öppnas.",
      "Sidfoten på startsidan har fått YouTube.",
    ],
  },
  {
    version: "0.99.4",
    date: "2026-12-07",
    summary: "Nya filmer om hur Workflow fungerar och hur du kommer igång, och en lugnare filmspelare i telefonen.",
    items: [
      "Hjälpen hittar svar i de nya filmerna Så fungerar Workflow, Installera Workflow, Ställ in Workflow första gången och Bjud in kollegorna, till exempel om tvåstegsverifiering och reservkoder vid första inloggningen och om grupper.",
      "När du färdigställer ett protokoll säger Workflow till om en punkt som är Ej OK inte är registrerad som brist. Tryck på Registrera brist först, så hamnar den under Avvikelser och kan följas upp.",
      "I telefon och surfplatta spelar och spolar du filmerna med telefonens egna knappar. Nästa film, Alla filmer, Dela och Stäng finns kvar.",
      "Under Notiser öppnar du en notis genom att klicka var som helst på kortet. Notisen blir läst först när du trycker på kuvertet Markera som läst.",
    ],
  },
  {
    version: "0.99.3",
    date: "2026-12-06",
    summary: "Snabbare långa listor, grupper överallt där du väljer ansvarig och tydligare ronder, offerter och förråd.",
    items: [
      "Långa listor visar de första raderna och Visa fler, bland annat Avvikelser, Förråd, Underhållsplaner, Användare, Ärenden, Driftronder och Inlägg. Sidorna öppnas snabbare, och inget faller bort när listan växer.",
      "Där du väljer ansvarig för en arbetsorder kan du nu välja en grupp, även i Ny arbetsorder och Tilldela. En arbetsorder som tillhör en grupp visar gruppen i fältet Ansvarig.",
      "Dagar då en driftrond var pausad räknas inte längre som missade. Brister utan arbetsorder räknar bara färdigställda protokoll, och brister i äldre protokoll finns nu också under Avvikelser.",
      "En offert som är accepterad eller avböjd visar att den är besvarad, och knappen Stäng länken visas inte längre.",
      "Förrådets översikt räknar artiklarna på samma sätt som listan. Reservdelarna visar både hur många som går åt per byte och hur många som finns i förrådet. I Ny plan syns ett felaktigt intervall direkt under fältet.",
      "I Kapacitet tar knappen I dag dig tillbaka till innevarande vecka. Under Min webbsida kan du ta bort äldre versioner, och datauttaget tar med alla avvikelser.",
      "I Cloud har provperioden ett eget slutdatum för varje företag. En vecka före, dagen före och på sista dagen får administratörerna en påminnelse, och efter provperioden kan ni läsa och exportera allt och fortsätta direkt med Beställ Cloud.",
      "När en inbjudan tar företaget till ett större prissteg med serverlagring ser du det nya priset och mellanskillnaden för resten av perioden innan du skickar den.",
    ],
    highlights: [
      "Visa fler i långa listor",
      "Grupper i Ny arbetsorder",
      "Provperiod med påminnelser",
    ],
  },
  {
    version: "0.99.2",
    date: "2026-12-05",
    summary: "Bildkarta i Underhåll, Intervall med underhållsplaner, grupper som delar på jobben och en ny ikon för Workflow.",
    items: [
      "Under Underhåll har Alla platser, varje plats och varje maskin och del fliken Bildkarta. Välj en planritning eller ett foto och sätt ut knappar, rutor, linjer och symboler. Ett klick tar dig till det du klickar på, och raden överst tar dig tillbaka en nivå i taget.",
      "Trädet Platser och maskiner kan fällas ihop åt sidan, så att kortet bredvid får hela bredden. Flikarna på maskinens sida visar hela namnen, och de som inte får plats ligger under Mer.",
      "Menyvalet Driftronder heter nu Intervall och har flikarna Driftronder och Underhållsplaner. Där ser du alla planer och när nästa jobb ska göras.",
      "En underhållsplan kan föreslå förrådsartiklar, till exempel tre luftfilter. När du stoppar tiden eller färdigställer arbetsordern frågar Workflow hur många som användes, och bara det antalet dras från förrådet.",
      "Under Användare kan administratören skapa grupper, till exempel Snickare och Elektriker, och välja en gruppansvarig. Där du väljer ansvarig kan du nu välja en grupp. Alla i gruppen ser jobbet under Mina, och med Jag tar den blir det ditt.",
      "Arbetsordrar från en underhållsplan och nya perioder i en driftrond ger notisen Tilldelad dig. En brist som du lägger till i ett protokoll eller en driftrond hamnar under Avvikelser, även med Observera.",
      "Under Skickad till kunden på offerten kan du stänga länken, och kunden ser att den inte längre gäller. En tavla kan avpubliceras under Mer, och skärmar och delade länkar slutar då visa den.",
      "Bilder kan dras från datorn och släppas där du lägger till bilder, till exempel under Underhåll, i Avvikelser och i Felanmälan.",
      "När riskbedömningen saknas står den som en egen rad i kravlistan under Färdigställ. Översikt › Ekonomi räknar av kreditfakturor, och Klara jobb på tavlan räknar bara arbetsordrar.",
      "En betald faktura visar Betald med datumet i kundens länk och i PDF:en, och inget att betala. Markera som betald säger direkt om betaldagen ligger fram i tiden.",
      "Sök hittar nu också fakturor, fakturaunderlag, inköp och dina ärenden. Under Kunder syns det tydligt när du är i papperskorgen, och Tillbaka till kunderna tar dig ut.",
      "En kund som har fakturor kan arkiveras i stället för att tas bort. Kunden försvinner ur kundlistan men finns kvar med allt under Arkiverade.",
      "Avsluta projekt visar vad som händer och tar ett valfritt skäl som sparas i projektets händelser. På en ÄTA står det att summan ersätter den accepterade versionen och vad ändringen är.",
      "Workflow har fått en ny ikon i webbläsarens flik och på hemskärmen. Knappar och e-post har samma blå överallt, och PDF:er och inläggsbilder får samma blå när företaget inte har valt egna färger.",
    ],
    highlights: [
      "Bildkarta i Underhåll",
      "Intervall och grupper",
      "Ny ikon för Workflow",
    ],
  },
  {
    version: "0.99.1",
    date: "2026-12-04",
    summary: "Brister från ronder hamnar under Avvikelser, och fakturan räknar arbetstiden exakt.",
    items: [
      "När du färdigställer en driftrond eller ett protokoll hamnar bristerna också under Avvikelser. Driftronder och arbetsordern visar nu samma antal brister, och rondprotokollet visar hur många kontrollpunkter som är godkända.",
      "Arbetstiden på fakturaunderlag och faktura prissätts på den exakta tiden. En minut à 600 kr blir 10 kr, samma belopp som i arbetsorderns prisrapport.",
      "En ny arbetsorder står på 0 %, och procenten växer med utfört arbete och signering. Går det inte att spara, till exempel i Instrument, Kreditera eller Ny driftrond, står det varför.",
      "Under Inlägg står tid och status direkt i listan till vänster. Med Kalender ser du vad som publiceras och när.",
      "På en ROT-faktura står adressen bara en gång under Arbetsplats. En delad tavellänk gäller till och med den dag du väljer, inte en dag till.",
    ],
    highlights: [
      "Brister från ronder under Avvikelser",
      "Exakt arbetstid på fakturan",
      "Inlägg i lista eller kalender",
    ],
  },
  {
    version: "0.99.0",
    date: "2026-12-04",
    summary: "Följ dina ärenden i Workflow, och lägg till maskiner snabbare med fler mallar.",
    items: [
      "Under Mer › Ärenden ser du de fel och förslag du har skickat, vad de har för status och vad vi har svarat. Du kan lägga till text och bilder i ett öppet ärende, och du får en notis när något händer. Administratören ser hela företagets ärenden.",
      "Ny maskin under Underhåll har många fler mallar, för el, ventilation, värme, vatten och avlopp, industri, lyft, brandskydd och fastighet. Sök eller välj verksamhet för att hitta rätt mall. Ensamt objekt räcker med namn och plats.",
      "När en driftrond görs vid en maskin fylls fält som Truck och Hiss i från maskinen. Du kan ändra värdet om det behövs.",
      "Schemalagt under Inlägg visar överst vad som publiceras härnäst och vad som väntar på godkännande. Markera alla finns en gång per lista, och gruppernas rad visar när nästa inlägg går ut.",
      "Rondprotokollet på papper finns nu under PDF-mallar, och förhandsgranskningen där är skarp även när du zoomar.",
    ],
    highlights: [
      "Dina ärenden i Workflow",
      "Fler maskinmallar med sökning",
      "Maskinen fylls i i rondprotokollet",
    ],
  },
  {
    version: "0.98.1",
    date: "2026-12-03",
    summary: "Skanna rondens QR-kod med mobilen och kom direkt till rätt driftrond.",
    items: [
      "Varje driftrond har nu en egen QR-kod, också när ronden görs vid en maskin. Du hittar den under QR-etiketter på ronden. Skannar du koden öppnas ronden direkt, eller så får du frågan om du vill starta den.",
      "I mobilen kan du välja Skanna som knapp i flikraden eller som ruta på Hem, och den finns under Mer. Kameran öppnas direkt. På Android finns Skanna också när du håller fingret på Workflow-ikonen på hemskärmen.",
      "En driftronds arbetsorder avslutas med Avsluta driftronden. Workflow frågar först om ronden ska avslutas i dag, och då pausas ronden. Medan ronden pågår signeras varje tillfälle i sitt eget protokoll.",
    ],
    highlights: [
      "Rondens egen QR-kod",
      "Skanna direkt i mobilen",
      "Avsluta driftronden med en fråga",
    ],
  },
  {
    version: "0.98.0",
    date: "2026-12-03",
    summary: "Driftronder läggs upp i ett steg, och en arbetsorder kan gälla en maskin i Underhåll.",
    items: [
      "Under Ny driftrond väljer du nu också Var och hur länge ronden gäller. Spara skapar både ronden och dess arbetsorder, så du slipper göra det i två steg.",
      "I fältet Var väljer du kundens plats eller en maskin i Underhåll, och du kan lägga till en ny maskin direkt. Maskinens plats visas sedan i listorna, på kartan och i rapporterna, och arbetet hamnar i maskinens historik.",
      "Riskbedömningen för en driftrond gäller tills något ändras i ronden eller arbetsordern. Före varje rond räcker det att trycka Inget har ändrats.",
      "Under maskinens flik Dokument kan du ladda upp dokument direkt på maskinen. De syns också under Mer › Dokument.",
      "Rutor och små inställningar sparas direkt, och lämnar du ett formulär med ändringar som inte är sparade frågar Workflow först. Längre texter sparas som utkast medan du skriver.",
    ],
    highlights: [
      "Ny driftrond i ett steg",
      "Arbetsorder på en maskin i Underhåll",
      "Dokument direkt på maskinen",
    ],
  },
  {
    version: "0.97.0",
    date: "2026-12-02",
    summary: "Workflow kan nu testas som betatestare, gratis och utan betalning.",
    items: [
      "Är du inbjuden som betatestare skapar du ett konto under Skapa konto med din e-postadress eller med Google. Betan är gratis och ingen betalning krävs, och du godkänner korta betavillkor i stället för tjänstevillkoren.",
      "Under Abonnemang står Beta och ditt betaid. Det du skickar med Rapportera fel eller förslag märks med betaidet, så att vi ser att det kommer från betan.",
      "Organisationsnumret kan du som betatestare fylla i senare. När betan slutar väljer du själv om du vill fortsätta som kund med allt kvar, eller exportera och avsluta.",
      "Är du inloggad kan du bifoga upp till tre bilder när du rapporterar ett fel eller ett förslag. Bilderna stannar i Workflow och skickas inte vidare.",
      "Demons välkomstruta fungerar bättre i mobilen. Filmen fyller bredden och visas i helskärm när du vänder telefonen, och knapparna står på samma plats i alla steg.",
      "En ny sida berättar hur ni tar bort kopplingen till Facebook, Instagram och LinkedIn och vad som då raderas. Guiden för Meta visar adressen att fylla i hos Meta.",
      "Kortet för Facebook och Instagram varnar inte längre i onödan. Sidans koppling går inte ut, och bara Instagram behöver kopplas om efter 90 dagar.",
    ],
    highlights: [
      "Testa Workflow som betatestare",
    ],
  },
  {
    version: "0.96.0",
    date: "2026-12-02",
    summary: "Inlägg i grupper med egen rytm, maskiner på en egen sida under Underhåll, uppgifter utan nivåkrav och en tydligare demo.",
    items: [
      "Under Inlägg kryssar du i de inlägg som ska ut och trycker Schemalägg. De blir en grupp med eget namn, och gruppens kanaler, rytm, hashtaggar och länk gäller alla dess inlägg.",
      "Grupperna står under Schemalagt som kort eller rader, ordningen ändrar du genom att dra, och Avbryt markerade gör flera inlägg till utkast på en gång. Sidan hoppar inte längre till toppen när du väljer ett inlägg.",
      "Om inlägg från ett annat system får publiceras utan ditt godkännande ställer du nu in på varje nyckel under Kopplingar.",
      "Ny och Redigera maskin öppnas på en egen sida med kartan bredvid fälten, och maskinkortet har flikar, bland dem en ny för dokument. Knappen Maskinerna på karta visas bara en gång.",
      "Pausad och Avvecklad är nu samma sak: Avveckla. Går en del, plan, plats eller förrådsplats inte att ta bort säger Workflow varför innan du trycker, och erbjuder Avveckla eller Pausa i stället.",
      "En uppgiftstyp kan nu sakna nivåkrav. Ronder, fastighet, arbetsmiljö, truck och arbetsordern föreslås utan nivå, så att elektriker, mekaniker och vaktmästare kan dela på uppgifterna. Elmallarna har kvar sina nivåer.",
      "Tillsynsmallarna heter nu Tillsyn – vattenkraft och Tillsyn reservkraft, utan dag- eller veckonamn. Daglig tillsyn – truck heter som förut.",
      "Alla rutor frågar Kasta ändringarna? innan något osparat försvinner, och rutor där allt redan är sparat frågar inte. Kryssrutorna ser likadana ut i hela appen och klipps inte längre av.",
      "Kontrollera och synka går snabbare, fälten på nyckelkorten står i jämna rader, och under Ny uppgift står nivå och kategori på samma ställe på varje kort.",
      "Demon har en ny film som visar Workflow i full bild, och i mobilen en egen stående version. Rundturen tar mindre plats och kan läsas upp, och på datorn provar du maskinkopplingen steg för steg.",
      "Filmerna på webbplatsen kan delas till Facebook, LinkedIn, X och e-post, och knapparna under filmen är mindre.",
      "När du startar en rond i mobilen frågar Workflow inte längre om du vill kasta ändringarna innan du har gjort något.",
      "Notiser kan gå som SMS. Under Inställningar › Notiser väljer administratören SMS-tjänst med företagets egen nyckel, vilka händelser som får gå som SMS, larmansvar och ett månadstak. Var och en lägger in och bekräftar sitt mobilnummer under Mina inställningar.",
      "Driftronder: Starta rond skapar själv rondens arbetsorder, som går att signera först när ronden är klar. En rond kan göras någon dag under veckan, och pappersbladet för ronderna är nu en PDF som också öppnas i mobilen.",
    ],
    highlights: [
      "Inlägg i grupper",
      "Maskinen på egen sida",
      "Uppgifter utan nivåkrav",
      "Ny film i demon",
    ],
  },
  {
    version: "0.95.0",
    date: "2026-11-30",
    summary: "Fem nya mallar för tillsyn och kontroll, egna riskfrågor och snabbare dagliga ronder.",
    items: [
      "Under Ny uppgift finns fem nya mallar: Egenkontroll – brandskydd, Kontroll – lyft och fallskydd, Tillsyn – ventilationsaggregat, Tillsyn – tryckkärl och pannor och Tillsyn – hiss. Alla går att anpassa under Skapa formulär.",
      "Riskfrågorna är nu företagets egna. Under Inställningar › Arbetssätt › Riskfrågor skriver du frågorna, väljer svarstyp och vad svaren leder till. Varje gång visas ett slumpat urval, och en uppgiftstyp kan få egna frågor eller ingen riskbedömning alls.",
      "I de dagliga ronderna bockar knappen Allt i ordning i alla punkter med ett tryck. Uppgifter som sällan ändras, som truckens drivning, hämtas från förra protokollet på samma plats.",
      "Ditt namn står redan i signaturen, så du behöver bara bocka i Bekräfta. Tillståndet att köra truck förs nu in på förarens kompetenskort.",
    ],
    highlights: [
      "Fem nya mallar för tillsyn och kontroll",
      "Egna riskfrågor med slumpat urval",
      "Allt i ordning i de dagliga ronderna",
    ],
  },
  {
    version: "0.94.0",
    date: "2026-11-30",
    summary: "En färdig mall för daglig tillsyn av truckar, och en demo som börjar med en kort film.",
    items: [
      "Bland driftronderna finns nu mallen Daglig tillsyn – truck. Föraren bekräftar sitt tillstånd, går igenom trucken och svarar på om den är säker att använda. Svarar föraren Nej, visas en uppmaning att ställa av trucken, och bristen kan bli en arbetsorder. Punkterna går att anpassa under Skapa formulär.",
      "Demon börjar med en kort film som visar hur Workflow fungerar. Sedan väljer du om du vill ha guidning, och vilken roll du vill prova.",
      "I listor med status, till exempel under Inlägg, står datumen nu i en rak linje under varandra.",
    ],
    highlights: [
      "Mall för daglig tillsyn av truckar",
      "Demon börjar med en kort film",
    ],
  },
  {
    version: "0.93.0",
    date: "2026-11-29",
    summary: "Ta bort många inlägg på en gång, och lägg en film i ett inlägg.",
    items: [
      "Under Inlägg har varje rad en kryssruta, och Markera alla finns överst i listan. Tryck Ta bort markerade för att ta bort många utkast samtidigt. Publicerade inlägg ligger kvar.",
      "Ett inlägg kan ha en film i stället för en bild. Välj en av företagets filmer under Filmer eller ladda upp en mp4. Filmen blir en reel på Instagram och Facebook och en video på LinkedIn, och du godkänner, publicerar eller schemalägger som vanligt.",
    ],
    highlights: [
      "Ta bort många inlägg på en gång",
      "Film i inlägg som reel och video",
    ],
  },
  {
    version: "0.92.0",
    date: "2026-11-28",
    summary: "Mer kontroll över vem som ser vad, en logg som inte går att ändra i efterhand och stöd för fler verksamheter.",
    items: [
      "Admin kan ge supporten läsåtkomst i 1 timme, 24 timmar eller 7 dagar. Allt supporten läser syns för er, och åtkomsten kan återkallas när som helst. Under Användare finns också Granska behörigheter, med export.",
      "Loggarna är skyddade mot ändringar, och arbetsordrar, protokoll, avvikelser, underhållsplaner och maskiner har en Ändringshistorik. Hur länge loggarna sparas väljer ni själva: 1, 2, 5 eller 10 år.",
      "Det nya arbetsområdet Kommunal teknisk verksamhet passar VA, fjärrvärme, elnät och vattenkraft. En maskin kan skapas från en mall, till exempel pumpstation eller nätstation, och elformulären döljs när el inte är valt.",
      "Avvikelseloggen finns alltid, även utan egenkontrollprogram, med typer som Driftfel, Miljö och företagets egna. Maskiner kan få en kartnål, och en driftrond kan skrivas ut på papper.",
    ],
    highlights: [
      "Supportåtkomst bara med ert medgivande",
      "Ändringshistorik och skyddade loggar",
      "Stöd för VA, fjärrvärme, elnät och vattenkraft",
    ],
  },
  {
    version: "0.91.0",
    date: "2026-11-28",
    summary: "Brister från driftronden blir arbetsordrar direkt, och uppföljningen syns på rondens arbetsorder.",
    items: [
      "Hittar du en brist i driftronden väljer du Akut arbetsorder eller Planerad arbetsorder. Du väljer maskinen, som redan är vald när ronden gäller en maskin, och foto och kommentar följer med. Vid en akut brist får arbetsledare och admin ett meddelande direkt, även med e-post.",
      "Rondens arbetsorder visar Från ronden, med varje uppföljning och om den är öppen eller klar. Det du åtgärdade direkt räknas som klart och syns i maskinens Historik.",
      "En underhållsplan kan räkna nästa gång från när arbetet senast gjordes, som förut, eller följa ett fast schema.",
      "Trycker du Klart med punkter som inte är avbockade frågar Workflow först om du vill markera det som klart ändå.",
    ],
    highlights: [
      "Brister från ronden blir arbetsordrar",
      "Uppföljningen syns på rondens arbetsorder",
      "Fast schema eller räkna från senast utförda",
    ],
  },
  {
    version: "0.90.0",
    date: "2026-11-27",
    summary: "Använd företagets egen AI-nyckel och koppla din egen AI-app.",
    items: [
      "Nu kan företaget använda sin egen AI-nyckel från Azure eller OpenAI. Det slår du på under Inställningar › Arbetssätt › Workflow AI. Slutar nyckeln fungera pausas AI med ett besked tills den är rättad.",
      "Under Hjälp finns guiden Din egen AI-app, som visar hur du kopplar ChatGPT, Claude eller Copilot till Workflow.",
      "Under Användning ser du om en AI-körning ingår, drar krediter eller går på företagets nyckel.",
      "I telefonen får filmen hela höjden när du vrider telefonen. Underhållets Historik visar varje tillfälle i driftronden som en egen rad.",
    ],
    highlights: [
      "Företagets egen AI-nyckel",
      "Guiden Din egen AI-app",
    ],
  },
  {
    version: "0.89.0",
    date: "2026-11-27",
    summary: "Gör underhållet i driftronden och logga in med telefonen.",
    items: [
      "Underhåll kan nu göras i driftronden. Välj ronden under Var görs det på planen, så hamnar underhållet i rondens arbetsorder när det är dags, och teknikern bockar av punkterna och trycker på Klart.",
      "En plan kan ha en instruktion och en checklista. Under Underhåll visar rutan Planerat underhåll vad som är försenat och hur stor del som gjordes i tid, och varje maskin har fått fliken Historik.",
      "Har du godkänt inloggningen med Microsofts tvåsteg, till exempel i Microsoft Authenticator, behöver du inte skriva Workflows kod efteråt. Med Logga in med telefonen skannar du en QR-kod och godkänner med ansikte eller finger.",
      "I mörkt tema visas menyns ikoner nu i samma färg som texten.",
    ],
    highlights: [
      "Underhåll i driftronden",
      "Planerat underhåll och Historik per maskin",
      "Logga in med telefonen",
    ],
  },
  {
    version: "0.88.0",
    date: "2026-11-26",
    summary: "Låt fler bygga formulär, och spara företagets nycklar i en säker fil.",
    items: [
      "Nu kan du låta fler bygga formulär. Under Användare ger du behörigheten Bygga formulär till dem som ska skapa och ändra formulär, också med Skapa med AI.",
      "Under Inställningar › Kopplingar kan du exportera företagets nycklar till en lösenordsskyddad fil och läsa in dem igen. Filen öppnas i de flesta lösenordshanterare, och efter en inläsning ser du vilka nycklar som bör bytas.",
    ],
    highlights: [
      "Fler kan bygga formulär",
      "Exportera och läs in företagets nycklar",
    ],
  },
  {
    version: "0.87.0",
    date: "2026-11-26",
    summary: "Spara dokument på kunden och platsen, knappar som ser likadana ut överallt, och en tydligare QR-kod i mörkt tema.",
    items: [
      "Nu kan du spara dokument på kunden och vid varje plats, till exempel ritningar, intyg och avtal. Under Mer › Dokument hittar du alla på ett ställe. Varje fil virussöks innan den kan laddas ner.",
      "Knapparna ser likadana ut överallt: samma höjd, form och färg för samma sorts knapp. Val som Dag, Vecka och Månad eller Teamet och Jag har samma reglage som Mina och Alla, och pilarna bredvid I dag är lika höga som knappen.",
      "QR-koden för tvåstegsverifiering syns tydligt även i mörkt tema.",
    ],
    highlights: [
      "Dokument på kunden och platsen",
      "Samma knappar överallt",
    ],
  },
  {
    version: "0.86.0",
    date: "2026-11-25",
    summary: "Skapa formulär med Workflow AI, enklare tvåstegsinloggning med passkey, och en lugnare egenkontroll där texten och inställningarna har var sin plats.",
    items: [
      "I formulärbyggaren kan du be Workflow AI om ett formulär. Beskriv vad protokollet ska innehålla, eller bifoga en bild av ert eget protokoll, så får du ett förslag som du sparar som utkast. Vill du ändra något skriver du det i chatten. Du granskar och publicerar själv.",
      "Skapa med AI har fått en egen knapp högst upp i formulärbyggaren.",
      "Det är enklare att slå på tvåstegsverifiering. Du skannar en stor QR-kod med telefonen och skriver de sex siffrorna, så går Workflow vidare av sig själv. Vid inloggning kan du använda en passkey med ansikte eller finger i stället för koden.",
      "När du redigerar egenkontrollprogrammet ändrar du bara texten. Roller och kompetensbedömning sköts under Kompetenskort, och programmets uppgifter hittar du under Uppgifter i verktygsraden.",
      "Ett annat system kan med en egen API-nyckel ge Workflow ett uppdrag om ett inlägg. Workflow AI skriver utkastet, och det väntar under Schemalagt tills du godkänner det.",
      "Filmer till YouTube laddas upp i mindre delar och fortsätter där de var om nätet hackar.",
    ],
    highlights: [
      "Skapa formulär med Workflow AI",
      "Tvåsteg med QR-kod och passkey",
      "Egenkontrollen: texten för sig, inställningarna för sig",
    ],
  },
  {
    version: "0.85.0",
    date: "2026-11-24",
    summary: "Egenkontrollprogrammet har fått en ny uppbyggnad, en AI som ChatGPT eller Claude kan skapa formulär åt dig, och filmerna går att dela och söka i.",
    items: [
      "I Egenkontroll har Rollbeskrivningar, Kompetenskort, Organisation och ansvar och Inhyrd personal fått egna flikar. Du lägger upp rollerna och personerna en gång, och programmet hämtar dem därifrån.",
      "Under Organisation och ansvar bygger du organisationen med kort som du drar dit du vill och kopplar ihop. Ordna korten ställer upp dem prydligt.",
      "Kompetenskortet räknar fram nivån från antal års erfarenhet. Den som får justera nivån skriver en motivering.",
      "Välj Skapa formulär med extern AI och ladda ner paketet. Ge filerna till din AI tillsammans med din beskrivning eller ditt dokument, och importera sedan formuläret som AI:n skapar. Det blir ett utkast som du granskar och publicerar.",
      "På sidan Filmer kan du söka efter ett ord. Workflow letar i filmernas namn och i det som sägs i filmerna, och ett klick på en träff spelar filmen därifrån. Varje film har också en egen länk som du delar med knappen Dela.",
      "Du kan importera en formulärfil som har exporterats från en nyare version av Workflow. Inställningar som din version inte känner till tas bort, och du får se vilka.",
      "Stora filmer laddas upp stabilare och fortsätter där de var om nätet hackar.",
      "Agenterna följer företagets val för vad som får skickas till AI. När en agent vill ändra något väntar ändringen under Körhistorik tills du väljer Godkänn.",
      "Ägarens roll kan bara ändras av ägaren. Är tvåstegsverifiering påslagen frågar Workflow efter koden också när du loggar in med Google eller Microsoft.",
    ],
  },
  {
    version: "0.84.1",
    date: "2026-11-24",
    summary: "Agenterna förstår dig bättre i samtalet.",
    items: [
      "Svarar du E-post när Workflow frågar hur du vill få resultatet, bekräftas det bara. Tidigare lades ordet till i det agenten ska göra.",
      "Du kan skriva klockan sju eller klockan fjorton med bokstäver, så förstår Workflow tiden.",
      "Texterna i hjälpen följer de nya filmerna.",
    ],
  },
  {
    version: "0.84.0",
    date: "2026-11-24",
    summary: "Agenter görs nu i ett samtal: du skriver vad agenten ska göra, och Workflow fyller i resten.",
    items: [
      "Under Agenter ligger dina uppdrag, exemplen och de inbyggda agenterna i en enda lista, med sök och filter som på andra sidor.",
      "I ett uppdrag skriver du till agenten som i Workflow AI. Workflow fyller i korten Vad, När, Underlag, Resultat och Till vem, och frågar bara om det som saknas.",
      "Resultatet kan gå till kollegor eller alla administratörer, och agenten kan köras varannan vecka, sista dagen i månaden, flera gånger om dagen eller ett visst datum.",
      "De inbyggda agenterna kan anpassas för företaget med en egen instruktion, och Återställ till original tar tillbaka Workflows version.",
    ],
    highlights: [
      "Skriv till agenten, så fyller Workflow i uppdraget.",
      "Fler mottagare och friare schema.",
      "Inbyggda agenter går att anpassa.",
    ],
  },
  {
    version: "0.83.0",
    date: "2026-11-23",
    summary: "Appen känns mer som telefonens och surfplattans egna appar, och Workflow AI är enklare att använda i mobilen.",
    items: [
      "I telefonen följer appen telefonens egna vanor: på iPhone som Apples appar och på Android som Googles. Knappar, tillbaka och sidbyten känns som du är van vid.",
      "På surfplattan fyller appen hela skärmen. Menyn står till vänster, och när plattan ligger ner ser du listan och det du har öppnat bredvid varandra.",
      "Workflow AI fyller hela skärmen i telefonen, och texten är lika stor som i resten av appen. Förslagen på frågor ligger på en rad ovanför fältet, och du sveper i sidled för att se fler.",
    ],
    highlights: [
      "Appen följer iPhones och Androids egna vanor.",
      "Lista och innehåll bredvid varandra på surfplattan.",
      "Workflow AI enklare att använda i mobilen.",
    ],
  },
  {
    version: "0.82.0",
    date: "2026-11-22",
    summary: "Sökningen visar bara det du letar efter, Nyheter fungerar som de andra sidorna, och filmerna går att spola med piltangenterna.",
    items: [
      "Sökrutan visar bara träffarna, utan filterbrickor och ikoner. Filtren som kund: och status: fungerar fortfarande när du skriver dem.",
      "Under Nyheter ser du först listan med Publicerade och Utkast. Ny nyhet och Redigera öppnar ett eget formulär.",
      "Agenter, Inlägg, Filmer och Användning ser ut och fungerar som resten av Workflow.",
      "I filmerna på webbplatsen hoppar du 10 sekunder med knapparna under filmen eller med piltangenterna.",
    ],
    highlights: [
      "Sökrutan visar bara träffarna.",
      "Nyheter med lista och eget formulär, som de andra sidorna.",
      "Spola filmerna 10 sekunder med piltangenterna.",
    ],
  },
  {
    version: "0.81.0",
    date: "2026-11-22",
    summary: "Telefonen känns lugnare: sidan står still bakom menyerna, och Workflow AI har fått ett enklare utseende.",
    items: [
      "När du öppnar Ny, Mer eller en annan meny i telefonen står sidan bakom still. Du skrollar bara i menyn.",
      "I Workflow AI står svaren som vanlig text, utan rutor. Längst upp finns bara ⋯ och stäng, och under ⋯ hittar du konversationerna och inställningarna.",
      "Manuellt och Auto väljer du nu vid mikrofonen. Där finns också Agent, där du beskriver ett uppdrag med egna ord och kontrollerar det under Agenter innan det sparas.",
    ],
    highlights: [
      "Sidan står still bakom menyerna i telefonen.",
      "Workflow AI med svar utan rutor och ett enklare huvud.",
      "Välj Manuellt, Auto eller Agent vid mikrofonen.",
    ],
  },
  {
    version: "0.80.0",
    date: "2026-11-22",
    summary: "Arbetsordern visar samma procent överallt, utgångna offerter syns, och demon går att prova med Workflow AI.",
    items: [
      "I arbetsordern visar huvudet och rutan Färdigställ samma procent. Arbetsordern blir 100 % när du färdigställer den.",
      "Ett offertutkast vars Giltig till har passerat visas nu som Utgången. Ändra Giltig till om du vill skicka offerten ändå.",
      "Under Tid jämför Min vecka med vardagarna hittills i veckan. På måndag morgon saknas alltså inte hela veckans timmar.",
      "I demon svarar Workflow AI med exempelsvar på vanliga frågor, och du ser Manuellt och Auto som i appen.",
    ],
    highlights: [
      "Arbetsordern visar samma procent i huvudet och i rutan Färdigställ.",
      "Ett offertutkast som har passerat Giltig till visas som Utgången.",
      "I demon svarar Workflow AI med exempelsvar.",
    ],
  },
  {
    version: "0.79.0",
    date: "2026-11-21",
    summary: "Workflow AI kan nu göra saker åt dig, både direkt och som agenter på schema, och förslag och tips kommer i chatten.",
    items: [
      "Workflow AI har två lägen ovanför skrivfältet. I Manuellt föreslår den och du väljer Använd. I Auto gör den uppgiften direkt, och du får en länk och kan ångra.",
      "Under Mer finns Agenter. Där skapar du uppdrag som Workflow AI gör åt dig på schema eller när något händer, och rapporterna kommer som PDF i företagets utseende.",
      "I chatten kan du bifoga en bild, till exempel ett foto av en märkskylt, eller prata in ett meddelande. Du kan också fråga hur något görs i Workflow.",
      "Under Mer finns Nyheter, där företagets admin skriver nyheter till alla i företaget.",
    ],
  },
  {
    version: "0.78.0",
    date: "2026-11-21",
    summary: "Vanliga frågor till Workflow AI ingår nu i abonnemanget, och företaget kan välja att AI bara används inom EU.",
    items: [
      "Vanliga frågor och förslag i Workflow AI ingår i abonnemanget, inom en kvot per vecka. Under Inställningar › Arbetssätt › Workflow AI › Användning ser du hur mycket som är använt.",
      "Företagets admin kan välja att Workflow AI bara används inom EU. Slår ni på Workflow AI för första gången är EU förvalt.",
      "Vill ni använda en egen AI-app, till exempel ChatGPT eller Claude, slår admin på Tillåt egna AI-appar under Kopplingar. Under Mina inställningar › Anslutna appar ser du de appar du har godkänt.",
    ],
  },
  {
    version: "0.77.0",
    date: "2026-11-21",
    summary: "Inlägg, webbsida och filmer har fått en egen sida under Mer, och Tavlor säger om tavlan går att läsa på din skärm.",
    items: [
      "Inlägg, Min webbsida och Filmer finns under Mer › Webb och inlägg. Under Filmer publicerar eller schemalägger du filmer på företagets YouTube-kanal.",
      "Tavlor säger om tavlan går att läsa på den skärm och det avstånd du har valt. Förhandsgranska visar det för varje skärm.",
      "När du loggar ut avslutas inloggningen också på servern, och ett lösenord som är för vanligt godtas inte.",
      "När du klickar på en driftronds namn öppnas ronden med dagens tillfälle.",
    ],
  },
  {
    version: "0.76.0",
    date: "2026-11-21",
    summary: "Filmerna spelas i en stor ruta med Nästa film, och Tavlor förklarar skillnaden mellan fasta skärmar och delade länkar.",
    items: [
      "När du spelar en film öppnas den i en stor ruta över sidan. Under filmen tar Nästa film dig vidare i serien.",
      "Under Fasta skärmar och Delade länkar förklarar en ruta skillnaden och hur de skyddas. Skannar du en skärms QR-kod utan att vara inloggad kommer du efter inloggningen direkt till Koppla skärm.",
      "I en egen installation nämner Workflow inte längre krediter eller Cloud-abonnemang.",
      "På offerter, fakturaunderlag och fakturor med ROT står det kort: Preliminärt avdrag. Skatteverket avgör.",
    ],
  },
  {
    version: "0.75.0",
    date: "2026-11-20",
    summary: "Protokollen i arbetsordern är lättare att känna igen, riskbedömningen frågar inte i onödan och inbjudningarna ger tydligare besked.",
    items: [
      "Under Uppgifter i arbetsordern visas varje protokoll med formulärets namn. Platsen står direkt under namnet.",
      "En bekräftad riskbedömning är redan sparad. I telefonen frågar Avbryt och Bakåt därför inte längre om ändringarna ska kastas.",
      "En inbjudningslänk som redan har använts säger det och visar vägen till inloggningen.",
    ],
  },
  {
    version: "0.74.0",
    date: "2026-11-20",
    summary: "Funktionssidorna och startsidan kan visa en film, och sökningen visar träffarna tydligare.",
    items: [
      "Funktionssidorna och startsidan kan visa en film. Klicka på spelknappen mitt på bilden så spelas filmen där bilden var.",
      "Sök visar varje träff med sin ikon och en rad om vad det är, och de ord du sökt på står i fetstil.",
    ],
  },
  {
    version: "0.73.0",
    date: "2026-11-19",
    summary: "Tavlorna visar trender, har nya kort och gör texten större ju längre bort skärmen sitter.",
    items: [
      "Välj Avstånd för tavlan: Nära för en whiteboard, Mellan för ett mötesrum och Långt för en produktionshall. Längre avstånd ger större text på korten.",
      "Nyckeltal visar en trend med en liten kurva och ändringen mot förra perioden. Det nya kortet Trend visar mått över tid mot ert eget mål.",
      "Nya kort visar dagens bokningar, maskinernas läge och larm, underhållsjobb och felanmälningar.",
      "Korttyperna ligger i en rad med ikoner överst. Klicka på en eller dra den till rätt plats på tavlan.",
    ],
  },
  {
    version: "0.72.0",
    date: "2026-11-19",
    summary: "Tavlorna har fått tio färdiga exempel, bättre redigering av varje kort och ser bra ut på alla skärmstorlekar.",
    items: [
      "Under Ny tavla finns tio exempeltavlor, till exempel Veckans arbete, Ekonomi i månaden och Skärm i verkstaden.",
      "Varje kort kan få period, jämförelse med förra perioden, mål, enhet och färg.",
      "Text, tal och diagram växer med skärmen, från en surfplatta till en stor tv.",
      "Nya mått: nya avvikelser, ronder som inte gjordes, godkända offerter, fakturerat, förfallna fakturor och nya kunder.",
    ],
  },
  {
    version: "0.71.0",
    date: "2026-11-19",
    summary: "Nu kan ni bygga tavlor med nyckeltal och visa dem på en skärm, och arbetsordern kan skapa inköp direkt.",
    items: [
      "Tavlor är nytt: samla nyckeltal, diagram, tabeller, text och bilder på en tavla och publicera den när den är klar.",
      "En tavla kan visas i helskärm med Presentera, på en fast skärm i till exempel verkstaden eller via en delad länk med slutdatum och kod.",
      "Arbetsordern har knappen Skapa inköp, som gör ett inköp av materialraderna.",
    ],
  },
  {
    version: "0.70.0",
    date: "2026-11-18",
    summary: "Workflow känns mer som en app i telefonen, med ett tydligt toppfält och val som öppnas nedifrån.",
    items: [
      "I telefonen har listor och sidor rundade grupper, ett tydligt toppfält och knappen Ny som öppnas nedifrån. Spara står uppe till höger.",
      "Filter i listorna öppnas nedifrån, och Fakturor och Fakturaunderlag har sökfält direkt.",
      "Tiden som går visas på jobbet med en klocka och en Stoppa-knapp.",
    ],
  },
  {
    version: "0.69.0",
    date: "2026-11-18",
    summary: "Funktionssidorna har fått fler bilder och exempel, och startsidan fungerar bättre i mobilen.",
    items: [
      "Varje funktionssida visar bilder och PDF-exempel, och bilderna går att förstora.",
      "På surfplattan ligger pilarna och Workflow AI till höger, som på datorn.",
    ],
  },
  {
    version: "0.68.0",
    date: "2026-11-16",
    summary: "Startsidan visar hur du kommer igång, och demon passar bättre i mobilen.",
    items: [
      "I mobilen börjar demon med rundturen, och du kan se ett larm bli en arbetsorder direkt i telefonen.",
      "Skriv {version} i ett inlägg så står den senaste versionen där när inlägget publiceras.",
      "En ny Community-installation öppnar guiden Ställ in Workflow vid första inloggningen.",
    ],
  },
  {
    version: "0.67.0",
    date: "2026-11-16",
    summary: "Inlägg kan ha flera bilder och en egen text för Instagram, och du ser hur publiceringen går.",
    items: [
      "Ett inlägg kan ha en egen text för Instagram och flera bilder som visas som ett bildspel.",
      "Du ser hur långt publiceringen har kommit och kan avbryta den.",
      "Du kan markera att ett inlägg innehåller AI-genererad bild eller AI-genererat ljud.",
    ],
  },
  {
    version: "0.66.0",
    date: "2026-11-16",
    summary: "Du loggas inte längre ut när Workflow uppdateras, och Rapportera fel eller förslag är lättare att hitta.",
    items: [
      "Du loggas inte längre ut när Workflow startar om efter en uppdatering.",
      "Rapportera fel eller förslag syns tydligare i sidfoten och på inloggningssidan.",
      "Rondprotokoll får läsbara nummer, och långa företagsnamn får plats i PDF:ernas sidhuvud och sidfot.",
    ],
  },
  {
    version: "0.65.0",
    date: "2026-11-15",
    summary: "Knapparna står på samma plats på alla sidor, och installationen av Community är tydligare.",
    items: [
      "Sidans knappar för att skapa något nytt står alltid uppe till höger. Knapparna för det du har öppet står vid det.",
      "Installationen av Community visar kommandot för både Windows och Linux eller macOS, och guiden är tydligare.",
    ],
  },
  {
    version: "0.64.0",
    date: "2026-11-14",
    summary: "Texterna i hela Workflow är lättare att läsa, och korten under Kopplingar står i linje.",
    items: [
      "Texterna i hela appen och i demon är genomgångna: kortare meningar, rätt ordföljd och samma ord för samma sak överallt.",
      "Vad en användare får göra heter Behörigheter överallt, och ett meddelande säger tydligt vem som får göra något.",
      "När kort står bredvid varandra ligger Spara och Mer på samma höjd längst ner.",
    ],
  },
  {
    version: "0.63.0",
    date: "2026-11-14",
    summary: "Offert, inköp och faktura ser ut som arbetsordern, och Workflow Community går att installera gratis.",
    items: [
      "Offerter, inköp och fakturaunderlag ser ut som arbetsordern: Grunduppgifter först, knapparna uppe till höger och det som används sällan under Mer.",
      "Ny offert, Nytt inköp och Nytt fakturaunderlag öppnas direkt och sparas som utkast när du börjar skriva.",
      "Workflow Community finns att ladda ner och installera gratis på egen server.",
    ],
  },
  {
    version: "0.62.0",
    date: "2026-11-13",
    summary: "Serier av inlägg, fler mallar och ett sätt att rapportera fel.",
    items: [
      "Med Ny serie skriver du flera inlägg på en gång, till exempel tolv för en månad. Tiderna läggs efter publiceringsrytmen.",
      "Inlägg har mallarna Vit, Blå och Svart, och företagets logga kan läggas in för mörk och ljus bakgrund.",
      "Med Rapportera fel eller förslag kan du och dina kunder skicka in fel och idéer direkt.",
    ],
  },
  {
    version: "0.61.0",
    date: "2026-11-13",
    summary: "Verktyg heter nu Mer och samlar verktygen på en egen sida.",
    items: [
      "Verktyg heter nu Mer och öppnar en sida med Rapportarkiv, Egenkontroll, Instrument och de andra verktygen.",
    ],
  },
  {
    version: "0.60.0",
    date: "2026-11-13",
    summary: "Inlägg kan gå ut som story, och varje maskinkälla har ett eget kort.",
    items: [
      "Med Även som story går inläggets bild också ut som story på Facebook och Instagram. En story visas i 24 timmar.",
      "Under Maskiner har varje källa ett eget kort, och Fånga prov och Prov ligger bland kortets andra knappar.",
    ],
  },
  {
    version: "0.59.0",
    date: "2026-11-12",
    summary: "Enklare schemaläggning och fler inläggsmallar med hashtaggar.",
    items: [
      "När du schemalägger väljer du dag och tid med ett tryck, och Workflow föreslår nästa lediga tid i publiceringsrytmen.",
      "Med I tur och ordning schemalägger du flera utkast på en gång, vart och ett på sin egen tid.",
      "Inlägg har åtta nya mallar och ett eget fält för hashtaggar.",
    ],
  },
  {
    version: "0.58.0",
    date: "2026-11-12",
    summary: "Schemalägg inlägg och webbsidor, publicera på LinkedIn och redigera webbplatsen som den ser ut.",
    items: [
      "Du kan schemalägga inlägg och sidor till en viss dag och tid. Under Schemalagt ser du vad som väntar och kan flytta eller avbryta.",
      "LinkedIn kan kopplas under Kopplingar och väljas som kanal i Inlägg, bredvid Facebook och Instagram.",
      "Min webbsida visar sidorna med webbplatsens egna typsnitt, färger och layout.",
      "Det finns en ny integritetspolicy. Du bekräftar den en gång vid nästa inloggning.",
    ],
  },
  {
    version: "0.57.0",
    date: "2026-11-11",
    summary: "Anslutna webbplatser kan hantera sidtitlar och beskrivningar för sökmotorer.",
    items: [
      "Anslutna webbplatser kan hantera sidtitlar, beskrivningar och delningsbilder för varje sida. Du kan också förhandsgranska hur en sida visas i sökresultat.",
      "Förhandsvisningen hämtar innehåll från webbplatsen först när du trycker på Visa förhandsvisning.",
    ],
  },
  {
    version: "0.56.0",
    date: "2026-11-10",
    summary: "Skriv inlägg till företagets Facebook och Instagram direkt i Workflow.",
    items: [
      "Skriv texten, välj en mall och se hur inlägget blir innan du trycker Publicera. Bilden görs med företagets färg och logotyp.",
      "När du publicerar en sida i Min webbsida kan delar av den bli ett utkast till inlägg.",
      "Community-utgåvan har nu även Fakturor.",
    ],
  },
  {
    version: "0.55.0",
    date: "2026-11-10",
    summary: "Redigera företagets WordPress-webbplats direkt i Workflow.",
    items: [
      "Med Min webbsida ansluter du företagets WordPress-webbplats och redigerar dess sidor i Workflow.",
      "Ändringar sparas först som utkast och publiceras när du trycker Publicera. Sidan säkerhetskopieras innan den skrivs över, så att du kan återställa den.",
    ],
  },
  {
    version: "0.54.1",
    date: "2026-11-09",
    summary: "Tydligare apparater i PLC-simulatorn och en givartestare för analoga ingångar.",
    items: [
      "Ny signalkälla för 4–20 mA och en givartestare för spänning och ström, med ett exempel.",
      "Apparaterna är tydligare, och signalkällorna visar ärvärdet stort med börvärdet bredvid.",
    ],
  },
  {
    version: "0.53.0",
    date: "2026-11-09",
    summary: "PLC-simulatorns apparater är nu riktiga bilder, och det finns nödstopp och nödstoppsrelä.",
    items: [
      "Apparaterna i PLC-simulatorn är nya bilder sedda rakt framifrån. Alla rör sig eller lyser när du använder dem.",
      "Nytt nödstopp med två kanaler och nytt nödstoppsrelä med återställning, med ett exempel.",
    ],
  },
  {
    version: "0.52.0",
    date: "2026-11-09",
    summary: "Nya konton börjar direkt med serverlagring.",
    items: [
      "Ett nytt konto börjar direkt med serverlagring, utan något att installera.",
    ],
  },
  {
    version: "0.51.0",
    date: "2026-11-07",
    summary: "Tilldela larm, säkrare riskbedömning och ljud i PLC-simulatorn.",
    items: [
      "Larm och felanmälningar har en Tilldela-knapp.",
      "En ny risk står som Inte bedömd tills någon väljer nivå.",
      "Kontroller utan svar står som Ej ifyllt, och svaret Nej räknas som brist.",
    ],
  },
  {
    version: "0.50.0",
    date: "2026-11-06",
    summary: "Prova faktura och PDF i demon, och ett maskinlarm kräver riskbedömning innan tiden startar.",
    items: [
      "I demon kan du skapa en demofaktura och ta ut en PDF av en kontroll.",
      "Ett maskinlarm kräver riskbedömning innan tiden startar, och larmet visas överst.",
    ],
  },
  {
    version: "0.49.1",
    date: "2026-11-06",
    summary: "Nya villkor som beskriver fakturor, maskinlarm och kopplingar.",
    items: [
      "Villkoren beskriver nu fakturor, maskinlarm och kopplingar. Du godkänner dem på nytt vid nästa inloggning.",
    ],
  },
  {
    version: "0.49.0",
    date: "2026-11-05",
    summary: "Det går snabbare att skapa och skicka fakturor, och klockan visar när något nytt har hänt.",
    items: [
      "Skapa en faktura från början eller en proformafaktura, och öppna fakturaunderlaget direkt från arbetsordern.",
      "Klockan rör sig när något nytt kommer, och larm från maskiner visar om en arbetsorder skapades.",
    ],
  },
  {
    version: "0.48.1",
    date: "2026-11-05",
    summary: "Det är enklare att hitta i demon.",
    items: [
      "Demon startar med tre knappar: Workflow, PLC-simulatorn och Operatörsterminalen.",
    ],
  },
  {
    version: "0.48.0",
    date: "2026-11-05",
    summary: "En ny PLC-simulator, PDF-texter som du ändrar direkt i sidan och fler yrkesprofiler.",
    items: [
      "PLC-simulatorn är nu ett eget program, med Ladder och ST sida vid sida.",
      "Du kan ändra texterna i PDF-dokumenten direkt i sidan.",
      "Fler yrkesprofiler med färdiga förval.",
    ],
  },
  {
    version: "0.47.0",
    date: "2026-11-04",
    summary: "Redigera PDF-mallarna: texter, vilka block som visas och i vilken ordning.",
    items: [
      "Under Installation finns PDF-mallar. För varje dokumenttyp ändrar du texterna och väljer vilka block som visas och i vilken ordning.",
      "Ändras ett förval i en ny version behåller block du har ändrat din text och märks Förvalet ändrades, så att du kan jämföra och välja.",
    ],
  },
  {
    version: "0.46.0",
    date: "2026-11-04",
    summary: "Ny grunddesign på PDF-dokumenten, en omgjord PLC-simulator och Kopplingar ordnade efter område.",
    items: [
      "Alla PDF-dokument har en lugnare design med större text och tydligare rubriker, och företagets logotyp eller namn står i sidhuvudet.",
      "Kopplingar är ordnade i fyra områden: Bokföring, Lön och export, Maskiner samt API och MCP.",
      "I PLC-simulatorn drar du ledningar från plint till plint, och du kan växla mellan Ladder och ST utan att förlora något.",
    ],
  },
  {
    version: "0.45.0",
    date: "2026-11-03",
    summary: "Fler yrkesprofiler och förbättrade kunddokument.",
    items: [
      "Nya yrkesprofiler: Solcellsmontör, Driftelektriker och Underhållselektriker.",
      "Fakturaunderlaget visar kundens kontaktperson och adress, som offerten.",
    ],
  },
  {
    version: "0.44.0",
    date: "2026-11-03",
    summary: "PDF-dokumenten har samma utseende och sidfot överallt, med företagets färger och logotyp.",
    items: [
      "Protokoll, arbetsorderrapporter, projektrapporter och avvikelselistor får företagets färger, logotyp och avsändarruta.",
      "Alla rapporter har samma sidfot, och ett dokument som inte är färdigt märks EJ FÄRDIGSTÄLLT.",
    ],
  },
  {
    version: "0.43.0",
    date: "2026-11-03",
    summary: "PLC-simulatorn har fått nivån Grundläggande, med rityta, program i ST och ett PID-fönster.",
    items: [
      "Dra apparater till ritytan och koppla ledningar mellan plintarna. Du ser direkt vad som får spänning, och en kortslutning förklaras med ord.",
      "Programmet skrivs i strukturerad text (ST), och fel visas på svenska med rad och kolumn.",
      "PID-fönstret visar en regulator på en simulerad ugn, tilluft eller värmekrets.",
    ],
  },
  {
    version: "0.42.0",
    date: "2026-11-03",
    summary: "Tillbaka och Framåt fungerar överallt, och alla sidor har samma överdel.",
    items: [
      "Tillbaka fungerar så fort du har besökt en sida tidigare i Workflow. Framåt fungerar när du har gått tillbaka.",
      "Alla sidor har samma överdel, med rubrik, flikar och knappar på samma plats.",
      "Översikten visar det viktigaste först på varje flik.",
    ],
  },
  {
    version: "0.41.0",
    date: "2026-11-02",
    summary: "Hela maskinträdet på ett ställe, drifttimmar från maskinen och möjlighet att hoppa över riskbedömning med ett skäl.",
    items: [
      "Under Underhåll står platser, maskiner och delar i ett träd. Du kan dra en maskin eller en del till en ny plats.",
      "Drifttimmar kan hämtas från en signal i maskinen.",
      "I en arbetsorder kan riskbedömningen hoppas över som undantag, med ett skäl. Företaget kan stänga av möjligheten under Arbetssätt.",
    ],
  },
  {
    version: "0.40.0",
    date: "2026-11-02",
    summary: "Workflow AI som chatt, enklare planering, ny översikt och möjlighet att stänga av moduler.",
    items: [
      "Workflow AI öppnas med en rund knapp och ser ut som en chatt.",
      "Arbetsordern och Teamet har en Boka-knapp, och listan Att boka visar jobb som har datum men saknar bokning.",
      "Kapacitet räknas likadant överallt, och frånvaro och helgdagar dras av.",
      "Företagets administratör kan stänga av delar som inte används, och de försvinner för alla i företaget.",
    ],
  },
  {
    version: "0.38.0",
    date: "2026-11-02",
    summary: "Underhåll med platser och utrustning, förråd med egna nummer, bättre kalkylatorer och personlig kalenderlänk.",
    items: [
      "Underhåll har två träd: Platser och Utrustning.",
      "Förrådet har förråd, hyllor och fack med saldo per plats.",
      "Kalkylatorerna räknar med företagets egna kabeltyper, parallella ledare och säkringskurvor.",
      "Med en personlig kalenderlänk syns dina bokningar i din egen kalender.",
    ],
  },
  {
    version: "0.37.0",
    date: "2026-11-02",
    summary: "Yrkesprofiler, kommentarer, bättre notiser och tydligare regler för tid.",
    items: [
      "Den som loggar in första gången får meny och startsida som passar arbetet, till exempel som elektriker eller underhållstekniker. En profil ger aldrig fler rättigheter.",
      "Du kan kommentera arbetsordrar, projekt och avvikelser och nämna kollegor med @namn.",
      "Notiserna har flikarna Till mig och Teamet, och upprepade påminnelser blir en rad per dag.",
      "Om du loggas ut mitt i arbetet kan du logga in i en ny flik, och det du skrivit ligger kvar.",
    ],
  },
  {
    version: "0.36.0",
    date: "2026-11-01",
    summary: "Ny meny som följer arbetet, med egna flikar för Planering och Tid.",
    items: [
      "Menyn följer arbetet: Översikt och Planering först, sedan arbetet, kunder och affär, och sist företaget.",
      "Planering har Kalender, Tidplan och Kapacitet, som visar bokade timmar mot arbetstid per person och vecka.",
      "Tid har flikarna Min tid, Teamet och Lön och export. Under Teamet godkänner du tid och skickar påminnelser.",
    ],
  },
  {
    version: "0.35.0",
    date: "2026-11-01",
    summary: "Listorna har samma filterrad, och rapporterna visar rätt priser.",
    items: [
      "Offerter, Inköp, Fakturaunderlag, Driftronder, Förråd och Avvikelser har samma filterrad, och dina val kommer ihåg.",
      "Arbetsorderrapporten med Visa priser räknar med rapporterad tid gånger företagets timpris.",
      "Du får en notis när någon bokar dig eller flyttar din bokning, och när din månads tid godkänns eller skickas tillbaka.",
      "Frånkopplingstid räknas nu med rätt spänningsfaktor. Tidigare blev resultatet något för gynnsamt.",
    ],
  },
  {
    version: "0.34.0",
    date: "2026-10-31",
    summary: "Underhåll med maskinträd, förråd och återkommande underhåll, och felanmälan från operatörer.",
    items: [
      "Under Underhåll finns ett träd för företagets och kundernas maskiner, med bilder, reservdelar, händelser och kostnad per maskin.",
      "Återkommande underhåll: en plan per maskindel ger en arbetsorder för varje tillfälle, ett år framåt.",
      "Operatörer har en egen sida där de väljer maskin, orsak och allvarlighetsgrad och skickar en felanmälan.",
      "Förrådet har platser, även servicebilar, och ett uttag till en arbetsorder blir en materialrad.",
    ],
  },
  {
    version: "0.32.0",
    date: "2026-10-30",
    summary: "Tiden godkänns per månad och blir löneunderlag, och avvikelser har en egen sida.",
    items: [
      "Var och en skickar in sin månad, och arbetsledaren godkänner den per person.",
      "Löneunderlag kan tas ut som PDF eller CSV och exporteras till lönesystemet.",
      "Avvikelser har en egen sida, där du rapporterar elinstallation, riskobservation, tillbud och olycksfall med foton.",
    ],
  },
  {
    version: "0.31.0",
    date: "2026-10-29",
    summary: "Översikten hänger ihop på alla flikar, frånvaro kan anmälas och tid rapporteras med valfri tidstyp.",
    items: [
      "Teamet visar vem som gör vad just nu, vad som kräver åtgärd och vem som saknar tidrapport.",
      "Du anmäler sjukdom, VAB, semester och annan frånvaro, och Teamet visar vilka jobb som påverkas.",
      "Företaget bestämmer sina egna tidstyper, till exempel övertid, restid och jour, med egen lönekod.",
    ],
  },
  {
    version: "0.30.0",
    date: "2026-10-29",
    summary: "Översiktens Jag visar din dag tydligare, med tidslinje och snabbare väg till tiden.",
    items: [
      "Jag hälsar dig med dagens läge: vad som är förfallet, vad du ska börja med och vad som väntar.",
      "Dagens tidslinje visar den dag du väljer i kalendern.",
      "Tid visar var du senast rapporterade, och Fortsätt startar tiden igen.",
    ],
  },
  {
    version: "0.29.0",
    date: "2026-10-28",
    summary: "En ny Översikt med flikarna Jag, Teamet, Ekonomi och Kunder, anpassad efter vad du får se.",
    items: [
      "Jag visar vad du ska göra nu, förfallet arbete, dina avvikelser och tiden som går.",
      "Teamet visar belastning per person och projektläget, och Ekonomi visar ofakturerad tid och offertuppföljning.",
      "Varje siffra öppnar listan den räknar.",
    ],
  },
  {
    version: "0.28.0",
    date: "2026-10-28",
    summary: "Statistiken räknar arbetsordrar, uppgifter och ronder för sig, och företaget kan sätta egna mål.",
    items: [
      "Statistiken visar arbetsordrar, uppgifter och rondtillfällen var för sig.",
      "Företaget sätter egna mål under Arbetssätt › Mål.",
      "Ett rondtillfälle som inte blir gjort kan markeras Ej utfört, med en anledning.",
    ],
  },
  {
    version: "0.27.0",
    date: "2026-10-28",
    summary: "Nyckeltalen öppnar rätt lista, och Hem får nya valbara rutor.",
    items: [
      "Ett klick på ett nyckeltal i översikten öppnar listan med rätt filter, och siffran stämmer med listan.",
      "Hem i appen kan få rutorna Gör detta nu, Förfallet och Mina avvikelser.",
      "Administratören kan ge rätten Teamet utan att personen blir administratör.",
    ],
  },
  {
    version: "0.26.0",
    date: "2026-10-28",
    summary: "Driftronder kan planeras med klockslag i en tydligare kalender.",
    items: [
      "Schemat för en driftrond visas i klartext, med veckodagar som knappar och en kalender där ronderna är markerade.",
      "En rond kan få ett klockslag och en beräknad tid. Den syns i Planering och räknas in i den ansvariges belastning.",
    ],
  },
  {
    version: "0.25.0",
    date: "2026-10-27",
    summary: "Uppgifter kan påbörjas som utkast, och en arbetsorder kan samla en hel driftrond.",
    items: [
      "En uppgift kan sparas som utkast innan den har en arbetsorder.",
      "En arbetsorder kan avse en driftrond under en period. Varje rond som startas blir ett nytt tillfälle i samma arbetsorder.",
      "Före varje rondtillfälle görs en kort säkerhetsavstämning mot arbetsorderns riskbedömning.",
    ],
  },
  {
    version: "0.24.0",
    date: "2026-10-27",
    summary: "Arbetsordern samlar allt arbete, och det är enklare att hitta tillbaka.",
    items: [
      "Varje uppgift ligger i en arbetsorder, och kund och projekt följer med.",
      "Tid rapporteras på en arbetsorder eller ett projekt, med timer eller i efterhand.",
      "En arbetsorder med färdiga eller signerade protokoll kan inte tas bort, bara avslutas.",
      "Hemskärmen och flikraden på telefonen går att ordna genom att dra.",
    ],
  },
  {
    version: "0.23.0",
    date: "2026-10-26",
    summary: "Företagets admin väljer AI-profil, och chattens svar visas medan de skrivs.",
    items: [
      "Under Workflow AI väljer företagets admin vilken AI-profil företaget använder.",
      "Chattens svar visas medan de skrivs i stället för när hela svaret är klart.",
      "Nycklar som läggs in i Workflow lagras krypterade, och varje företags nycklar skyddas separat.",
    ],
  },
  {
    version: "0.22.0",
    date: "2026-10-24",
    summary: "Företaget får egna platser, och maskiner kan kopplas till objekt.",
    items: [
      "Företagets egna platser, till exempel verkstad, lager och fordon, läggs upp under Företag › Platser och väljs i arbetsordern.",
      "Maskiner kan kopplas till ett objekt, och ett larm kan gå till objektets ansvarige och vidare till ersättaren.",
      "Under Mina inställningar kan du anpassa menyn separat för telefon och dator.",
    ],
  },
  {
    version: "0.21.0",
    date: "2026-10-24",
    summary: "Workflow känns mer som en app, med sidor som laddar snabbare utan att hoppa.",
    items: [
      "Telefonen visar alltid appvyn, och Jobb samlar arbetsordrar och uppgifter i en lista.",
      "Riskbedömningen ställer en fråga i taget på telefonen, och jobbets huvudknapp visar nästa steg.",
      "QR-etiketter skrivs ut från driftronden, även från telefonen.",
      "Sidorna laddar snabbare på telefonen och hoppar inte när innehållet kommer.",
    ],
  },
  {
    version: "0.20.0",
    date: "2026-10-20",
    summary: "Maskinlarm når rätt personer direkt, och i papperskorgen kan du hantera flera poster samtidigt.",
    items: [
      "Larm från maskiner syns i klockan med knappen Jag tar den. Den som trycker först blir ansvarig för arbetsordern.",
      "I kundernas papperskorg kan du markera flera poster och återställa eller ta bort dem tillsammans.",
    ],
  },
  {
    version: "0.19.0",
    date: "2026-10-20",
    summary: "Ett maskinlarm kan bli en arbetsorder, Workflow ser när något avviker och företaget kan kräva att AI bara används inom EU.",
    items: [
      "För varje maskinkälla väljer du om ett larm ska bli en arbetsorder direkt, vänta på godkännande eller inte skapa något.",
      "Maskinsidan visar förslag när ett larm fladdrar, när larmen har blivit tätare än vanligt eller när maskinen har tystnat.",
      "Företaget kan kräva att uppgifter bara bearbetas inom EU.",
    ],
  },
  {
    version: "0.18.0",
    date: "2026-10-19",
    summary: "Maskiner kan skicka larm och diagnoser till Workflow.",
    items: [
      "Under Kopplingar finns Maskiner. Där skapar du en källa, får en nyckel och ser vad källan har skickat.",
      "En maskin, en gateway eller en enkortsdator som Raspberry Pi kan skicka larm, driftläge och färdiga diagnoser.",
    ],
  },
  {
    version: "0.17.0",
    date: "2026-10-19",
    summary: "Artikelsökningen är snabbare, och nyckelsidan visar vad som fungerar.",
    items: [
      "Bilder och produktinfo hämtas först när de behövs, så att sökningen går snabbare.",
      "Tjänster och nycklar visar om en nyckel inte är inlagd, är inlagd men inte kontrollerad eller fungerar.",
    ],
  },
  {
    version: "0.16.0",
    date: "2026-10-19",
    summary: "Artikelsökningen är enklare att hålla ordning på, och Tjänster och nycklar är ordnade i grupper.",
    items: [
      "I artikelsökningen visas små produktbilder när de finns. Klicka för en större bild.",
      "Lägg till artiklar säger vilket inköp, vilken offert eller vilken arbetsorder raderna hamnar i.",
    ],
  },
  {
    version: "0.15.0",
    date: "2026-10-19",
    summary: "Mer pålitligt, med tydligare besked och knapparna på samma plats.",
    items: [
      "Spara, Avbryt och Tillbaka ligger på samma plats uppe till höger på redigeringssidorna.",
      "Pausa tid och Utgår frågar om korta tider i stället för att kasta dem, och egen överlappande tid räknas inte dubbelt.",
      "Ett protokoll skapas inte förrän du har skrivit något.",
    ],
  },
  {
    version: "0.14.0",
    date: "2026-10-18",
    summary: "Prisfiler läses in mot grossistens katalog, och nyckelsidan är tydligare.",
    items: [
      "En prisfil kopplas till grossistens egna artiklar, och rader som inte finns i katalogen läses inte in.",
      "Import visar hur många artiklar som är kopplade och berättar när en rad hoppades över.",
      "Tjänster och nycklar har ett eget kort för varje nyckel.",
    ],
  },
  {
    version: "0.13.0",
    date: "2026-10-17",
    summary: "Artikelsökningen kan söka i Solars produktkatalog och förstår teknisk skrivning.",
    items: [
      "Artikelsökningen söker även i Solars produktkatalog. Priset kommer alltid från era egna prisfiler.",
      "Samma produkt hos flera grossister visas med en rad per grossist, och en grossists pris flyttas aldrig till en annan.",
      "Sökningen förstår teknisk skrivning: 3G2,5 och 3x2,5 ger samma träff, liksom 10 A och 10A.",
    ],
  },
  {
    version: "0.12.1",
    date: "2026-10-17",
    summary: "Tydligare text och bättre kontrast i mörkt tema.",
    items: [
      "Brödtexten är lite fetare, och i temat Dark är den grå hjälptexten och den röda texten ljusare.",
    ],
  },
  {
    version: "0.12.0",
    date: "2026-10-16",
    summary: "Ett lugnare och bredare utseende, artiklar som läggs till som i en varukorg samt favoriter och listor.",
    items: [
      "Sidorna använder hela bredden på stora skärmar, och det finns två teman: Light och Dark.",
      "Du lägger till artiklar på offert, inköp, arbetsorder och fakturaunderlag som i en varukorg.",
      "Artikelsökningen har favoriter och artikellistor, och en hel lista kan läggas till på en gång.",
    ],
  },
  {
    version: "0.11.3",
    date: "2026-10-16",
    summary: "Varor från Solars katalog hittas på helt E-nummer och EAN.",
    items: [
      "Namn, tillverkare, status och lagersaldo från Solar visas när du söker på ett helt E-nummer eller EAN.",
    ],
  },
  {
    version: "0.11.2",
    date: "2026-10-16",
    summary: "Solars katalog går att söka i utan prisfil.",
    items: [
      "Skriv ett helt E-nummer eller EAN, så hämtas varan från Solars katalog även utan prisfil.",
    ],
  },
  {
    version: "0.11.1",
    date: "2026-10-16",
    summary: "Kundsidan börjar med alla delar hopfällda.",
    items: [
      "På kundsidan är Kontaktuppgifter, Projekt, Uppgifter, Offerter och Anläggningar hopfällda från början.",
    ],
  },
  {
    version: "0.11.0",
    date: "2026-10-16",
    summary: "Inköp samlar artiklar från flera grossister till offert, material och beställning.",
    items: [
      "Ett inköp samlar artiklar från en eller flera grossister, som en varukorg, och Till grossist skapar beställningsfilen.",
      "Du kan lägga inköpet i en offert som rader eller som en summa. Kunden ser aldrig leverantör eller inköpspris.",
      "Lägg som material lägger inköpets rader på en arbetsorder.",
      "Artiklar söker i era prisfiler på namn, artikelnummer, E-nummer, RSK och EAN och visar alla grossisters priser.",
    ],
  },
  {
    version: "0.10.0",
    date: "2026-10-16",
    summary: "Enklare anläggningar, prisfiler med grundpris, nettopris och rabattbrev, och adressförslag medan du skriver.",
    items: [
      "Anläggningar visas med trädet till vänster och det du väljer till höger.",
      "Grundprislista, nettoprislista och rabattbrev hanteras var för sig per grossist, och gällande pris är nettopriset när det finns.",
      "Adresser från Lantmäteriet föreslås medan du skriver gatuadressen på en plats eller en kund, och kartnålen följer med.",
    ],
  },
  {
    version: "0.9.0",
    date: "2026-10-15",
    summary: "Rabattbreven räknar ut ert pris, samma vara hittas hos alla grossister och kundens platser bläddras som mappar.",
    items: [
      "Rabattbrev läses in och ger ert nettopris, med grundpriset överstruket.",
      "Samma vara hos olika grossister visas som en produkt med ett pris per grossist.",
      "Kundens anläggningar visas som mappar: alla adresser, en adress med sina objekt och ett objekt.",
    ],
  },
  {
    version: "0.8.0",
    date: "2026-10-14",
    summary: "Tydligare och snabbare prisfiler, och Avbryt frågar innan något kastas.",
    items: [
      "Import har en ruta per grossist som visar vad som är inläst och tar emot nästa fil.",
      "En prisfil läses in 4–6 gånger snabbare, och förhandsvisningen visar de största prisändringarna innan du importerar.",
      "Avbryt och telefonens Bakåt frågar Kasta ändringarna? när du har ändrat något.",
    ],
  },
  {
    version: "0.7.1",
    date: "2026-10-13",
    summary: "Små förbättringar efter 0.7.0.",
    items: [
      "Starta tid är avstängd på ett färdigställt jobb och förklarar varför när du trycker.",
      "Till grossist finns bland offertens knappar.",
    ],
  },
  {
    version: "0.7.0",
    date: "2026-10-12",
    summary: "Enklare mobil för arbete på plats, en ny kalkylator, prisfiler från grossisterna och export av material till grossistens varukorg.",
    items: [
      "Den enkla visningen i mobilen har samma mönster på alla sidor, och en kontroll går i några större steg.",
      "Ring kunden och Navigera till adressen finns på jobbet, kundkortet och platsen.",
      "Kalkylatorn räknar effekt, kortslutning, frånkopplingstid, spänningsfall och kabelarea, med företagets egna skyddsapparater.",
      "Till grossist kopierar eller exporterar materialet i den form grossisten vill ha.",
    ],
  },
  {
    version: "0.6.4",
    date: "2026-10-11",
    summary: "Kunden står fast på en skickad offert, och projektet visar sina siffror på en rad.",
    items: [
      "En skickad offert visar kunden som den var när den skickades, och kunden kan ladda ned offerten som PDF från sin länk.",
      "Projektet visar Budget, Offererat, Uppskattat, Bokat och Rapporterat på en rad.",
      "Ett protokoll minns vilket instrument som användes och visar om kalibreringen var försenad.",
    ],
  },
  {
    version: "0.6.3",
    date: "2026-10-10",
    summary: "Fakturaunderlag från det utförda arbetet, och avvikelser som hänger ihop med arbetsordern som åtgärdar dem.",
    items: [
      "Ett färdigställt jobb eller projekt får ett fakturaunderlag med rapporterad tid, material och utgifter.",
      "Underlaget exporteras som CSV eller SIE. Det som har kommit med i ett underlag kommer aldrig med igen.",
      "En avvikelse och arbetsordern som åtgärdar den länkar till varandra. När arbetsordern färdigställs blir avvikelsen Åtgärdad.",
    ],
  },
  {
    version: "0.6.2",
    date: "2026-10-10",
    summary: "Rättningar efter en genomgång av arbetsdagen på dator, surfplatta och telefon.",
    items: [
      "Ett protokoll sparas inte längre av sig självt när det öppnas.",
      "På mobilen är kryssrutorna hela rader, och större formulär är egna skärmar med Avbryt och Spara högst upp.",
      "Du kan ta foto direkt i Bilder och dokument på mobilen.",
    ],
  },
  {
    version: "0.6.1",
    date: "2026-10-10",
    summary: "Kundtyp på kunden, offerter på kundkortet, personalliggaren på plats och radering när ett företag slutar vara kund.",
    items: [
      "Kunden har Kundtyp, Företag eller Privatperson, som offerten hämtar. Kundkortet visar kundens offerter.",
      "Den som är incheckad på en byggarbetsplats kan visa dagens personalliggare vid Skatteverkets kontrollbesök.",
      "När ett företag slutar vara kund kan det exportera sina uppgifter i 30 dagar innan de raderas.",
    ],
  },
  {
    version: "0.6.0",
    date: "2026-10-10",
    summary: "Kunden svarar på offerten via en länk, och mobilen fungerar som en app.",
    items: [
      "Skicka till kund mejlar en länk till offerten. Kunden accepterar eller avböjer utan att logga in och ser aldrig inköpspris eller påslag.",
      "Den enkla visningen i mobilen är gjord för arbete ute, med egna skärmar för tid, jobb, projekt, offerter och kunder.",
      "Bakåt stänger en öppen ruta innan den går tillbaka en sida.",
    ],
  },
  {
    version: "0.5.0",
    date: "2026-10-09",
    summary: "Mobilen som en riktig app, tidplan för projektet, offert hela vägen till arbetsorder och en AI som kan föreslå arbete.",
    items: [
      "Den enkla visningen i mobilen ser ut som en app, och du väljer själv vilka rutor Hem visar.",
      "Tidplanen på projektet visar jobben som staplar på en tidslinje. Dra ett jobb för att flytta det.",
      "En offert kan göras av materialet och bli en arbetsorder när den accepteras, med moms och ROT för privatpersoner.",
      "Workflow AI kan föreslå arbetsorder, material, tid, planering och offert i chatten, alltid med Använd och Ångra.",
    ],
  },
  {
    version: "0.4.29",
    date: "2026-10-09",
    summary: "Offerter med priser på material, elektronisk personalliggare och inloggning med passkey.",
    items: [
      "Skapa en offert med rader för material, arbete och övrigt. En skickad offert är låst, och en ändring blir en ny version.",
      "Personalliggare: checka in och ut på byggarbetsplatsen med en knapp och visa en kontrollvy vid kontrollbesök.",
      "Logga in med passkey, till exempel Face ID, fingeravtryck eller Windows Hello.",
    ],
  },
  {
    version: "0.4.28",
    date: "2026-10-09",
    summary: "Krävd nivå i stället för riskklass, tydligare materialrader och lugnare rutor på mobilen.",
    items: [
      "Riskklass heter nu Krävd nivå och visar vilken nivå en person behöver för uppgiften.",
      "Projektsidan summerar materialet från projektets arbetsordrar under Material i projektet.",
      "På mobilen hoppar rutorna inte längre när tangentbordet öppnas.",
    ],
  },
  {
    version: "0.4.27",
    date: "2026-10-08",
    summary: "Tydligare arbetsflöde med steg och riskbedömning i varje jobb, tvåstegsinloggning och kompetenskort.",
    items: [
      "Varje jobb har tydliga steg, och knappen Varför kan jag inte gå vidare? visar exakt vad som saknas.",
      "Riskbedömning är ett steg i varje nytt jobb. Tiden startar och jobbet färdigställs först när steget är gjort.",
      "Tvåstegsinloggning med kod från en app i mobilen, reservkoder och en säkerhetslogg.",
      "Kompetenskortet har utbildningar, körkort och språk, med påminnelse innan något går ut.",
    ],
  },
  {
    version: "0.4.26",
    date: "2026-10-08",
    summary: "Smidigare sökning och dialoger på mobilen.",
    items: [
      "På mobilen öppnar Sök i bottenmenyn den globala sökningen, och dialogerna ligger kvar ovanför tangentbordet.",
    ],
  },
  {
    version: "0.4.25",
    date: "2026-10-08",
    summary: "Enklare platser med adressförslag och bilkostnad på arbetsordern.",
    items: [
      "Adressen har egna fält för gatuadress, husnummer, postnummer och postort, och den föreslås när du sätter kartnålen.",
      "Arbetsordern har Material och utgifter, och knappen Bilkostnad räknar sträckan till uppdragets plats.",
    ],
  },
  {
    version: "0.4.24",
    date: "2026-10-07",
    summary: "Egenkontrollprogrammet visas som en sida, och redigeringen öppnas när du väljer det.",
    items: [
      "Egenkontroll öppnar programmet som en sida att läsa. Administratören trycker Redigera programmet för att ändra.",
    ],
  },
  {
    version: "0.4.23",
    date: "2026-10-07",
    summary: "Platser på kartan och en lugnare verktygsrad i redigerarna.",
    items: [
      "Platsens karta öppnas direkt när platsen har en position. Du sätter kartnålen med ett tryck och drar den till rätt ställe.",
      "Verktygsraden i Skapa formulär och egenkontrollprogrammet har samma knappar i samma ordning.",
      "Mina inställningar sparar varje val direkt.",
    ],
  },
  {
    version: "0.4.22",
    date: "2026-10-07",
    summary: "Rättningar efter ett helhetsprov av kundens vardag.",
    items: [
      "Med organisationsnumret hämtas företagets namn och adress, i Ställ in Workflow och i Företagsuppgifter.",
      "En rond som har startats i förväg visas som påbörjad med Fortsätt rond tills protokollet är färdigställt.",
    ],
  },
  {
    version: "0.4.21",
    date: "2026-10-07",
    summary: "Tydligare och kortare texter i hela Workflow.",
    items: [
      "Texterna i Workflow är genomgångna, språkfel är rättade och långa förklaringar kortare.",
    ],
  },
  {
    version: "0.4.20",
    date: "2026-10-07",
    summary: "Räkneverktyg, rapportarkiv, notiser per e-post och push samt nivåer för uppgifter.",
    items: [
      "Räkneverktyg för ström och effekt, spänningsfall, kortslutningsström, kabelarea och energikostnad. Gränserna anger företaget själv.",
      "I Rapportarkivet sparar du en PDF- eller Excel-rapport när du exporterar den och kan hämta den igen senare.",
      "Påminnelserna i klockan kan också skickas som e-post eller push. Du väljer själv under Mina inställningar › Notiser.",
      "Varje roll i egenkontrollprogrammet har en nivå, och ingen kan tilldelas, starta eller signera en uppgift över sin nivå.",
    ],
  },
  {
    version: "0.4.19",
    date: "2026-10-07",
    summary: "Arbetsordrar för underhållsarbete, återkommande kontroller i planeringen och företagets egna gränsvärden.",
    items: [
      "Arbetsordern har ett underhållsblock och Prioritet, och akuta öppna ordrar visas överst.",
      "Från en avvikelse i en kontroll skapar du en arbetsorder direkt.",
      "Företaget anger sina egna gränsvärden, och protokollen fyller i dem som förval på mätraderna.",
      "Under Hjälp ser du vad som är nytt i varje version.",
    ],
  },
];

/** The short lines the public start page shows for a version: its own highlights, otherwise its first points; at most three. */
export const releaseHighlights = (note: ReleaseNote, max = 3) => (note.highlights?.length ? note.highlights : note.items).slice(0, max);

/** -1, 0 or 1 for two versions such as 0.4.19 and 0.4.20 (numbers compared part by part). */
export function compareVersions(left: string, right: string) {
  const a = left.split(".").map((part) => Number.parseInt(part, 10) || 0);
  const b = right.split(".").map((part) => Number.parseInt(part, 10) || 0);
  for (let index = 0; index < Math.max(a.length, b.length); index++) {
    const difference = (a[index] ?? 0) - (b[index] ?? 0);
    if (difference) return difference < 0 ? -1 : 1;
  }
  return 0;
}

/** The version running now: the one built into the app, otherwise (scripts) the newest note. */
export function currentAppVersion() {
  return process.env.NEXT_PUBLIC_APP_VERSION || RELEASE_NOTES[0]?.version || "0.0.0";
}

export const releaseNoteFor = (version: string, notes = RELEASE_NOTES) => notes.find((note) => note.version === version) ?? null;

/**
 * The notes a newsletter should carry: those after `since` (the version the last one covered) up to the running
 * version, newest first. Without an earlier newsletter only the running version is told about, never the whole history.
 */
export function releaseNotesSince(since: string | null, current = currentAppVersion(), notes = RELEASE_NOTES) {
  const shipped = notes.filter((note) => compareVersions(note.version, current) <= 0);
  if (!since) return shipped.slice(0, 1);
  return shipped.filter((note) => compareVersions(note.version, since) > 0);
}

/** The highest of some versions, or null. */
export function highestVersion(versions: (string | null | undefined)[]) {
  return versions.filter((value): value is string => Boolean(value)).sort(compareVersions).at(-1) ?? null;
}
