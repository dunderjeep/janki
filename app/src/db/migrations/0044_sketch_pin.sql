-- A sketch can be shown in Porcupin (and so in Scatterbrain) as a pin. The pin
-- holds a PNG rendered from the sketch, re-rendered on every save, so it stays
-- a live picture of the drawing. Deleting the pin only unlinks it.
ALTER TABLE "sketch"."drawings"
  ADD COLUMN "pin_id" text REFERENCES "porcupin"."pins"("id") ON DELETE SET NULL;
