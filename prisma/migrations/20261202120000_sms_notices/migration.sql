-- SMS som tredje kanal (2026-12-01): the company's own SMS provider key (an IntegrationKey EXTERNAL, no new column),
-- the company's notice rules and monthly SMS cap (OrganizationNoticeSettings), a verified mobile number per person and company
-- (MemberPhone), the person's own yes to SMS (NoticePreference.sms) and the SMS state per delivery (NoticeDelivery: status,
-- parts, providerRef, test). Additive only: new nullable columns or columns with defaults, two new tables; the old app never
-- reads them.
BEGIN;

-- AlterTable
ALTER TABLE "NoticePreference" ADD COLUMN "sms" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "NoticeDelivery" ADD COLUMN "parts" INTEGER,
ADD COLUMN "providerRef" TEXT,
ADD COLUMN "status" TEXT,
ADD COLUMN "test" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "MemberPhone" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "e164" TEXT,
    "verifiedAt" TIMESTAMP(3),
    "pendingE164" TEXT,
    "codeHash" TEXT,
    "codeSalt" TEXT,
    "codeExpiresAt" TIMESTAMP(3),
    "codeAttempts" INTEGER NOT NULL DEFAULT 0,
    "codesSent" INTEGER NOT NULL DEFAULT 0,
    "codeWindowAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MemberPhone_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrganizationNoticeSettings" (
    "organizationId" TEXT NOT NULL,
    "smsOn" BOOLEAN NOT NULL DEFAULT false,
    "smsProvider" TEXT NOT NULL DEFAULT '46elks',
    "smsUsername" TEXT NOT NULL DEFAULT '',
    "smsSender" TEXT NOT NULL DEFAULT '',
    "smsTestMode" BOOLEAN NOT NULL DEFAULT true,
    "smsMonthlyCap" INTEGER NOT NULL DEFAULT 200,
    "capWarnedMonth" TEXT,
    "capWarnedLevel" INTEGER NOT NULL DEFAULT 0,
    "receiptToken" TEXT NOT NULL DEFAULT '',
    "allowed" JSONB NOT NULL DEFAULT '{}',
    "checkStatus" TEXT,
    "checkMessage" TEXT,
    "checkedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedBy" TEXT,

    CONSTRAINT "OrganizationNoticeSettings_pkey" PRIMARY KEY ("organizationId")
);

-- CreateIndex
CREATE INDEX "MemberPhone_userId_idx" ON "MemberPhone"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "MemberPhone_organizationId_userId_key" ON "MemberPhone"("organizationId", "userId");

-- AddForeignKey
ALTER TABLE "MemberPhone" ADD CONSTRAINT "MemberPhone_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrganizationNoticeSettings" ADD CONSTRAINT "OrganizationNoticeSettings_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

COMMIT;
