<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/brand/mercadin-lockup-dark.svg" />
    <img src="assets/brand/mercadin-lockup-light.svg" alt="Mercadin" width="240" />
  </picture>
</p>

<h1 align="center">Mercadin — Simple Guide for Store Owners</h1>

<p align="center">
  You don't need to know how to code to use Mercadin.<br />
  <sub>If you are a developer or technician, see the <a href="README.en.md">technical README</a>.</sub>
</p>

<p align="center">
  <a href="COMECE-AQUI.md"><img src="assets/flags/br.svg" alt="BR" width="18" /> Português</a> · <strong><img src="assets/flags/ca.svg" alt="CA" width="18" /> English</strong>
</p>

---

## What Mercadin does at your counter

- **Fast checkout:** search products, scan barcodes with the camera, sell by weight, and accept Cash (with change), Pix, and Card in the same sale.
- **Inventory that never blocks a sale:** stock updates automatically when you sell. If an item hits zero, it shows a subtle warning, but **never stops the sale**.
- **Works offline:** once opened in your browser, it keeps working on your device even if the internet drops.
- **Free with no monthly fee:** open-source software (Apache-2.0 license). No subscription and no credit card required.
- **Your data stays with you:** sales and products are saved right on your own computer or tablet.

---

## Option 1 — Ask an AI to install it for you (Recommended)

Average time: **5 to 10 minutes**.

1. Open the AI you already use (**Antigravity**, **ChatGPT**, **Gemini**, **Claude**, or **Cursor**).
2. **Copy all the text** inside the box below.
3. **Paste it into the chat**, send it, and follow one step at a time.

```text
I want to install and open Mercadin on my device to use at my neighborhood grocery store.
The official repository is: https://github.com/kamuitonin/mercadin.git

I have little or no technical background. Follow these rules in ALL your replies:
1. Speak in plain, direct English with no technical jargon (if I need to open an app or window, tell me exactly where to click).
2. Skip intros, compliments, and long paragraphs. Go straight to the action.
3. Show only 1 step per message.
4. Always show where we are ("Step X of Y") and how long it will take (in minutes).
5. Use short lists (max 5 items).
6. If you have access to my computer/terminal (like Antigravity, Cursor, or Claude Code), do the install yourself: check that Node.js >= 20 and pnpm exist, download the project, run `pnpm install` and `pnpm dev` (on Windows PowerShell, if `.ps1` script policy blocks it, use `corepack.cmd pnpm`).
7. If you are a chat-only AI (like ChatGPT or Gemini on the web), guide me click by click.
8. Mandatory safety: NEVER ask me for a credit card, NEVER create a paid cloud account, NEVER delete my files, and NEVER ask for my personal passwords.
9. If an error happens, explain it calmly in 1 sentence and ask me only for the first line of the error or a screenshot.
10. Once Mercadin opens in the browser, offer to help me do the first 3 tests: add 1 product, open the register, and make 1 test sale.

Start right now with ONE short question:
What device am I using (Windows, Mac, or phone/tablet) — and can you run commands for me, or should you guide me click by click?
```

> *Tip:* this direct format (1 step at a time, no wall of text, with progress and estimated time) was inspired by [ayghri/i-have-adhd](https://github.com/ayghri/i-have-adhd).

---

## Option 2 — Send it to a trusted friend or technician

If you prefer someone technical to set it up for you, share these links:

- [Technical setup guide (`README.en.md`)](README.en.md)
- [Optional cloud hosting guides (`docs/deploy/`)](docs/deploy/README.md)

---

## Your first 5 minutes in Mercadin

As soon as Mercadin opens in your browser:

1. **Add 1 test product** — go to Products/Inventory, type a name (e.g., "Rice 1kg"), set the price, and click save. *(~2 min)*
2. **Open the cash register** — go to the Cash screen and enter your starting change in the drawer. *(~1 min)*
3. **Make 1 test sale** — go back to the POS screen, pick the product, simulate payment (Cash, Pix, or Card), and finish. *(~2 min)*

That's it! You've seen the full counter flow in action.

---

## Frequently asked questions

**If the internet goes down, do I lose sales?**
No. Mercadin runs directly in your browser with a local database and keeps saving normally even without internet.

**Do I have to pay a monthly fee or enter a credit card?**
No. Mercadin is free and open source. You would only pay if you chose, on your own, to rent an internet server later.

**Where is my data stored?**
By default, it is saved only on the computer or tablet where you opened Mercadin.

**How do I avoid losing my data (backup)?**
Don't clear the browser data/cache where you use Mercadin. If you want a backup copy elsewhere, ask your technician or check [docs/deploy/README.md](docs/deploy/README.md).

**Can I use it on a tablet or phone?**
Yes, it was designed for both computer and tablet screens at the counter. To open it on multiple devices at the same time, ask for help setting up the optional server described in [docs/deploy/README.md](docs/deploy/README.md).
