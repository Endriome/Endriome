# Endriome setup guide

You will connect four free services. Each does one job:

- **GitHub** holds the code.
- **Neon** is the database: accounts, comments, likes, chats.
- **Render** runs the website.
- **Cloudflare R2** stores videos and pictures. You can skip it at first.

Go one part at a time. Keep a private note open and paste each value into it as you get it. Never put these values on GitHub or send them to anyone. Buttons on these sites move around sometimes, so look for the closest match.

**Already running the old Wyre site?** Do Part 1 into your existing repository, do Part 4 for email, then add the new values in Part 5. Keep the same `DATABASE_URL` and your accounts, videos and comments carry over. The Wyre admin account is renamed to `Endriome` with the same password. Everyone has to sign in again once.

---

## Part 1: Put the code on GitHub

1. Sign in at github.com.
2. Unzip `endriome.zip` and open the `endriome` folder. You should see `server.js`, `package.json`, a `lib` folder and a `public` folder.
3. New site: click **+** at the top right, then **New repository**. Name it `endriome`, choose **Private**, click **Create repository**, then click **uploading an existing file**.
   Old Wyre site: open that repository, then **Add file**, then **Upload files**.
4. Drag in everything that is **inside** the `endriome` folder, including the `lib` and `public` folders. Do not drag the outer folder itself.
5. Click **Commit changes**.
6. Check: `package.json`, `lib` and `public` show on the first page of the repository.

Updating the old site? Files that are no longer used, like `public/app.js`, can stay. They do nothing.

## Part 2: The database (Neon)

1. Sign up at neon.com and create a project named `endriome`.
2. Click **Connect** and copy the connection string. It starts with `postgresql://`.
3. Save it as `DATABASE_URL`.

The site makes its own tables.

## Part 3: More space for videos (Cloudflare R2, optional)

Without this, videos go into Neon, which fills up after about 500 MB. R2 gives you 10 GB free. Cloudflare asks for a card and only charges if you go over the free amount.

1. Sign up at cloudflare.com and open **R2 Object Storage**. Add a payment method when asked.
2. Click **Create bucket** and name it `endriome-media`. Save that name as `R2_BUCKET`.
3. Open the bucket, then **Settings**. Under **Public Development URL**, click **Enable**. Copy the address like `https://pub-abc123.r2.dev`. Save it as `R2_PUBLIC_URL`.
4. Go back to the R2 overview. Copy the **Account ID**. Save it as `R2_ACCOUNT_ID`.
5. Open **Manage API Tokens** and create a token with **Object Read & Write** for that bucket.
6. Copy the two values it shows. The secret appears only once. Save them as `R2_ACCESS_KEY_ID` and `R2_SECRET_ACCESS_KEY`.

Already have a bucket from the Wyre guide? Keep using it with the same values. Old files stay where they are.

## Part 4: Email (verification, 2-step, password resets)

**The old guide's Gmail steps could not work.** Render's free plan blocks the ports normal email uses. This way goes around that. It uses a small script in your own Google account, costs nothing, and sends to up to 100 people a day.

People who get these emails will see the address they came from. If you do not want to show your personal address, make a new Gmail account just for Endriome and use that one here.

1. Sign in to the Gmail account you want to send from, then go to **script.google.com** and click **New project**.
2. Delete what is there. Open `email-script.gs` from the `endriome` folder, copy all of it, and paste it in.
3. Click the save icon. Then click the gear on the left, scroll to **Script Properties**, and click **Add script property**. Name it `SECRET`, paste a long random password as the value, and save. Keep that password as `EMAIL_SCRIPT_SECRET`.
4. Go back to the code (the `< >` icon). In the menu next to **Run**, pick **test**, then click **Run**.
5. Google asks for permission. Pick your account. You will see "Google hasn't verified this app" because you made it yourself. Click **Advanced**, then **Go to (project name)**, then **Allow**. A test email lands in your inbox.
6. Click **Deploy**, then **New deployment**. Click the gear, then **Web app**. Set:
   - Execute as: **Me**
   - Who has access: **Anyone**
7. Click **Deploy** and copy the **Web app URL**. It ends in `/exec`. Save it as `EMAIL_SCRIPT_URL`.

"Anyone" is needed so your website can reach the script. The secret password is what stops other people from using it.

If you change the script later, use **Deploy**, then **Manage deployments**, then the pencil, and pick **New version**. The URL stays the same.

**Other choices:** Brevo works with `BREVO_API_KEY` and `MAIL_FROM`. Resend works with `RESEND_API_KEY` and `MAIL_FROM`, but needs a web domain you own.

## Part 5: Run the site (Render)

1. Sign up at render.com with your GitHub account.
2. Click **New**, then **Web Service**, and pick your repository. (Old Wyre site: open the service you already have and skip to step 4.)
3. Set Language to **Node**, Build Command to `npm install`, Start Command to `npm start`, Instance Type to **Free**.
4. Under **Environment**, add these:

| Name | Value | Needed? |
|---|---|---|
| `DATABASE_URL` | From Part 2 | Yes |
| `ADMIN_PASSWORD` | The password you want for the Endriome account | Yes |
| `EMAIL_SCRIPT_URL` | From Part 4 | For email |
| `EMAIL_SCRIPT_SECRET` | From Part 4 | For email |
| `R2_BUCKET`, `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_PUBLIC_URL` | From Part 3 | For R2, all five |

5. Create or save. Wait for the log to say **Endriome is running**. The same line tells you if R2 and email are on.
6. Open the address at the top of the page.

You can delete `JWT_SECRET` and any `SMTP_` values from the old site. They are not used now. If you have an old `BASE_URL`, make sure it is still your site's real address, because it is used in email links.

The free plan sleeps when nobody visits, so the first load after a quiet time can take about a minute.

## Part 6: First things to do

1. Sign in with the username `Endriome` and your `ADMIN_PASSWORD`.
2. Open **Staff**, then **Overview**, and click **Send test email**. If it arrives, email works.
3. Go to **Settings**, then **Site Settings**, and verify the Endriome account's email.
4. Upload a short video.
5. On an iPhone or iPad, open the site in Safari, tap **Share**, then **Add to Home Screen**. The new logo shows up as the icon. Delete the old Wyre bookmark first, because it keeps the old icon.

## Part 7: Switch on Rio, the AI (optional)

Rio's account makes itself. To let Rio answer `?Rio` questions, connect Cloudflare's AI. It is free up to a daily limit, which is hundreds of short questions, and needs no card. When a day's free amount runs out, Rio says to try again later. It starts over at midnight UTC.

1. Sign in at dash.cloudflare.com. Open **AI**, then **Workers AI**.
2. Click **Use REST API**, then **Create a Workers AI API Token**. Leave the settings as they are and create it.
3. Copy the token. Save it as `CLOUDFLARE_AI_TOKEN`.
4. Copy the **Account ID** on the same page. Save it as `CLOUDFLARE_ACCOUNT_ID`.
5. In Render, open **Environment**, add both, and save.
6. The log should say **Rio: on**. Comment `?Rio What is the capital of the USA?` on a video to try it.

The log also names the AI that answered each question. If it says Rio did not get an answer, the reason is on the same line.

Rio sends only the question to Cloudflare, not who asked it, and picks a few search words from it to look up on Wikipedia. Rio cannot see other messages. It can know newer facts this way, but not breaking news. AI makes mistakes, and Rio's profile says so.

## Part 8: Switch on the GIF finder (optional)

1. Go to partner.klipy.com and make an account.
2. Open **API Keys** and click **Add Platform**. Pick **Web**, name it Endriome, and use your site's address.
3. Create the key and copy it.
4. In Render, open **Environment**, click **Edit**, and add a variable named `KLIPY_KEY` with the key as its value. Click **Save, rebuild, and deploy**.
5. The log should say **GIF finder: on**. A **GIF** button now shows next to the picture button in chats and comments.

A new key is in testing mode, which allows 100 searches an hour for the whole site. For no limit, open the three-dot menu on the key and pick **Request Production**. KLIPY asks for a screen recording of the finder working.

GIFs load straight from KLIPY, which is one of its rules, so they use none of your storage. It also means KLIPY can see the internet address (IP) of people who see a GIF. The key can be seen by people who are signed in, which is normal for this kind of key. Endriome always asks for KLIPY's strictest content filter. You can also block words in the KLIPY Partner Panel.

## Part 9: Make calls work on every network (optional)

Calls work on most home internet and phone connections with no setup. Some school, work and mobile networks block direct calls. A relay fixes that:

1. In Cloudflare, open **Realtime**, then **TURN**, and create a TURN key. The first 1,000 GB each month are free.
2. Add `CLOUDFLARE_TURN_KEY_ID` and `CLOUDFLARE_TURN_TOKEN` in Render.

People in a call connect straight to each other, so someone technical could see the internet address (IP) of the other person. Only friends and group members can call each other.

## Terms of Service

Staff can change the terms in **Staff**, then **Terms**. Saving asks everyone to read and agree again before they can keep using the site. The version the site starts with is a plain-language draft, not legal advice.

## If something goes wrong

- **The site does not start:** open **Logs** in Render and read the last lines. It is usually a missing or mistyped `DATABASE_URL`.
- **Test email fails:** the URL must end in `/exec`, access must be **Anyone**, and the secret must match exactly in both places. Check spam too.
- **Uploads fail with R2 on:** check all five R2 values and that the token allows **Object Read & Write**.
- **Videos upload but do not play:** check `R2_PUBLIC_URL` and that the public address is enabled. Some iPhone videos also do not play in every browser. Setting the iPhone camera to **Most Compatible** (Settings, Camera, Formats) fixes that for new videos.
- **You forgot the Endriome password:** set `ADMIN_PASSWORD` to a new one and add `ADMIN_RESET` with the value `yes`. Let it restart, sign in, then delete `ADMIN_RESET`.
- **Rio says it is not switched on or could not answer:** check both Rio values in Render, then look for a line starting with "Rio could not answer" in the log.
- **A call says "Cannot connect on this network":** do Part 9, or try another network.
- **Upload size:** the limit is 100 MB per file, or 500 MB with R2 on. Add `MAX_UPLOAD_MB` to change it.
