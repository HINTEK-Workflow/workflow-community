/**
 * The company's data and the export (2026-11-04, owner's decision: the export is complete). Every Prisma model is in this
 * register, exactly once, with where it goes or why it stays out. tests/cloud-export-coverage.test.ts fails when a model is
 * missing here, so a new table cannot fall behind the export unnoticed.
 *
 *  hwf      the .hwf file (or the zip file in parts for a large company), under cloud-export.ts
 *  sales    the zip file of quotes, invoice bases and invoices, under cloud-export-sales.ts
 *  archive  the company archive (cloud-export-archive.ts): every column of the table as JSON, in parts, except what is secret.
 *           Local cannot use these tables yet; the archive is a readable copy, not a file Local opens.
 *  excluded not the company's own business data, with the reason
 *
 * A column whose name says it is secret (sealed, hash, token, secret, password, encrypted, key material) never leaves, unless
 * the entry lists it in `keep` (a checksum that proves content, not a credential).
 */
export type ArchiveTable = {
  status: "archive";
  /** The folder of the table in the archive. */
  folder: string;
  note: string;
  /** How a row belongs to the company: its own organizationId (default), or through a parent. */
  where?: (organizationId: string) => Record<string, unknown>;
  /** Columns left out although their name looks harmless. */
  omit?: string[];
  /** Columns with a secret-looking name that are not secret. */
  keep?: string[];
  /** The rows have a stored file (storagePath): the file goes into the archive too. */
  files?: boolean;
};
export type ExportEntry = ArchiveTable | { status: "hwf" | "sales"; note: string } | { status: "excluded"; reason: string };

const hwf = (note: string): ExportEntry => ({ status: "hwf", note });
const sales = (note: string): ExportEntry => ({ status: "sales", note });
const excluded = (reason: string): ExportEntry => ({ status: "excluded", reason });
const archive = (folder: string, note: string, extra: Partial<Omit<ArchiveTable, "status" | "folder" | "note">> = {}): ExportEntry => ({ status: "archive", folder, note, ...extra });
const through = (relation: string) => (organizationId: string) => ({ [relation]: { organizationId } });

const account = "A person's own account and login, not the company's business data; the person has their own access and erasure.";
const billing = "Workflow billing and credits (owner's decision: not exported).";
const secrets = "Keys, tokens or secrets; never exported.";
const shared = "Workflow's shared register, not the company's own data.";
const log = "Delivery or security log of the platform, with technical identifiers; not the company's business data.";

export const EXPORT_REGISTER: Record<string, ExportEntry> = {
  // People, login and security
  User: excluded(account), UserPasskey: excluded(secrets), WebAuthnChallenge: excluded(secrets), UserBackupCode: excluded(secrets),
  UserSession: excluded(secrets), AuthAccount: excluded(secrets), VerificationToken: excluded(secrets), PasswordResetToken: excluded(secrets),
  UserPreferences: excluded("A person's own settings."), NoticePreference: excluded("A person's own notice settings."),
  PushSubscription: excluded("A person's own device registration (push keys)."),
  // SMS (2026-12-01): a person's own mobile number (and its one-time code's hash), and the company's SMS settings with the
  // receipt token; the provider key itself is an IntegrationKey (secrets).
  MemberPhone: excluded("A person's own mobile number for the company's SMS, with a one-time code's hash."),
  OrganizationNoticeSettings: excluded("Settings for notices and SMS, with the provider receipt token."),
  IssueReportImage: excluded("Pictures attached to a report to the product administration, kept on its side; not the company's own records."),
  // Mina ärenden (2026-12-03, Cloud): a person's own copy of an issue sent to the product owner, and its answers; not business data.
  IssueReport: excluded("A person's copy of an issue sent to the product owner (status and answers), kept in step with the issue; not the company's own records."),
  IssueReportComment: excluded("The product owner's answers and the person's own additions on an issue (Mina ärenden); not the company's own records."),
  SecurityEvent: excluded(log), RateLimitBucket: excluded("Technical rate-limit counter of the platform."),
  IdempotencyKey: excluded("Technical 24-hour guard against a create request sent twice: a key, a hash and the new record's id."),
  OrganizationInvitation: excluded("Invitations carry a one-time token; open invitations are not business data."),
  CompanyInvitation: excluded("The product administration's invitation of a customer company (Cloud only); not the company's own business data."),
  OAuthClient: excluded(secrets), OAuthAuthorizationCode: excluded(secrets), OAuthGrant: excluded(secrets), OAuthToken: excluded(secrets),
  IntegrationKey: excluded(secrets), OrganizationDataKey: excluded(secrets),
  // Integrationsmotorn (#77, 2026-12-19): the library is the installation's own, global and without company data; a company's use of a
  // connection holds its sealed keys and is made again with new keys, never exported.
  ConnectorTemplate: excluded("The installation's own library of connections, built by its superadmin; global, no company data."),
  LandingCustomer: excluded("A customer company on the installation's own public start page, kept by its superadmin; not a company's own records."),
  LandingCustomerConsent: excluded("The consent behind a customer company on the installation's public start page, kept by its superadmin."),
  ConnectorTemplateVersion: excluded("A version of a connection in the installation's library; global, no company data."),
  ConnectorActivation: excluded("A company's use of a connection from the library holds its sealed keys; it is made again with new keys, never exported."),
  // Integrationsmotorn Del 2 (2026-12-20): the run log of a company's connections – time, call, status and duration, never content.
  ConnectorRun: excluded("Technical log of calls a company's connections made (time, call, status, duration; never content), kept for a limited time; not the company's business data."),
  // Supportåtkomst (K2.3, 2026-11-28): who let support read, when, and what was read; access control, not business data.
  SupportAccessGrant: excluded("Access-control record of a time-limited support consent; it ends with the company."),
  SupportAccessRead: excluded("Log of what support read during a consent: the part and a count, never the content."),
  OrganizationMember: archive("personer", "Staff list: role, working hours, permissions, with the person's name and e-mail joined from the user (no login data)."),
  Organization: excluded("The company row holds billing and platform state; the name and working hours are in foretag.json."),
  LocalWorkspaceBinding: excluded("Bookkeeping of earlier Cloud copies."), CloudImport: excluded("Bookkeeping of earlier re-imports."),
  LegalDocument: excluded(shared), LegalAcceptance: excluded("Workflow's evidence of the terms the company accepted."),
  CompanyClosure: excluded("The closure countdown of the platform."),
  AnalyticsCounter: excluded(shared), SystemSettings: excluded(shared), PdfTemplateOverride: excluded(shared), PlcDeviceDesign: excluded(shared), ServerJob: excluded(shared), DataFill: excluded(shared),
  // Min webbsida (2026-11-10): the company's own website. The connection holds the sealed application password (made again in
  // WordPress, never exported); the drafts and the backups of the company's pages are its own content and go in the archive.
  WebsiteConnection: excluded("The connection to the company's WordPress holds the sealed application password; it is made again in WordPress, never exported."),
  WebsitePageDraft: archive("webbsida-utkast", "Drafts of the company's own website pages (the block markup) saved in Workflow."),
  WebsitePageBackup: archive("webbsida-sakerhetskopior", "The company's website pages as they were before Workflow wrote them (Publicera, Återställ)."),
  // Facebook och Instagram (2026-11-10): the connection holds the sealed app secret and tokens (made again at Meta, never
  // exported); the posts are the company's own texts.
  WebsiteFont: excluded("Copies of the web fonts the company's site uses, read again from the site."),
  MetaConnection: excluded("The connection to the company's Meta app holds the sealed app secret and tokens; it is made again at Meta, never exported."),
  // LinkedIn (2026-11-11): the same – the connection holds the sealed client secret and tokens.
  LinkedInConnection: excluded("The connection to the company's LinkedIn app holds the sealed client secret and tokens; it is made again at LinkedIn, never exported."),
  // YouTube (2026-11-20): the connection likewise; the films' texts and choices are the company's own (the film files and cover
  // pictures stay in the file storage and are not part of the archive).
  YouTubeConnection: excluded("The connection to the company's Google API project holds the sealed client secret and tokens; it is made again at Google, never exported."),
  YouTubeVideo: archive("filmer", "The company's films for YouTube: titles, descriptions, tags, who may see them and the YouTube id, without the film file."),
  // Nyheter (2026-11-21): the company's internal news, its own content.
  CompanyNewsPost: archive("nyheter", "The company's internal news (drafts and published posts) with who wrote them, or which agent mission."),
  SocialPostImage: excluded("The posts' pictures: fetched or uploaded image bytes for publishing, not the company's own records; the posts themselves are exported (inlagg)."),
  SocialPost: archive("inlagg", "The company's posts for Facebook, Instagram and LinkedIn (drafts and what was published), without the picture (drawn from the texts)."),
  // Agenter (2026-11-21): the company's missions are its own records; their runs and the agents' choices are working state.
  AgentMission: archive("agentuppdrag", "The company's agent missions: name, what the agent does, its basis, schedule, target and feedback channels, and whether it is on."),
  AgentRun: excluded("A mission's runs are working state for the agents job (claims, retries, feedback status); what the runs made is exported with its own records."),
  AgentSetting: excluded("The built-in agents' on/off, focus and each person's frequency are settings, not the company's records; they are set again under Agenter."),
  ScheduledPublish: excluded("Pending and past scheduled publications are working state for the publishing job (approved content snapshot, locks, retries); the posts and pages themselves are exported."),
  ContentSeries: excluded("A content series is a planning aid that produces ordinary posts; the posts are exported."),
  ContentSeriesItem: excluded("The slots of a content series point to ordinary posts, which are exported."),
  // Grupper av inlägg (2026-12-01): the company's own grouping of its posts, with the group's rhythm and default sending settings.
  PostGroup: archive("inlaggsgrupper", "The company's groups of posts: name, rhythm (weekdays, or every N:th day from a start day, and a clock time) and the default channels, hashtags and link; the posts name their group (inlagg)."),
  // Grupper av filmer (2026-12-20): the company's own grouping of its films, with the group's rhythm.
  YouTubeVideoGroup: archive("filmgrupper", "The company's groups of films: name and rhythm (weekdays, or every N:th day from a start day, and a clock time); the films name their group (filmer)."),
  // Innehållsuppdrag (2026-11-25): an external system's instruction kept beside the draft it produced.
  ContentAssignment: excluded("An external system's instruction behind an API draft is working input; the post itself is exported (inlagg)."),
  AutoPublishSetting: excluded("The company's switch for approving API assignments automatically: a setting (channels, key ids, caps), no business content."),
  // Återkommande (2026-11-12): the company's own setting, weekdays and a clock time.
  PostingRhythm: archive("publiceringsrytm", "The company's publishing rhythm for posts (weekdays, or every N:th day from a start day, and a clock time)."),
  Mailing: excluded("Workflow's own mailings."), MailingRecipient: excluded("Workflow's own mailings."),
  // Följ nyhetsbrevet (2026-11-12): addresses from Workflow's own landing page, not any company's data.
  NewsletterSubscriber: excluded("Workflow's own newsletter subscribers from the landing page."),
  // Kontakter (2026-12-14): people who have asked Workflow to get in touch through its public site, no company's data.
  SiteContact: excluded("Workflow's own contacts from the public site's form and question box."),
  // Personlig filmlänk (2026-11-26): Workflow's own links to its landing page films, no company's data.
  PersonalFilmLink: excluded("Workflow's own personal links to the landing page's films."),
  NoticeDelivery: excluded(log), RoundReminderDelivery: excluded(log),
  AdministrationEvent: archive("administrationshistorik", "The company's administration history (who changed what)."),
  // Spårbarhet (K3, 2026-11-27): the change history of the company's records is its own; the chain's bookkeeping is not.
  RecordChange: archive("andringshistorik", "Who changed what on work orders, protocols, deviations, maintenance plans and machines, from what to what."),
  AuditChainHead: excluded("The end of a log chain (a number and a hash) for the nightly integrity check; no business content."),
  AuditChainCheckpoint: excluded("A starting hash of a log chain for the integrity check; no business content."),
  AuditChainGap: excluded("Hashes kept for log rows that were erased or removed, so the chain can still be checked; no content."),

  // Workflow billing, credits and AI usage
  CreditWallet: excluded(billing), CreditLot: excluded(billing), CreditExpiryNotice: excluded(billing), CreditEntry: excluded(billing), CreditAllocation: excluded(billing),
  CreditPurchase: excluded(billing), BillingAdjustment: excluded(billing), CloudSubscription: excluded(billing), StripeCustomer: excluded(billing),
  BillingOrder: excluded(billing), BillingOrderItem: excluded(billing), BillingInvoice: excluded(billing), BillingNotice: excluded(billing), BankPayment: excluded(billing),
  BankPaymentAllocation: excluded(billing), CloudEntitlement: excluded(billing), BillingAuditEvent: excluded(billing), PaymentEvent: excluded(billing),
  OrganizationBillingPolicy: excluded(billing), PriceVersion: excluded(billing), PriceChangeNotice: excluded(billing),
  TrialNotice: excluded("The platform's reminders before the trial ends (billing); no business content."),
  AiRun: excluded("AI usage and its credit cost (billing)."), AiRunEvent: excluded("AI usage log of the platform, with cost details."), AiRunCreditRelease: excluded(billing),
  AiConversation: excluded("A person's own AI chat; erased with the person. Owner to decide if chats should be exported."), AiMessage: excluded("Part of a person's AI chat."),
  AiProposal: excluded("Part of a person's AI chat."), AiMemory: excluded("AI memory (company and personal); not business records."),
  AiDailyDigest: excluded("Generated AI summary of facts that are exported in their own tables."),

  // Customers, projects, work orders, time and planning (the .hwf file)
  Customer: hwf("kunder"), CustomerFacility: hwf("platser"), Project: hwf("projekt"), ProjectEvent: hwf("with the project"), ProjectDecision: hwf("with the project"),
  WorkflowTask: hwf("uppgifter"), WorkflowTaskRevision: hwf("with the task"), WorkflowTimeEntry: hwf("with the task or project"), WorkflowTimeEntryEvent: hwf("tidhistorik"),
  PlannedActivity: hwf("planering"), PlannedActivityAssignment: hwf("with the activity"), PlannedActivityEvent: hwf("with the activity"),
  WorkflowTaskAttachment: hwf("bilagor, the files too"), Comment: hwf("kommentarer"),
  FormLimitProfile: hwf("gränsprofiler"), FormLimitProfileRevision: excluded("Every earlier version of a limit profile, kept as evidence on the server (#83 B5); the profile itself is exported."),
  FrozenProtocolReport: excluded("The frozen PDF of a completed protocol and its checksum, kept as evidence on the server (#83 B6); the protocol itself is exported."), FormSchedule: hwf("driftronder"), CompanyReferenceValue: hwf("companyValues"),
  TimeType: archive("tidtyper", "Time types and payroll codes."),
  RoundOccurrenceOutcome: archive("rondutfall", "Done, skipped or moved round occurrences."),

  // Controls and forms
  Control: archive("kontroller", "Controls of the older control register (data, status, version)."),
  ControlRevision: archive("kontroller-versioner", "Earlier versions of a control.", { where: through("control") }),
  Attachment: archive("kontroller-bilagor", "Attachments of controls, with the files.", { files: true }),
  GeneratedResult: archive("kontroller-resultat", "Generated results of controls (text; files where stored).", { files: true }),
  ControlVisit: excluded("Who opened which control when; a reading log."),
  FormTemplate: archive("formular", "The company's own forms (not Workflow's built-in ones)."),
  FormTemplateVersion: archive("formular-versioner", "Published versions of the company's forms.", { where: through("template"), keep: ["hash"] }),
  FormTemplateEvent: archive("formular-historik", "History of the company's forms.", { where: through("template") }),
  ReportArchiveEntry: archive("rapportarkiv", "The report archive, with the saved report files.", { files: true }),
  ImportedFile: archive("importerade-filer", "Files uploaded for import, with the files.", { files: true }),
  // Dokument (0.87.0): the customers' and places' documents with their files (an infected one has none), the papperskorg too.
  CustomerDocument: archive("dokument", "Documents filed on customers and places: name, customer, place, virus-scan status and who uploaded them, with the files.", { files: true }),
  WorkspaceSettings: archive("foretagsinstallningar", "The company's settings (name, contact, colours, rules). The logo file is not included."),

  // Absence, time periods and payroll
  Absence: archive("franvaro", "Absence per person (type, dates, status, source).", { keep: ["externalHash"] }),
  AbsenceEvent: archive("franvaro-historik", "History of each absence."),
  TimePeriod: archive("tidperioder", "Reported and approved time periods per person."),
  WorkScheduleEvent: archive("arbetstidshistorik", "History of changes to working hours."),
  PayrollIntegration: archive("lonesystem", "Payroll settings and code maps (the password or key lives in the key register and is not exported)."),
  IntegrationRun: archive("lonekorningar", "Payroll and absence import and export runs.", { keep: ["contentHash"] }),

  // Egenkontroll (the .hwf file, selfInspectionForExport)
  SelfInspectionProgram: hwf("selfInspection.program"), SelfInspectionSection: hwf("selfInspection.program"), SelfInspectionRole: hwf("selfInspection.program"),
  SelfInspectionRoleMember: hwf("selfInspection.program"), SelfInspectionCompetence: hwf("selfInspection.program.people"), SelfInspectionVersion: hwf("selfInspection.versions"),
  SelfInspectionReadConfirmation: hwf("selfInspection.confirmations"), SelfInspectionReview: hwf("selfInspection.reviews"),
  SelfInspectionDeviation: hwf("selfInspection.deviations (includes incidents)"),
  SelfInspectionDeviationAttachment: archive("avvikelse-bilder", "Photos on deviations and incidents; the .hwf file keeps no bytes.", { files: true }),
  SelfInspectionAssignment: hwf("selfInspection.assignments"), TaskRiskClass: hwf("selfInspection.riskClasses"),
  SelfInspectionCustomerRequirement: hwf("on the customer"),
  SelfInspectionCredential: hwf("selfInspection.credentials (not for a person who left)"),
  SelfInspectionCredentialFile: archive("behorighetsfiler", "Certificate files of staff who are still members.", { files: true, where: (organizationId) => ({ organizationId, credential: { leftAt: null } }) }),
  SelfInspectionCompetenceCard: hwf("selfInspection.competenceCards"), SelfInspectionCompetenceGroup: hwf("selfInspection.competenceGroups"),
  SelfInspectionCompetenceGroupMember: hwf("selfInspection.competenceGroups"), SelfInspectionCompetenceCardVersion: hwf("selfInspection.cardVersions"),
  SelfInspectionExperienceArea: hwf("selfInspection.experienceAreas"), SelfInspectionExperienceAreaMember: hwf("selfInspection.competenceCards (areaIds)"),
  SelfInspectionExternalPerson: hwf("selfInspection.externalPeople"),
  Instrument: hwf("selfInspection.instruments"),

  // Articles, prices and purchases
  CatalogueSupplier: hwf("catalogue"), CatalogueArticle: hwf("catalogue"), CataloguePrice: hwf("catalogue"), CataloguePriceConfirmation: hwf("catalogue"),
  CatalogueImport: hwf("catalogue (finished price imports)"), CatalogueImportProfile: hwf("catalogue"), WholesalePrice: hwf("catalogue"),
  WholesaleImportSeen: hwf("catalogue"), CatalogueFilePrice: hwf("catalogue"),
  CatalogueRebate: archive("rabattbrev", "Discount letters (not in the .hwf catalogue)."),
  CatalogueProduct: excluded("Derived: rebuilt from the articles when they are imported."),
  CatalogueFavorite: archive("favoriter", "Favourite articles per person."),
  CatalogueList: archive("artikellistor", "The company's article lists."),
  CatalogueListLine: archive("artikellistor-rader", "Lines of the article lists."),
  Purchase: archive("inkop", "Purchases (number, status, links to project, customer, job)."),
  PurchaseLine: archive("inkop-rader", "Purchase lines (article, quantity, price, supplier, delivery)."),
  ExternalProductCache: excluded(shared), SolarCategory: excluded(shared), WholesaleArticle: excluded(shared), WholesaleRegisterSync: excluded(shared),

  // Quotes, invoice bases and invoices (the sales zip file)
  Quote: sales("offerter"), QuoteLine: sales("offerter"), QuoteResponse: sales("offerter (the customer's answer)"),
  QuoteLink: excluded("The customer's link: a token and the visitor's ip address."),
  InvoiceBasis: sales("fakturaunderlag"), InvoiceBasisSource: archive("fakturaunderlag-kallor", "Which time and material rows each invoice basis took."),
  CustomerInvoice: sales("fakturor (the identity number masked)"),
  CustomerInvoiceEvent: archive("fakturor-historik", "The log of each invoice."),
  CustomerInvoiceSeries: archive("fakturor-nummerserie", "Invoice number series and payment terms."),
  CustomerInvoiceLink: excluded("The customer's link: a token and the visitor's ip address."),

  // Personalliggare
  StaffRegisterPerson: archive("personalliggare-personer", "Staff register persons; the identity number only masked (the sealed number and its hash never leave)."),
  StaffRegisterEvent: archive("personalliggare-handelser", "Check-ins and check-outs; the identity number only masked."),

  // Machines, maintenance, store, operator page
  MachineSource: archive("maskinkallor", "Machine sources (the key's hash is not exported)."),
  MachineEvent: archive("maskinhandelser", "Events and alarms from the machines."),
  MachineAlarmOrder: archive("maskinlarm-arbetsorder", "Alarms turned into work orders."),
  MachineSuggestion: archive("maskinforslag", "Suggestions from the analysis and their decisions."),
  MachineSignal: archive("maskinsignaler", "Signals per source, last value."),
  MachineFormatProfile: archive("maskinformat", "Format profiles for the sources."),
  MachineRawSample: excluded("Short-lived raw samples kept to set up a source; not business records."),
  MachineRawDedupe: excluded("Technical de-duplication state."),
  MachineSignalRule: archive("maskinregler", "Rules on signals."),
  MachineRuleState: archive("maskinregler-lage", "Current state of the rules.", { where: through("rule") }),
  MachineAlarmContact: archive("larmkontakter", "Who is called for which machine."),
  MachineDaySummary: archive("maskindagar", "Per-day summaries of events, stops and stopped minutes."),
  MachinePart: archive("maskiner", "The machine tree."),
  MaintenancePlace: archive("underhallsplatser", "The maintenance place tree."),
  MachinePartImage: archive("maskinbilder", "Pictures of machines, with the files.", { files: true }),
  // Bildkarta (2026-12-05): the maps in the maintenance tree and their uploaded backgrounds.
  MaintenanceImageMap: archive("bildkartor", "Picture maps of places, machines and parts: the background chosen, the buttons, areas, lines and symbols on it, and the drawn floor plan with its scale."),
  MaintenanceMapImage: archive("bildkartor-bilder", "Background pictures uploaded for the picture maps, with the files.", { files: true }),
  // Dokument på maskinen (0.98.0): files filed directly on a machine (an infected one has none).
  MachineDocument: archive("maskindokument", "Documents filed on machines: name, machine, virus-scan status and who uploaded them, with the files.", { files: true }),
  MachinePartArticle: archive("maskindelar", "Articles tied to machines."),
  StoreLocation: archive("lager-platser", "Store locations."), StoreItem: archive("lager-artiklar", "Store articles."),
  StoreBalance: archive("lager-saldon", "Store balances."), StoreTransaction: archive("lager-rorelser", "Store movements."),
  MaintenanceItem: archive("underhall", "Maintenance jobs and faults (cause, stop and restore times)."),
  MaintenancePlan: archive("underhallsplaner", "Maintenance plans (intervals in time or run hours)."),
  // Förrådsartiklar (ärende #25, 2026-12-04): what a plan suggests, and what each work order suggested and was answered.
  MaintenancePlanArticle: archive("underhallsplaner-artiklar", "Store articles a maintenance plan suggests, with the quantity."),
  WorkOrderArticle: archive("arbetsorder-artiklar", "Store articles suggested on a work order, and how many were used."),
  // Grupper (2026-12-04): the company's groups, their Gruppansvarig and who is in them.
  WorkGroup: archive("grupper", "The company's groups (Snickare, Elektriker …) and their Gruppansvarig."),
  WorkGroupMember: archive("grupper-medlemmar", "Who is in each group."),
  OperatorSettings: archive("operator-installningar", "Operator page settings."),
  OperatorAccount: archive("operator-konton", "Operator accounts by name (the password hash is not exported)."),
  OperatorAccountMachine: archive("operator-konton-maskiner", "Which machines each operator account sees."),
  OperatorSession: excluded(secrets),
  OperatorFaultReport: archive("operator-felanmalningar", "Fault reports from the operator page."),
  OperatorFaultPhoto: archive("operator-bilder", "Photos on fault reports, with the files.", { files: true }),
  // Tavlor och skärmar (2026-11-18): the boards, their published versions, their own tables and their pictures are the company's own
  // content and go in the archive.
  Board: archive("tavlor", "Boards with their draft layout."),
  BoardVersion: archive("tavlor-versioner", "Published, locked versions of the boards and the choice of names per card."),
  BoardDataSource: archive("tavlor-tabeller", "The boards' own tables: name and columns."),
  BoardDataRow: archive("tavlor-tabellrader", "The rows of the boards' own tables."),
  BoardImage: archive("tavlor-bilder", "Pictures on the boards' image cards, with the files.", { files: true }),
  BoardPlaylist: archive("tavlor-spellistor", "Playlists of boards shown in turn."),
  Screen: archive("skarmar", "Connected screens: name, place, settings and when last seen (the network's hash is not exported)."),
  BoardAccess: excluded("The screen keys and shared links: hashes of secrets and codes; screens are made again by connecting, links by sharing."),
  ScreenPairing: excluded("Ten-minute pairing requests of screens, with hashes of their codes and secrets; never exported."),
};

/** A column that must not leave unless the entry keeps it. */
export const SECRET_COLUMN = /sealed|secret|token|password|hash|encrypt|wrappedkey|cipher|salt|apikey|privatekey/i;
