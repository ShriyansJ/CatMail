<img src="web/icon.svg" width="64" height="64" alt="">

# CatMail

An inbox that shows only the emails that need you. An AI on your own computer reads your mail, puts what matters in order and drafts replies in your style. It's free, and nothing sends until you press Send.

## Start it

Double-click `Start CatMail.cmd`. The download from the website has everything it needs. If you got the code from GitHub instead, install [Node.js](https://nodejs.org) 24 or newer first, and it sets itself up the first time. CatMail stops by itself about two minutes after you close its window.

Choose **Look around with sample emails** to try it without connecting anything. Sample emails are made up and never sent.

## The free AI

The first time it opens, CatMail looks at your computer's memory, graphics card and free space, and suggests the best AI model for it. There are four, from 1.3 GB for a computer with 8 GB of memory to 14.4 GB for one with 32 GB. You can pick another. It downloads once, then works without the internet. Change it any time in Settings, under AI.

CatMail closes the model a few minutes after it has nothing to do, so it doesn't hold on to your memory.

## Connect your email

- **Gmail:** press Connect Gmail and follow the four steps. Google has you create your own key, which takes a couple of minutes.
- **Outlook:** press Connect Outlook. Microsoft asks for a free Azure account first.

Prefer Claude? Settings has an optional paid switch that uses your own Anthropic key. CatMail never uses it unless you turn it on.

## Privacy

- Mail, sign-ins and keys are encrypted in `%LOCALAPPDATA%\CatMail`, and the key to them is locked to your Windows account.
- With the free AI, the text of your emails goes nowhere. The app talks to your email provider, and to GitHub and Hugging Face once to download the model.
- The app only answers to this computer. If you switch to Claude, the text of recent emails is sent to Anthropic.
- Keys stay in the local server and are never sent to the window.
- Pictures in emails stay blocked until you ask for them, because they can tell a sender you opened the email.

## For developers

`npm install`, then `npm start` runs it and `npm test` checks it. The window tests use the Chrome or Edge already installed. `npm run site` builds the download for the website, which works from any web host. Set `CATMAIL_DATA` to keep data somewhere else and `CATMAIL_PORT` to change the port.

| Folder | What is in it |
| --- | --- |
| `server` | Mail providers, the AI, encrypted storage and the local web server |
| `web` | The window |
| `test` | Tests, with stand-ins for Google, Microsoft and the AI |
| `website` | The page people download CatMail from |
| `design` | The first design prototype |

Design rules from [unslop](https://github.com/heydamir/unslop) by Damir Sokolovsky (@heydamir), CC BY 4.0.

The free AI runs on [llama.cpp](https://github.com/ggml-org/llama.cpp) (MIT). Models keep their own licences, and each download is checked against a fixed fingerprint.
