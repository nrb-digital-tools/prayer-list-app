# Prayer Points

A phone app (PWA) to keep track of prayer points.
A PWA is a web app that you add to the iPhone Home Screen.
It works offline. Your data stays on your phone.

**Open the app:** https://nrb-digital-tools.github.io/prayer-list-app/

## How the daily list works
The Pray screen has a **time target** (default 30 minutes a day). Cards keep coming until you reach it.

The order of the cards:
1. **Guaranteed daily** points.
2. **Urgent** points. While a point is urgent, it shows once every day, like a daily point.
3. **Wild cards** (default 2): due points that you prayed for longest ago.
4. Points not prayed for 60 days or more (the hard limit).
5. Then one card at a time:
   - due and overdue points, by score (a follow-up that is due counts as just due, see below);
   - points you tapped **Later**, once each;
   - points that are not due yet, soonest first.
6. When every point has had a turn, a new round starts. Daily and urgent points do not come back the same day.

The score of a point:

    score = time since prayed / target gap

**Prayer time.** Tap **▶ Start** when you begin to pray and **❚❚ Pause** when you stop.
The timer uses the clock, so it keeps counting when the phone locks.
All timer time counts, also on cards you tap **Later**, at most 30 minutes per card.
If the app was away (in the background or closed) for over 10 minutes with the timer running, it asks when you come back:
count all of that time, none of it, or a number of minutes you choose.
Forgot to pause? In Stats, **Fix minutes** sets the minutes of any day, today too.

When you reach the target, you can tap **Keep praying**. It goes on with the same order and never runs out.
You can change the target, wild cards, and hard limit in Settings.

## Other features
- **List points.** Give a point a list (one item per line, for example a list of communities).
  Each time you pray for the point, the next item shows. After the last item, it starts again.
  **Import a list from a file:** in the point form, tap "Import a list from a file" and pick a .txt file (one item per line)
  or a .csv file (pick the columns to use; they are joined with " · "). Then tap "Add to the list" or "Replace the list", and Save.
  **Pray through list:** on the point page, tap "Pray through list" to pray for the items one after another, from the next item.
  Each item you mark Prayed counts as one prayer, and the list moves on. Skip goes to the next item. The timer time counts as usual.
- **Theme.** Light, Dark, or Match phone (Settings > Appearance).
- **Guaranteed daily.** Mark a point "Guaranteed daily". It shows first, once every day, outside the rotation.
- **Keep praying.** When the session is done, tap "Keep praying" to get one more point at a time.
- **Stats and streak.** Minutes per day, week, and month, and a daily streak. Open Stats from Settings, or tap the 🔥 streak on the Pray screen. Minutes come from the Start / Pause timer (up to 30 min per card).
- **Updates.** Add dated notes to one point, so you do not need a new point each time.
  All updates stay on the card until you remove them. Remove asks: "Answered" (kept, and listed on the Answered tab) or "Delete".
  A new update makes the point due at once, as if a full goal gap has passed. Editing an update does not.
- **Previous card.** Tap "← Previous card" to show an earlier card from today again. Tap it again to go further back.
  Prayed on a card you already prayed adds the new time to that prayer; it does not count twice. "Back to current card" returns.
- **Follow-up schedule.** An answered prayer comes up for praise 1 and 2 weeks, then 1, 3, 6, and 12 months after the answer.
  An answered update does the same: its point comes up, and the card shows the answered update.
  For a seed sown or a gift, choose "Follow-up schedule" in "How often?" and pick a start date. Such a point comes up only on the schedule.
  The card shows a chip, for example "Praise · 3 months since answered". Prayed ends that step. A missed step does not pile up.
  After the last step, the schedule stops. Change the steps in Settings (w = weeks, m = months, y = years, for example "1w, 2w, 1m, 3m, 6m, 1y").
- **Urgent.** Tap "Urgent" on a card or on the point page. Choose how long: 7 days (default), 3 days, 2 weeks, 1 month,
  another number of days, or "Until I remove it". An urgent point shows every day, right after the daily points, until it ends.

## Run it on your computer
1. Install Node.js 20 or newer.
2. Run `npm install`.
3. Run `npm run dev`. Open the address it prints.
4. Run `npm test` to run the tests.

## Put it on your iPhone
1. On your iPhone, open https://nrb-digital-tools.github.io/prayer-list-app/ in Safari.
2. Tap Share, then "Add to Home Screen".
3. Open the app from the Home Screen icon. **Enter your real points in this app, not in Safari.**
   Safari and the Home Screen app keep separate data.

## Deploy
Each push to `main` builds the app and publishes it to GitHub Pages (`.github/workflows/deploy.yml`).
It takes about 2 minutes. The repo setting Settings > Pages > Source must be "GitHub Actions".

## Keep your data safe
- Your data is only on your phone. Deleting the Home Screen icon can erase it.
- The app reminds you to back up when your last backup is over 7 days old.
- Tap "Back up now". Choose "Save to Files" (iCloud Drive is a good place). The file name has the date, for example `prayer-backup-2026-12-11.json`. Delete old backups in Files now and then.
- To restore, use "Restore from backup" on the Pray screen (when empty) or in Settings.

## Scripture
The Pray screen shows one verse about prayer each day (`src/lib/verses.ts`). To add a verse, add a line to the list.

Scripture quotations are from the ESV® Bible (The Holy Bible, English Standard Version®), © 2001 by Crossway, a publishing ministry of Good News Publishers. Used by permission. All rights reserved.
