-- A pin can be marked NSFW, which the board blurs until asked to show it.
-- A pin is animated when its stored file has more than one frame (a GIF or an
-- animated WebP); the board then shows the file itself, since the thumbnail
-- is a still JPEG of the first frame.
ALTER TABLE "porcupin"."pins"
  ADD COLUMN "nsfw" boolean NOT NULL DEFAULT false,
  ADD COLUMN "animated" boolean NOT NULL DEFAULT false;
