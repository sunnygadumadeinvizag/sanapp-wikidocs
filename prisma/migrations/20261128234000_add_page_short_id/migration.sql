ALTER TABLE "WikiPage" ADD COLUMN "shortId" TEXT;

DO $$
DECLARE
  alphabet CONSTANT TEXT := 'abcdefghijklmnopqrstuvwxyz0123456789';
  rec RECORD;
  candidate TEXT;
  i INT;
  idx INT;
BEGIN
  FOR rec IN SELECT "id" FROM "WikiPage" WHERE "shortId" IS NULL LOOP
    LOOP
      candidate := '';
      FOR i IN 1..10 LOOP
        idx := 1 + floor(random() * 36)::int;
        IF idx > 36 THEN idx := 36; END IF;
        candidate := candidate || substr(alphabet, idx, 1);
      END LOOP;
      EXIT WHEN NOT EXISTS (SELECT 1 FROM "WikiPage" WHERE "shortId" = candidate);
    END LOOP;
    UPDATE "WikiPage" SET "shortId" = candidate WHERE "id" = rec."id";
  END LOOP;
END $$;

ALTER TABLE "WikiPage" ALTER COLUMN "shortId" SET NOT NULL;
CREATE UNIQUE INDEX "WikiPage_shortId_key" ON "WikiPage"("shortId");
