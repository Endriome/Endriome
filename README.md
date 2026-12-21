# Wyre

Short-form video social site. Node + Express, Postgres (Neon), one static front end.

## Deploy
1. Create a Neon project and copy its connection string.
2. Push this folder to a GitHub repo.
3. On Render: New Web Service from the repo. Build command `npm install`, start command `npm start`.
4. Environment variables on Render:
   - `DATABASE_URL`  Neon connection string
   - `JWT_SECRET`  long random string
   - `BASE_URL`  your site URL, e.g. https://wyre.onrender.com (used in email links)
   - `WYRE_ADMIN_PASSWORD`  creates the admin account `Wyre` on first start
   - Email (verification and 2-step): `SMTP_HOST`, `SMTP_PORT` (587 or 465), `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`
     Resend works well: host smtp.resend.com, port 465, user `resend`, pass = your API key.
5. Tables are created automatically on startup.

## Notes
- Media is stored in Postgres (bytea) so it syncs across devices with no extra service. Upload limit is 100 MB per file.
  For lots of video, move media to Cloudflare R2 or S3 later (only `saveMedia` and `GET /api/media/:id` change).
- Without SMTP settings, emails are printed in the Render logs instead of sent.
