# WalletCard demo video

An end-to-end demo, about 3 minutes long, at 1920×1080, 30 fps, H.264. It is built with [Remotion](https://www.remotion.dev).

1. **Animated opening:** the problem, then WalletCard.
2. **Live recording of the real app on Celo Sepolia, narrated step by step:**
   - landing page and guided tour;
   - connect a Self-verified wallet, verify, get the card, reveal the number;
   - pay a shop 1 USDT, then the repayment schedule;
   - business loan application, lender review and meeting request;
   - proof page.
3. **The real Telegram and Gmail alerts.** The sender address is covered.
4. **Five real Blockscout transaction pages:**
   - the live payment from the recording;
   - the 2% fee;
   - an x402 payment;
   - the Altana session revoke;
   - the lender release.
5. **Animated close:** escrow lock, then a final reveal.

There is no music. The narration uses the offline Windows voice. Subtitles are burned into the video.

## Files

| Path | What |
|---|---|
| `out/walletcard-demo.mp4` | The rendered video |
| `out/walletcard-demo.srt` | Subtitles as a separate file (they are also burned into the video) |
| `VOICEOVER.md` | Narration script |
| `STORYBOARD.md` | Scene-by-scene storyboard with timings |
| `src/script.json` | Narration and on-screen text for the animated scenes |
| `src/live.json` | Narration and caption for each live step |
| `src/steps.json` | Time of each step in the recording |
| `src/scenes.tsx`, `src/live.tsx`, `src/ui.tsx`, `src/Video.tsx` | Animation code |
| `scripts/record.js` | Drives Chrome through the live app (test wallets on Celo Sepolia) and records it |
| `scripts/explorer.js` | Screenshots Blockscout transaction pages |
| `public/live.mp4` | The live recording |
| `public/proof/*.png`, `public/explorer/*.png` | Alert and explorer screenshots |
| `public/voice/*.wav` | Generated narration |

The repository holds the source only. The rendered video, the screen recording, the narration WAVs and the screenshots under `public/` are not committed. They are large, and the raw alert screenshots contain private details. To render again, recreate them with the scripts below. Run `scripts/record.js` against a local service with test wallets, and run `scripts/explorer.js` with transaction hashes.

## Render again

You need Node 22, Windows (for the built-in narrator voice) and Google Chrome.

```bash
cd demo-video
npm install
node scripts/voice.js      # narration WAVs (Microsoft Zira), src/timing.json, src/timing-live.json
node scripts/captions.js   # SRT, storyboard and voiceover docs
npx remotion render src/index.ts WalletCardDemo out/walletcard-demo.mp4 --codec h264 --crf 18 --browser-executable="C:/Program Files/Google/Chrome/Application/chrome.exe"
```

To preview and edit, run `npx remotion studio src/index.ts`.

Each live step is sped up to fit its narration. The video shows the speed whenever it is above 1.3x.

## Accuracy

- Everything runs on the Celo Sepolia testnet, with Self's mock passport. The score is a labelled demo, and card numbers are mock values.
- The 1 USDT payment in the recording is transaction `0x6174…7643` on Celo Sepolia.
- The loan release `0x9f40…8f8f` is a real transaction.
- The alerts are real messages from the testnet build.
- The people in the animated scenes are stylised illustrations, not real customers.
- The video says WalletCard is a hackathon build and not a licensed bank.
