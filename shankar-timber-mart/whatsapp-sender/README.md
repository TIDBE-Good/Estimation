# WhatsApp sender

Sends the app's WhatsApp messages from the shop's own WhatsApp number: the daily follow-ups, chat messages typed in
the app, and estimate / invoice PDFs. It also brings customers' replies and the ✓ / ✓✓ / blue ✓✓ ticks back into the
app. The number is linked once by scanning a QR code, the same way WhatsApp Web is linked.

## App on the shop computer

Nothing to do. The app starts this program by itself (it needs [Node.js](https://nodejs.org) LTS). Open
**Settings → WhatsApp** and scan the QR code.

## App online (Vercel)

Vercel runs the app only while a page is asking for something, so it cannot keep WhatsApp connected. The sender runs
on a computer that **stays on**, and connects to the online app over the internet. All the WhatsApp features of the
online app work while it runs. Messages wait while it is off and go out when it is back.

1. In the online app, open **Settings → WhatsApp** as admin and press **Make sender key**. Copy the **app address**
   and the **key** (the key is shown only once).
2. Run the sender on one of the computers below.
3. Back in **Settings → WhatsApp**, the QR code appears within a few seconds. Scan it with the company phone:
   **WhatsApp → ⋮ / Settings → Linked devices → Link a device**.

Run only **one** sender for the online app. Making a new key stops the old sender.

### On a Windows computer that stays on (the shop computer)

1. Install [Node.js](https://nodejs.org) LTS.
2. Copy this `whatsapp-sender` folder to the computer.
3. Double-click **`start-sender.bat`**. The first time, it installs what it needs and asks for the app address and
   the key. Keep the window open; minimising it is fine.
4. To start it with Windows: press `Win + R`, type `shell:startup`, and put a shortcut to `start-sender.bat` there.

The computer must be on and online for messages to go. Set Windows not to sleep.

### On a cloud server (always on, no shop computer needed)

Use the `Dockerfile` in this folder on any host that runs Docker containers all the time and has a lasting disk
(Railway, Render with a disk, Fly.io with a volume, or a small VPS):

- **Root directory / build context:** `shankar-timber-mart/whatsapp-sender`
- **Environment variables:** `APP_URL` = the app address, `SENDER_KEY` = the key
- **Disk / volume:** mounted at `/data`. The WhatsApp login is kept there, so the phone stays linked across restarts.
- It is a background worker: it needs no public port or web address.

On a Linux server without Docker: `sh start-sender.sh` (asks for the address and key the first time).

## Files

| File | What it is |
| --- | --- |
| `sender.mjs` | the sender |
| `sender.config.json` | app address and key saved by `--setup` (private, not in git) |
| `auth/` | the WhatsApp login (private, not in git). Deleting it unlinks the phone. |
| `sent-log.json` | messages already sent, so none goes twice |
| `online-data/` | where `start-sender.bat` / `start-sender.sh` keep the files above, apart from a local app's own |
