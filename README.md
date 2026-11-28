# Preddit

Reddit, the way I prefer to use it. Personal jellyware: easy to reshape as my preferences change.

A centered, modern feed on **old.reddit.com**, keeping **Best** sorting. Bigger text without bigger pictures, system/light/dark themes, image lightboxes and galleries, paused videos, and discussion links to regular Reddit with working Back navigation.

Independent project, not affiliated with Reddit. Chrome lists it as **Old Reddit, Modern Feed**.

## Install

1. Keep the extension folder somewhere permanent (extract the ZIP if needed).
2. Open `chrome://extensions`, enable **Developer mode**, and choose **Load unpacked**.
3. Select the folder containing `manifest.json`.
4. Visit **https://old.reddit.com/** at **100%** browser zoom. Use **Appearance** for text size and theme, and Reddit's sorting tabs for **Best**.

No build needed. After updates, reload the extension and refresh Reddit.

## Privacy and Reddit's terms

No extension backend or analytics. Appearance settings stay in local extension storage; media loads from its original hosts. Supplemental Reddit JSON requests use your existing browser session to retrieve media metadata for listed posts.

Local browser restyling is distinct from running a crawler or content service. Whether Reddit's [developer/API requirements](https://support.reddithelp.com/hc/articles/42728983564564) cover the supplemental requests remains unclear: neither a violation nor an exemption has been established. Reddit [says logged-in access is unaffected](https://www.reddit.com/r/modnews/comments/1tq9vxo/protecting_communities_from_scrapers_and_platform/), but that is not blanket authorization. A software license does not resolve service terms.

## License

Original code, documentation, and icons: [0BSD](LICENSE). The [test video](tests/fixtures/README.md) remains **CC BY 3.0**; development dependencies retain their own licenses. Reddit content, players, and trademarks are not relicensed.

## Development

Node.js 20+:

```sh
npm ci
npx playwright install chromium
npm test
```

Tests use an isolated Chromium profile and local fixtures, not a logged-in Reddit account.

And of course, this was built using AI.
