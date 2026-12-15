BEGIN;

ALTER TABLE "Observation" ADD COLUMN "excluded" BOOLEAN NOT NULL DEFAULT false;

-- После удаления исследования в ответах модели не должны оставаться его цитаты.
ALTER TABLE "LlmCall" DROP CONSTRAINT "LlmCall_runId_fkey",
    ADD CONSTRAINT "LlmCall_runId_fkey" FOREIGN KEY ("runId") REFERENCES "Run"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;

COMMIT;
