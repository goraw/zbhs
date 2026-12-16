-- CreateTable
CREATE TABLE "CareClientAccess" (
    "clientId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,

    PRIMARY KEY ("clientId", "userId"),
    CONSTRAINT "CareClientAccess_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "CareClientAccess_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "CareDocument" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "clientId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "documentDate" TEXT NOT NULL,
    "receivedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "uploadedBy" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "originalName" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PROCESSING',
    "text" TEXT NOT NULL DEFAULT '',
    "extractionNote" TEXT NOT NULL DEFAULT '',
    "extractionStartedAt" DATETIME,
    CONSTRAINT "CareDocument_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "CareSuggestion" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "documentId" TEXT NOT NULL,
    "template" TEXT NOT NULL,
    "excerpt" TEXT NOT NULL,
    "page" INTEGER,
    "proposedFrequency" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "reviewedBy" TEXT,
    "reviewedAt" DATETIME,
    CONSTRAINT "CareSuggestion_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "CareDocument" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "CareAction" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "clientId" TEXT,
    "documentId" TEXT,
    "suggestionId" TEXT,
    "title" TEXT NOT NULL,
    "instructions" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "frequency" TEXT NOT NULL,
    "intervalHours" INTEGER NOT NULL DEFAULT 1,
    "localTime" TEXT NOT NULL,
    "timezone" TEXT NOT NULL DEFAULT 'America/Los_Angeles',
    "startDate" TEXT NOT NULL,
    "endDate" TEXT,
    "graceMinutes" INTEGER NOT NULL DEFAULT 30,
    "critical" BOOLEAN NOT NULL DEFAULT false,
    "assignedTo" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "approvedBy" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "stoppedAt" DATETIME,
    CONSTRAINT "CareAction_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "CareAction_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "CareDocument" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "CareOccurrence" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "actionId" TEXT NOT NULL,
    "dueAt" DATETIME NOT NULL,
    "windowEnd" DATETIME NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "version" INTEGER NOT NULL DEFAULT 1,
    CONSTRAINT "CareOccurrence_actionId_fkey" FOREIGN KEY ("actionId") REFERENCES "CareAction" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "CareOutcome" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "occurrenceId" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "outcome" TEXT NOT NULL,
    "note" TEXT NOT NULL,
    "occurredAt" DATETIME NOT NULL,
    "recordedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "previousStatus" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    CONSTRAINT "CareOutcome_occurrenceId_fkey" FOREIGN KEY ("occurrenceId") REFERENCES "CareOccurrence" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "CareOutcome_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "CareNotification" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "key" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "occurrenceId" TEXT,
    "subject" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "availableAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sentAt" DATETIME,
    "lastError" TEXT NOT NULL DEFAULT '',
    "leaseUntil" DATETIME,
    "leaseToken" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "CareSettings" (
    "id" TEXT NOT NULL PRIMARY KEY DEFAULT 'facility',
    "timezone" TEXT NOT NULL DEFAULT 'America/Los_Angeles',
    "summaryTime" TEXT NOT NULL DEFAULT '21:00',
    "adminEmail" TEXT NOT NULL DEFAULT '',
    "emailEnabled" BOOLEAN NOT NULL DEFAULT false,
    "lastSweepAt" DATETIME,
    "updatedAt" DATETIME NOT NULL
);

-- CreateIndex
CREATE UNIQUE INDEX "CareDocument_storageKey_key" ON "CareDocument"("storageKey");

-- CreateIndex
CREATE INDEX "CareDocument_clientId_documentDate_idx" ON "CareDocument"("clientId", "documentDate");

-- CreateIndex
CREATE INDEX "CareSuggestion_documentId_status_idx" ON "CareSuggestion"("documentId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "CareAction_suggestionId_key" ON "CareAction"("suggestionId");

-- CreateIndex
CREATE INDEX "CareAction_clientId_active_idx" ON "CareAction"("clientId", "active");

-- CreateIndex
CREATE INDEX "CareOccurrence_status_windowEnd_idx" ON "CareOccurrence"("status", "windowEnd");

-- CreateIndex
CREATE UNIQUE INDEX "CareOccurrence_actionId_dueAt_key" ON "CareOccurrence"("actionId", "dueAt");

-- CreateIndex
CREATE UNIQUE INDEX "CareOutcome_occurrenceId_version_key" ON "CareOutcome"("occurrenceId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "CareNotification_key_key" ON "CareNotification"("key");

-- CreateIndex
CREATE INDEX "CareNotification_status_availableAt_idx" ON "CareNotification"("status", "availableAt");
