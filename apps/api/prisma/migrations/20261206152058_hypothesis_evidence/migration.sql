/*
  Warnings:

  - You are about to drop the column `observationIds` on the `HypothesisResult` table. All the data in the column will be lost.

*/
-- AlterTable
ALTER TABLE "HypothesisResult" DROP COLUMN "observationIds",
ADD COLUMN     "refuteIds" TEXT[],
ADD COLUMN     "supportIds" TEXT[];
