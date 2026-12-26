-- What each office person was last told is waiting, so Telegram only speaks up when something new is added.
ALTER TABLE "telegram_links" ADD COLUMN "todo_seen" JSONB;
