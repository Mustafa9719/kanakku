# Setup guide (about 30 minutes, on a laptop)

Part A alone gives you a working app on one device. Part B adds login and sync.

## Part A: put the app online with GitHub Pages

1. Unzip `kanakku-app.zip`.
2. On github.com, create a new repository named `kanakku`. Choose **Public**: free GitHub Pages needs it. Your money entries are never stored there, only the code.
3. Open the repository, choose **Add file > Upload files**, and drag in everything from **inside** the unzipped folder. Commit.
4. Go to **Settings > Pages**. Under Source choose **Deploy from a branch**, then branch `main`, folder `/ (root)`. Save.
5. After a minute or two the app opens at `https://YOUR-GITHUB-NAME.github.io/kanakku/`.
6. On the phone, open that link in Chrome, then menu > **Add to Home screen** > **Install**.

## Part B: login and sync with Supabase

1. On supabase.com create a new project. Pick the Mumbai region if offered. Save the database password somewhere safe.
2. Open **SQL Editor**, paste all of `supabase/schema.sql` and press **Run**.
3. Go to **Authentication > Users > Add user** and create two users with email and password. Tick the option to confirm the email automatically.
4. In the Authentication settings, turn off **Allow new users to sign up**.
5. Back in **SQL Editor**, run the last block of `schema.sql` (remove the `--` at the start of each line) with your two emails and names. The word in `family` must be the same for both, for example `home`: then you see each other's **Shared** entries. Only people in this list can use the database.
6. Copy two values: the **Project URL** and the **Publishable key** (Settings > API Keys, or the Connect button).
7. On GitHub open `config.js`, press the pencil, and paste both between the quotes. Then open `sw.js` and raise `VERSION` by one (for example 2 becomes 3). Commit both.
8. Open the app again. When it says a new version is ready, press **Update**. Then go to **More > Sync** and sign in.

### Adding someone who should be apart, such as a friend

1. **Authentication > Users > Add user**.
2. In **SQL Editor** run the "Someone else" block at the end of `schema.sql` with that email. Leave `family` empty (`null`).

You and this person then see nothing of each other in the app. But the owner of the Supabase project can always read every row in the dashboard. Someone who wants a database that nobody else can read should make their own copy of this project with their own free Supabase account: follow Part A and B.

The publishable key is meant to be public. **Never** put the secret or service_role key in any file.

## Part C: bring in your history

1. In Money Manager, make a fresh backup file.
2. In Kanakku open **More > Import from Money Manager**. Choose your private setup file first, then the backup.
3. Compare the balances shown with Money Manager, then press **Import now**. Do this on one device only: sync carries it to the others.
4. Go through **Needs checking**. When you correct one entry, tap **Change all** to fix the others with the same note.
5. Open **More > Plan** and check the amounts and dates.

Until you switch fully, keep typing in Money Manager only, and import a new backup once a week. Changes you made in Kanakku are kept.

## Good to know

- Supabase pauses a free project after about a week with little activity. Your entries stay on your devices. To resume: Supabase dashboard > the project > **Resume project**.
- Save a backup file monthly: More > Backup and export.
