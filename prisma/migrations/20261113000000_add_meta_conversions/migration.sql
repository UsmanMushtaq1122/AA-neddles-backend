CREATE TYPE "MetaConversionStatus" AS ENUM ('PENDING', 'PROCESSING', 'SENT', 'FAILED');

ALTER TABLE "Order"
ADD COLUMN "metaTrackingConsent" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "metaFbp" TEXT,
ADD COLUMN "metaFbc" TEXT,
ADD COLUMN "metaClientIpAddress" TEXT,
ADD COLUMN "metaClientUserAgent" TEXT,
ADD COLUMN "metaPurchaseEventId" TEXT,
ADD COLUMN "metaPurchaseEventTime" INTEGER;

CREATE UNIQUE INDEX "Order_metaPurchaseEventId_key"
ON "Order"("metaPurchaseEventId");

CREATE TABLE "MetaConversionEvent" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "eventName" TEXT NOT NULL,
    "eventTime" INTEGER NOT NULL,
    "eventSourceUrl" TEXT,
    "payload" JSONB NOT NULL,
    "status" "MetaConversionStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastError" TEXT,
    "sentAt" TIMESTAMP(3),
    "orderId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MetaConversionEvent_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "MetaConversionEvent_eventId_key"
ON "MetaConversionEvent"("eventId");

CREATE UNIQUE INDEX "MetaConversionEvent_orderId_eventName_key"
ON "MetaConversionEvent"("orderId", "eventName");

CREATE INDEX "MetaConversionEvent_status_nextAttemptAt_idx"
ON "MetaConversionEvent"("status", "nextAttemptAt");

ALTER TABLE "MetaConversionEvent"
ADD CONSTRAINT "MetaConversionEvent_orderId_fkey"
FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;
