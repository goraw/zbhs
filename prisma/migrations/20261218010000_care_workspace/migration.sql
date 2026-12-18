-- CreateTable
CREATE TABLE "CareResidentProfile" (
    "clientId" TEXT NOT NULL PRIMARY KEY,
    "room" TEXT NOT NULL DEFAULT '',
    "careSummary" TEXT NOT NULL DEFAULT '',
    "diet" TEXT NOT NULL DEFAULT '',
    "mobility" TEXT NOT NULL DEFAULT '',
    "allergies" TEXT NOT NULL DEFAULT '',
    "fallRisk" TEXT NOT NULL DEFAULT 'UNKNOWN',
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "CareResidentProfile_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "CareHandoff" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "clientId" TEXT,
    "staffId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "shift" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "followUp" BOOLEAN NOT NULL DEFAULT false,
    "resolvedAt" DATETIME,
    "resolvedBy" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CareHandoff_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "CareHandoff_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "CareHandoffAcknowledgement" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "handoffId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CareHandoffAcknowledgement_handoffId_fkey" FOREIGN KEY ("handoffId") REFERENCES "CareHandoff" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "CareHandoffAcknowledgement_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "CareHandoff_date_clientId_idx" ON "CareHandoff"("date", "clientId");

-- CreateIndex
CREATE INDEX "CareHandoff_followUp_resolvedAt_idx" ON "CareHandoff"("followUp", "resolvedAt");

-- CreateIndex
CREATE UNIQUE INDEX "CareHandoffAcknowledgement_handoffId_userId_key" ON "CareHandoffAcknowledgement"("handoffId", "userId");
