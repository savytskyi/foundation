-- AlterTable
ALTER TABLE "OneTimePurchase" ADD COLUMN     "attribution" JSONB;

-- AlterTable
ALTER TABLE "Subscription" ADD COLUMN     "attribution" JSONB;

-- AlterTable
ALTER TABLE "Transaction" ADD COLUMN     "attribution" JSONB;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "attribution" JSONB;
