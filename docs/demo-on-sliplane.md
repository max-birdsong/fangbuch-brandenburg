# A demo on Sliplane (free, 48 hours)

To show ScienceAngler to colleagues before hosting is bought. Sliplane gives one free **demo
server** without a payment method. It is deleted **48 hours after you create it**, with all data,
so create it the day before or the morning of the demo.

The demo runs the real app and server, with one difference: `DEMO_SERVER=1`. Then no email is
sent; the sign-in code appears in the app, already filled in. An orange bar on every screen says
it is a test version. Use made-up entries only: anyone with the address can sign in as anyone.

About 15 minutes.

## Steps

1. **Account:** go to sliplane.io and sign in with GitHub (the account that owns this
   repository). For now this is a personal trial; the real setup later uses IfB accounts
   (see operations.md).
2. **Demo server:** Servers > Create Server, choose the free demo option, location **Germany**,
   type Starter or Base.
3. **Service:** open a project > Deploy App > pick the demo server > Add service > **Repository** >
   `fangbuch-brandenburg`, branch `main`. Sliplane finds the `Dockerfile` by itself.
4. **Before the first deploy, in the service settings:**
   - Make the service **public**, port **8080**.
   - Health check path: `/healthz`.
   - Volume: attach one at `/data` (optional for a 48-hour demo, but then a redeploy empties it).
   - Environment variables (copy, then fill the two marked lines):

     ```
     DEMO_SERVER=1
     APP_URL=https://<the address Sliplane shows for the service>
     ADMIN_EMAILS=<your email, to see Auswertung in the app>
     BACKUP_PASSPHRASE=demo-only-passphrase-not-secret-123
     ```
5. **Deploy.** The first build takes a few minutes (it also runs the tests). When it is green,
   open the address on your phone.
6. **Check:** the orange "test version" bar is there; sign in with any email; log a fishing day;
   with your admin email, Profil > Auswertung shows everyone's entries.

## Showing it

- Send the address to the people trying it. They can add it to their home screen like the real app.
- The shared numbers ("All participants", "What's biting") only appear once 5 people have logged
  entries, so for a full picture ask at least five people to log a day or two at the same water.
- Without sign-in: the welcome screen's "look around first" button shows example data without any
  account.

## Afterwards

Nothing to do: the server and everything on it is deleted after 48 hours. To keep it running
instead, add a payment method and click the countdown on the server > Buy. **Do not turn a demo
server into the real one with `DEMO_SERVER=1` still set:** remove it and set up email first
(operations.md, "First-time setup").
