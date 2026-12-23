-- Integrationsmotorn (#77, 2026-12-19): the foundation of the shared connection engine. A connection is a template with versions,
-- built and published only by the installation's superadmin; a company's admin switches a published one on and fills in the
-- company's own values, the secrets sealed with the company's data key. At most one draft per template, and a published version
-- is never changed. Additive only: three new tables, no existing table or row is touched.
BEGIN;

CREATE TABLE "ConnectorTemplate" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'other',
    "description" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'draft',
    "publishedVersion" INTEGER,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ConnectorTemplate_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ConnectorTemplate_key_check" CHECK ("key" ~ '^[a-z0-9]([a-z0-9-]{0,46}[a-z0-9])?$'),
    CONSTRAINT "ConnectorTemplate_name_check" CHECK (char_length("name") BETWEEN 1 AND 80),
    CONSTRAINT "ConnectorTemplate_description_check" CHECK (char_length("description") <= 500),
    CONSTRAINT "ConnectorTemplate_category_check" CHECK ("category" IN ('accounting', 'payroll', 'wholesale', 'machines', 'web', 'messages', 'other')),
    CONSTRAINT "ConnectorTemplate_status_check" CHECK ("status" IN ('draft', 'published', 'retired')),
    CONSTRAINT "ConnectorTemplate_published_check" CHECK (("status" = 'draft') = ("publishedVersion" IS NULL))
);
CREATE UNIQUE INDEX "ConnectorTemplate_key_key" ON "ConnectorTemplate"("key");

CREATE TABLE "ConnectorTemplateVersion" (
    "id" TEXT NOT NULL,
    "templateId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "definition" JSONB NOT NULL,
    "createdVia" TEXT NOT NULL DEFAULT 'person',
    "createdById" TEXT NOT NULL,
    "publishedById" TEXT,
    "publishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ConnectorTemplateVersion_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ConnectorTemplateVersion_template_fkey" FOREIGN KEY ("templateId") REFERENCES "ConnectorTemplate"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ConnectorTemplateVersion_version_check" CHECK ("version" >= 1),
    CONSTRAINT "ConnectorTemplateVersion_status_check" CHECK ("status" IN ('draft', 'published')),
    CONSTRAINT "ConnectorTemplateVersion_via_check" CHECK ("createdVia" IN ('person', 'ai', 'mcp')),
    -- Publishing is a person's act: a published version always names who published it and when.
    CONSTRAINT "ConnectorTemplateVersion_published_check" CHECK (("status" = 'published') = ("publishedById" IS NOT NULL AND "publishedAt" IS NOT NULL)),
    CONSTRAINT "ConnectorTemplateVersion_size_check" CHECK (octet_length("definition"::text) <= 65536)
);
CREATE UNIQUE INDEX "ConnectorTemplateVersion_templateId_version_key" ON "ConnectorTemplateVersion"("templateId", "version");
CREATE UNIQUE INDEX "ConnectorTemplateVersion_one_draft" ON "ConnectorTemplateVersion"("templateId") WHERE "status" = 'draft';

-- A published version is never changed or turned back into a draft: a company always runs what was approved.
CREATE FUNCTION connector_version_frozen() RETURNS trigger AS $$
BEGIN
  IF OLD."status" = 'published' AND (NEW."status" <> 'published' OR NEW."definition" IS DISTINCT FROM OLD."definition" OR NEW."version" <> OLD."version" OR NEW."templateId" <> OLD."templateId") THEN
    RAISE EXCEPTION 'a published connector version cannot be changed';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "ConnectorTemplateVersion_frozen" BEFORE UPDATE ON "ConnectorTemplateVersion" FOR EACH ROW EXECUTE FUNCTION connector_version_frozen();

CREATE TABLE "ConnectorActivation" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "templateId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "settings" JSONB NOT NULL DEFAULT '{}',
    "secrets" JSONB NOT NULL DEFAULT '{}',
    "lastTestAt" TIMESTAMP(3),
    "lastTestOk" BOOLEAN,
    "lastTestMessage" TEXT,
    "createdById" TEXT NOT NULL,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ConnectorActivation_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ConnectorActivation_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ConnectorActivation_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "ConnectorTemplate"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "ConnectorActivation_templateId_version_fkey" FOREIGN KEY ("templateId", "version") REFERENCES "ConnectorTemplateVersion"("templateId", "version") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "ConnectorActivation_settings_check" CHECK (jsonb_typeof("settings") = 'object' AND octet_length("settings"::text) <= 16384),
    CONSTRAINT "ConnectorActivation_secrets_check" CHECK (jsonb_typeof("secrets") = 'object' AND octet_length("secrets"::text) <= 32768),
    CONSTRAINT "ConnectorActivation_message_check" CHECK ("lastTestMessage" IS NULL OR char_length("lastTestMessage") <= 300)
);
CREATE UNIQUE INDEX "ConnectorActivation_organizationId_templateId_key" ON "ConnectorActivation"("organizationId", "templateId");
CREATE UNIQUE INDEX "ConnectorActivation_id_organizationId_key" ON "ConnectorActivation"("id", "organizationId");
CREATE INDEX "ConnectorActivation_templateId_version_idx" ON "ConnectorActivation"("templateId", "version");

-- A company runs only a published version.
CREATE FUNCTION connector_activation_published() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "ConnectorTemplateVersion" v WHERE v."templateId" = NEW."templateId" AND v."version" = NEW."version" AND v."status" = 'published') THEN
    RAISE EXCEPTION 'a company can only use a published connector version';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "ConnectorActivation_published" BEFORE INSERT OR UPDATE OF "templateId", "version" ON "ConnectorActivation" FOR EACH ROW EXECUTE FUNCTION connector_activation_published();

COMMIT;
