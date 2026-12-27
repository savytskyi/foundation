ALTER TABLE "ChatMessage" ADD COLUMN "requestId" TEXT;

CREATE UNIQUE INDEX "ChatMessage_roomId_senderId_requestId_key"
ON "ChatMessage"("roomId", "senderId", "requestId");

CREATE INDEX "ChatMessage_roomId_createdAt_id_idx"
ON "ChatMessage"("roomId", "createdAt", "id");

DROP INDEX "ChatMessage_roomId_createdAt_idx";
