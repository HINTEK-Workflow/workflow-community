/**
 * Workflows färgregel (2026-12-05) för de ställen där en CSS-variabel inte når fram: PDF, e-post, länkbilden,
 * inläggsbilderna (sharp), kartnålen och temafärgen. Sidorna själva läser samma värden som tokens i app/globals.css
 * (--hintek-navy, --hintek-navy-mid …); ändras en färg här ska den ändras där också (tests/hintek-colors.test.ts jämför).
 */
export const HINTEK_COLORS = {
  /** Workflow mörkblå: logotypen, ikonens bakgrund, meny och toppfält, temafärgen, PDF-rubriker. */
  navy: "#113351",
  /** Workflow mellanblå: bara toppen i en gradient mot mörkblå och vald rad i menyn – aldrig en knapp. */
  navyMid: "#174C72",
  /** Workflow klarblå: alla knappar. */
  action: "#0B65C2",
  actionHover: "#0952A0",
  /** Länkar i löptext (6,6:1 mot vitt). */
  link: "#0B5CB0",
  linkHover: "#08467F",
  /** Ljusa ytor: hover, notiser. */
  light: "#E7F1FC",
  /** Markering på mörkblått. */
  lightOnNavy: "#8EC3F5",
  /** Bara logotypens gamla märke. */
  steel: "#6C9FB5",
  /** Accent på mörkblått, aldrig text på vitt. */
  yellow: "#F0B400",
  /** Brödtext och rubriker på ljus botten. */
  text: "#13223A",
  /** Ljus text på mörkblått: vit och dämpad. */
  onNavy: "#FFFFFF",
  onNavyMuted: "#C9D8E8",
  /** Sidans ljusa bakgrund (appen, e-posten). */
  page: "#F4F7FB",
} as const;
