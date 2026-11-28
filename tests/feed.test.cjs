'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require('playwright');

const extension = path.resolve(__dirname, '..');
const artifacts = process.env.SCREENSHOT_DIR;
let context;
let fixture;
const photo = `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="600" viewBox="0 0 1000 600"><rect width="1000" height="600" fill="#c7b39a"/><rect y="400" width="1000" height="200" fill="#927963"/><ellipse cx="500" cy="430" rx="250" ry="45" fill="#705e50"/><ellipse cx="500" cy="325" rx="185" ry="130" fill="#e0a35d"/><path d="M360 245 L355 90 L450 183 M550 183 L645 90 L640 245" fill="#e0a35d"/><path d="M377 200 L374 132 L420 188 M580 188 L625 132 L623 200" fill="#bc7973"/><path d="M411 278 Q440 260 467 278 M533 278 Q562 260 591 278" fill="none" stroke="#453c36" stroke-width="12" stroke-linecap="round"/><path d="M480 315 L520 315 L500 335 Z" fill="#bc7973"/><path d="M500 335 Q475 357 454 339 M500 335 Q525 357 546 339" fill="none" stroke="#453c36" stroke-width="5"/><path d="M330 320 L435 333 M328 350 L433 349 M565 333 L670 320 M567 349 L672 350" stroke="#f9dfb7" stroke-width="4"/><rect x="410" y="420" width="180" height="25" rx="12" fill="#eed3a5"/></svg>`;
const gallery = {
  name: 't3_gallery',
  gallery_data: { items: [{ media_id: 'second', caption: 'Weekend mode: on' }, { media_id: 'first', caption: 'Productivity: off' }] },
  media_metadata: {
    first: { status: 'valid', e: 'Image', s: { u: 'https://i.redd.it/gallery-a.jpg?width=1200&amp;format=pjpg' } },
    second: { status: 'valid', e: 'Image', s: { u: 'https://i.redd.it/gallery-b.jpg' } },
  },
};
const metadata = {
  data: { children: [
    { data: { name: 't3_text', is_self: true } },
    { data: { name: 't3_video', is_video: true, preview: { images: [{ source: { url: 'https://i.redd.it/video-still.jpg' } }] } } },
    { data: gallery },
  ] },
};

before(async () => {
  fixture = await fs.readFile(path.join(__dirname, 'fixtures', 'feed.html'), 'utf8');
  context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    headless: true,
    viewport: { width: 1440, height: 1100 },
    colorScheme: 'dark',
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
  });
  if (artifacts) await fs.mkdir(artifacts, { recursive: true });
});

after(async () => { await context?.close(); });

async function openFeed(options = {}) {
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  let fail = options.fail;
  const mediaRequests = [];
  if (options.youtubeHTML) await page.route('https://www.youtube.com/embed/**', (route) => route.fulfill({ contentType: 'text/html', body: options.youtubeHTML }));
  const videoMarkup = `<style>video{display:block;width:100%;height:100%}button{position:absolute;bottom:12px;left:16px;padding:10px 22px;background:#192329;color:#fff;border:1px solid #aaa;border-radius:24px;font:16px sans-serif}</style><video ${options.customPlayer ? '' : 'controls'} autoplay muted preload="auto" src="https://v.redd.it/test/movie.webm"></video>`;
  await page.route('https://www.redditmedia.com/**', (route) => route.fulfill({
    contentType: 'text/html',
    body: options.embedHTML || `<!doctype html><style>html,body,#player{margin:0;background:#000;height:100%}</style><div id="player"></div><script>
      const root = ${options.shadowPlayer ? 'document.querySelector("#player").attachShadow({mode:"open"})' : 'document.querySelector("#player")'};
      root.innerHTML = ${JSON.stringify(videoMarkup)};
      const video=root.querySelector('video');
      let playing=false;
      const control=document.createElement('button');
      const update=(value)=>{playing=value;control.textContent=value?'Pause':'Play';};
      if (${Boolean(options.customPlayer)}) {
        root.append(control);
        video.addEventListener('play',()=>update(true));
        video.addEventListener('pause',()=>update(false));
        control.addEventListener('click',()=>{
          if(playing){video.pause();update(false);}
          else {update(true);video.play().catch(()=>{});}
        });
      }
      video.addEventListener('canplay',()=>{update(true);video.play().catch(()=>{});},{once:true});
    </script>`,
  }));
  await page.route('https://v.redd.it/test/movie.webm', (route) => route.fulfill({
    path: path.join(__dirname, 'fixtures', 'movie.webm'), contentType: 'video/webm',
  }));
  await page.route('https://i.redd.it/**', async (route) => {
    if (options.brokenImage && route.request().url().includes('gallery-b.jpg')) {
      await route.fulfill({ status: 404, body: 'Unavailable image' });
      return;
    }
    const imagePath = process.env.SAMPLE_PHOTO;
    if (imagePath) await route.fulfill({ path: imagePath, contentType: 'image/jpeg' });
    else await route.fulfill({ body: photo, contentType: 'image/svg+xml' });
  });
  await page.route('https://old.reddit.com/**', async (route) => {
    if (route.request().url().includes('/by_id/')) {
      mediaRequests.push(route.request().url());
      if (fail) { fail = false; await route.fulfill({ status: 429, body: 'Rate limited' }); }
      else await route.fulfill({ json: options.metadata || metadata });
    } else await route.fulfill({ contentType: 'text/html', body: options.html || fixture });
  });
  await page.goto(`https://old.reddit.com${options.pathname || '/'}`);
  if (!options.unstyled) {
    await page.waitForSelector('.rm-card');
    await page.locator('.rm-settings summary').click();
    await page.locator('#rm-theme').selectOption('system');
    await setSize(page, 20);
    await page.locator('.rm-settings summary').click();
  }
  return { page, errors, mediaRequests };
}

async function setSize(page, size) {
  const slider = page.locator('#rm-text-size');
  await slider.focus();
  await slider.press('Home');
  for (let i = 16; i < size; i++) await slider.press('ArrowRight');
}

async function waitFor(page, fn) { await page.waitForFunction(fn); }
async function screenshot(target, name) {
  if (artifacts) await target.screenshot({ path: path.join(artifacts, `${name}.png`) });
}

test('centers the original feed, retains sorting/pagination, and opens images without navigation', async () => {
  const { page, errors } = await openFeed();
  try {
    assert.deepEqual(await page.locator('#siteTable > .thing').evaluateAll((nodes) => nodes.map((n) => n.dataset.fullname)), ['t3_cat', 't3_gallery', 't3_text', 't3_video', 't3_hidden']);
    assert.equal(await page.locator('.rm-sort .selected a').textContent(), 'best');
    assert.equal(await page.locator('.rm-sort a').first().getAttribute('href'), '/best/');
    assert.equal(await page.locator('.rm-sort a').last().getAttribute('href'), '/top/?t=week');
    assert.equal(await page.locator('.nextprev a').getAttribute('href'), '/?count=25&after=t3_hidden');
    const feed = await page.locator('.content').boundingBox();
    assert.ok(Math.abs(feed.x - (1440 - feed.width) / 2) < 1);
    const first = page.locator('.rm-card').first();
    assert.equal(await first.locator('a.title').getAttribute('href'), 'https://www.reddit.com/r/cats/comments/cat/working_hard/');
    assert.equal(await first.locator('.rm-source').getAttribute('href'), 'https://i.redd.it/cat.jpg');
    const title = await first.locator('p.title').boundingBox();
    const tagline = await first.locator('.tagline').boundingBox();
    assert.ok(tagline.y + tagline.height <= title.y, 'Metadata should be above the title, even inside .top-matter');
    assert.ok((await first.locator('.midcol').boundingBox()).width < 200, 'Votes should be compact rather than a full-width bar');
    assert.equal(await first.locator('.expando-button').isVisible(), false);
    await waitFor(page, () => document.querySelector('.rm-feed-image')?.naturalWidth > 0);
    await screenshot(page, 'dark-feed');
    const url = page.url();
    await first.locator('.rm-image-button').click();
    assert.equal(page.url(), url);
    assert.ok(await page.locator('dialog').isVisible());
    assert.equal(await page.locator('.rm-lightbox-bottom a').first().getAttribute('href'), 'https://www.reddit.com/r/cats/comments/cat/working_hard/');
    await page.keyboard.press('Escape');
    await waitFor(page, () => !document.querySelector('dialog').open);
    assert.ok(await first.locator('.rm-image-button').evaluate((n) => n === document.activeElement));
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('uses OS theme, persists manual overrides, and changes only text size', async () => {
  const { page, errors } = await openFeed();
  try {
    const background = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    assert.equal(await background(), 'rgb(14, 17, 19)');
    await page.emulateMedia({ colorScheme: 'light' });
    assert.equal(await background(), 'rgb(246, 247, 248)');
    await page.emulateMedia({ colorScheme: 'dark' });
    const firstImage = page.locator('.rm-feed-image').first();
    await waitFor(page, () => document.querySelector('.rm-feed-image')?.naturalWidth > 0);
    const before = await firstImage.boundingBox();
    const beforeText = await page.locator('a.title').first().evaluate((n) => parseFloat(getComputedStyle(n).fontSize));
    await page.locator('.rm-settings summary').click();
    await page.locator('#rm-theme').selectOption('light');
    await setSize(page, 26);
    const after = await firstImage.boundingBox();
    assert.equal(after.width, before.width);
    assert.equal(after.height, before.height);
    assert.ok(await page.locator('a.title').first().evaluate((n) => parseFloat(getComputedStyle(n).fontSize)) > beforeText);
    assert.equal(await background(), 'rgb(246, 247, 248)');
    await screenshot(page, 'light-appearance');
    await page.reload();
    await waitFor(page, () => document.documentElement.dataset.rmTheme === 'light');
    assert.equal(await page.locator('#rm-text-size').inputValue(), '26');
    const second = await context.newPage();
    await second.route('https://old.reddit.com/**', (route) => route.request().url().includes('/by_id/') ? route.fulfill({ json: metadata }) : route.fulfill({ body: fixture, contentType: 'text/html' }));
    await second.route('https://i.redd.it/**', (route) => route.fulfill({ body: photo, contentType: 'image/svg+xml' }));
    await second.goto('https://old.reddit.com/r/aww/');
    await waitFor(second, () => document.documentElement.dataset.rmTheme === 'light');
    assert.equal(await second.locator('#rm-text-size').inputValue(), '26');
    await page.locator('.rm-settings summary').click();
    await page.locator('#rm-theme').selectOption('dark');
    await waitFor(second, () => document.documentElement.dataset.rmTheme === 'dark');
    await second.close();
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('galleries retain media order, support preview and keyboard navigation, and decode URLs', async () => {
  const { page, errors, mediaRequests } = await openFeed();
  try {
    const card = page.locator('[data-fullname="t3_gallery"]');
    assert.equal(await card.locator('.rm-video-badge').count(), 0, 'A gallery expander using the video class is not a video');
    await card.locator('.rm-image-button').waitFor();
    assert.equal(await card.locator('.rm-feed-image').getAttribute('src'), 'https://i.redd.it/gallery-b.jpg');
    await card.getByRole('button', { name: 'Next preview' }).click();
    assert.equal(await card.locator('.rm-feed-image').getAttribute('src'), 'https://i.redd.it/gallery-a.jpg?width=1200&format=pjpg');
    await card.locator('.rm-image-button').click();
    assert.match(await page.locator('.rm-caption').textContent(), /^2 \/ 2 · Productivity: off$/);
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.locator('.rm-lightbox-image').getAttribute('src'), 'https://i.redd.it/gallery-b.jpg');
    await waitFor(page, () => document.querySelector('.rm-lightbox-image')?.naturalWidth > 0);
    await screenshot(page, 'gallery-lightbox');
    await page.keyboard.press('ArrowLeft');
    assert.match(await page.locator('.rm-caption').textContent(), /^2 \/ 2/);
    await page.getByRole('button', { name: 'Close image viewer' }).click();
    assert.ok(mediaRequests.every((url) => url.includes('/by_id/')));
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('keeps native vote/save/video actions and gates sensitive images', async () => {
  const { page, errors } = await openFeed();
  try {
    const first = page.locator('[data-fullname="t3_cat"]');
    await first.getByRole('button', { name: 'upvote', exact: true }).click();
    assert.ok(await first.evaluate((n) => n.classList.contains('likes')));
    await first.locator('.save-button').click();
    assert.equal(await first.locator('.save-button').textContent(), 'unsave');
    const video = page.locator('[data-fullname="t3_video"]');
    await video.scrollIntoViewIfNeeded();
    await video.locator('.expando iframe').waitFor();
    assert.equal(await video.locator('.expando-button').isVisible(), false);
    assert.ok(await video.locator('.expando').isVisible());
    assert.ok(await video.getByText('▶ Video', { exact: true }).isVisible());
    assert.equal(await video.locator('.rm-image-button').count(), 0);
    const hidden = page.locator('[data-fullname="t3_hidden"]');
    assert.equal(await hidden.locator('.rm-feed-image').count(), 0);
    await hidden.getByRole('button', { name: 'Sensitive media · Click to reveal' }).click();
    assert.equal(await hidden.locator('.rm-feed-image').getAttribute('src'), 'https://i.redd.it/hidden.jpg');
    await page.getByRole('button', { name: 'Reddit tools', exact: true }).click();
    assert.ok(await page.locator('#header-bottom-right').isVisible());
    assert.ok(await page.locator('#sr-header-area').isVisible());
    assert.ok(await page.getByRole('textbox', { name: 'Search Reddit' }).isVisible());
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('API failures keep direct images/links usable and offer a working retry', async () => {
  const html = fixture.replace('data-gallery="true"', 'data-gallery="true" data-native-empty="true"');
  const { page, errors } = await openFeed({ html, fail: true });
  try {
    const card = page.locator('[data-fullname="t3_gallery"]');
    await card.getByRole('button', { name: 'Retry', exact: true }).waitFor();
    assert.ok(await page.locator('[data-fullname="t3_cat"] .rm-image-button').isVisible());
    assert.equal(await card.locator('.rm-source').getAttribute('href'), 'https://www.reddit.com/gallery/gallery');
    await card.getByRole('button', { name: 'Retry', exact: true }).click();
    await card.locator('.rm-image-button').waitFor();
    assert.equal(await card.locator('.rm-gallery-controls span').textContent(), '1 / 2');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('subreddit/narrow layouts remain centered and newly appended posts are enhanced once', async () => {
  const { page, errors } = await openFeed({ pathname: '/r/aww/top/?t=week' });
  try {
    assert.equal(await page.locator('.rm-feed-header, .rm-brand-note, .rm-feed h1').count(), 0);
    assert.equal(await page.locator('.rm-feed').evaluate((node) => /Same feed\.|OLD REDDIT, MODERN FEED/.test(node.textContent)), false);
    await page.setViewportSize({ width: 430, height: 1000 });
    await waitFor(page, () => document.querySelector('.rm-feed-image')?.naturalWidth > 0);
    const bounds = await page.locator('.content').boundingBox();
    assert.ok(Math.abs(bounds.x - (430 - bounds.width) / 2) < 1);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await screenshot(page, 'narrow-feed');
    await page.evaluate((html) => {
      const original = new DOMParser().parseFromString(html, 'text/html');
      const item = original.querySelector('[data-fullname="t3_cat"]').cloneNode(true);
      item.dataset.fullname = 't3_added';
      document.querySelector('#siteTable').append(item);
    }, fixture);
    await page.locator('[data-fullname="t3_added"] .rm-media').waitFor({ state: 'attached' });
    await page.locator('[data-fullname="t3_added"]').scrollIntoViewIfNeeded();
    await waitFor(page, () => document.querySelector('[data-fullname="t3_added"] .rm-feed-image')?.naturalWidth > 0);
    assert.equal(await page.locator('[data-fullname="t3_added"] .rm-media').count(), 1);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('comment, profile, and search pages are not restyled', async () => {
  for (const pathname of ['/r/cats/comments/cat/working_hard/', '/user/test/', '/search/?q=cat', '/prefs/']) {
    const { page } = await openFeed({ pathname, unstyled: true });
    try {
      assert.equal(await page.locator('.rm-toolbar').count(), 0);
      assert.equal(await page.locator('html').evaluate((n) => n.classList.contains('rm-enabled')), false);
    } finally { await page.close(); }
  }
});

test('crossposted galleries respect parent spoilers and render only safe image URLs and plain captions', async () => {
  const parent = structuredClone(gallery);
  parent.spoiler = true;
  parent.gallery_data.items.unshift({ media_id: 'unsafe' });
  parent.media_metadata.unsafe = { status: 'valid', e: 'Image', s: { u: 'javascript:alert(1)' } };
  parent.gallery_data.items[1].caption = '<img src=x onerror=alert(1)>';
  const { page, errors } = await openFeed({ metadata: { data: { children: [{ data: { name: 't3_gallery', crosspost_parent_list: [parent] } }] } } });
  try {
    const card = page.locator('[data-fullname="t3_gallery"]');
    await card.getByRole('button', { name: 'Sensitive media · Click to reveal' }).waitFor();
    assert.equal(await card.locator('.rm-feed-image').count(), 0);
    await card.getByRole('button', { name: 'Sensitive media · Click to reveal' }).click();
    assert.equal(await card.locator('.rm-gallery-controls span').textContent(), '1 / 2');
    await card.locator('.rm-image-button').click();
    assert.equal(await page.locator('.rm-caption').textContent(), '1 / 2 · <img src=x onerror=alert(1)>');
    assert.equal(await page.locator('.rm-caption img').count(), 0);
    assert.equal(await page.locator('.rm-lightbox-image').getAttribute('src'), 'https://i.redd.it/gallery-b.jpg');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('a failed gallery preview does not prevent viewing the next image', async () => {
  const { page, errors } = await openFeed({ brokenImage: true });
  try {
    const card = page.locator('[data-fullname="t3_gallery"]');
    await card.scrollIntoViewIfNeeded();
    await card.locator('.rm-media-fallback').waitFor();
    await card.getByRole('button', { name: 'Next preview' }).click();
    await waitFor(page, () => {
      const img = document.querySelector('[data-fullname="t3_gallery"] .rm-feed-image');
      return img?.naturalWidth > 0 && !img.hidden;
    });
    assert.equal(await card.locator('.rm-media-fallback').isVisible(), false);
    assert.equal(await card.locator('.rm-gallery-controls span').textContent(), '2 / 2');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('legacy Reddit controls and the video surface each start playback with one click', async () => {
  const embedHTML = await fs.readFile(path.join(__dirname, 'fixtures', 'legacy-player.html'), 'utf8');
  for (const target of ['button', 'video']) {
    const { page, errors } = await openFeed({ embedHTML });
    try {
      const card = page.locator('[data-fullname="t3_video"]');
      await card.scrollIntoViewIfNeeded();
      const controls = card.frameLocator('iframe');
      const video = controls.locator('video');
      await video.evaluate((v) => v.readyState >= 2 || new Promise((resolve) => v.addEventListener('loadeddata', resolve, { once: true })));
      await page.waitForTimeout(500);
      assert.ok(await video.evaluate((v) => v.paused && v.currentTime < .1));
      await controls.getByRole('button', { name: 'Play', exact: true }).waitFor();
      await controls.locator(target).click();
      await video.evaluate((v) => new Promise((resolve) => {
        const check = () => { if (v.currentTime > .25) { v.removeEventListener('timeupdate', check); resolve(); } };
        v.addEventListener('timeupdate', check);
        check();
      }));
      assert.equal(await video.evaluate((v) => v.paused), false);
      await controls.getByRole('button', { name: 'Pause', exact: true }).click();
      assert.equal(await video.evaluate((v) => v.paused), true);
      await controls.getByRole('button', { name: 'Play', exact: true }).click();
      assert.equal(await video.evaluate((v) => v.paused), false);
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  }
});

for (const shadowPlayer of [false, true]) test(`native videos load paused despite autoplay and play after user input (${shadowPlayer ? 'shadow' : 'regular'} player)`, async () => {
  const { page, errors, mediaRequests } = await openFeed({ fail: true, shadowPlayer, customPlayer: true });
  try {
    const card = page.locator('[data-fullname="t3_video"]');
    await card.scrollIntoViewIfNeeded();
    await card.locator('.expando iframe').waitFor({ timeout: 2500 });
    assert.equal(await card.locator('.rm-media-note').count(), 0);
    assert.ok(mediaRequests.every((url) => !url.includes('t3_video')));
    const player = card.frameLocator('iframe').locator('video');
    await player.waitFor();
    await player.evaluate((video) => video.readyState >= 2 || new Promise((resolve) => video.addEventListener('loadeddata', resolve, { once: true })));
    await page.waitForTimeout(2000);
    assert.ok(await player.evaluate((video) => video.paused && video.currentTime < .1), 'Autoplay and scripted play must be stopped before user interaction');
    const controls = card.frameLocator('iframe');
    await controls.getByRole('button', { name: 'Play', exact: true }).waitFor({ timeout: 2500 });
    assert.equal(await card.locator('.expando-button').isVisible(), false);
    assert.ok(await card.getByText('▶ Video', { exact: true }).isVisible());
    await page.mouse.move(0, 0);
    if (!shadowPlayer) await screenshot(card, 'paused-video');
    await controls.getByRole('button', { name: 'Play', exact: true }).click();
    await player.evaluate((video) => new Promise((resolve) => {
      const check = () => { if (video.currentTime > .25) { video.removeEventListener('timeupdate', check); resolve(); } };
      video.addEventListener('timeupdate', check);
      check();
    }));
    assert.ok(await player.evaluate((video) => video.videoWidth > 0 && !video.paused));
    await controls.getByRole('button', { name: 'Pause', exact: true }).click();
    assert.ok(await player.evaluate((video) => video.paused));
    await controls.getByRole('button', { name: 'Play', exact: true }).click();
    assert.ok(await player.evaluate((video) => !video.paused), 'One click must resume after a manual pause too');
    await page.goto('https://www.redditmedia.com/mediaembed/standalone');
    await page.locator('video').evaluate((video) => new Promise((resolve) => {
      const check = () => { if (video.currentTime > .25) { video.removeEventListener('timeupdate', check); resolve(); } };
      video.addEventListener('timeupdate', check);
      check();
    }));
    assert.ok(await page.locator('video').evaluate((video) => !video.paused), 'Standalone players must not be modified');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('sensitive videos require an explicit reveal instead of auto-opening', async () => {
  const html = fixture.replace('class="thing link unvoted" data-fullname="t3_video"', 'class="thing link unvoted spoiler" data-fullname="t3_video"');
  const { page, errors } = await openFeed({ html });
  try {
    const card = page.locator('[data-fullname="t3_video"]');
    await card.scrollIntoViewIfNeeded();
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.equal(await card.locator('.expando').isVisible(), false);
    assert.equal(await card.locator('iframe').count(), 0);
    await card.getByRole('button', { name: 'Sensitive media · Click to reveal' }).click();
    await card.locator('iframe').waitFor();
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('flair fits its text at default and large sizes, and native text expands without controls', async () => {
  const { page, errors } = await openFeed();
  try {
    const text = page.locator('[data-fullname="t3_text"]');
    await text.scrollIntoViewIfNeeded();
    await text.getByText('An expanded text post, without an extra click.').waitFor();
    assert.equal(await text.locator('.expando-button').isVisible(), false);
    for (const width of [1440, 430]) {
      await page.setViewportSize({ width, height: 1100 });
      if (width === 430) {
        await page.locator('.rm-settings summary').click();
        await page.locator('#rm-theme').selectOption('light');
        await setSize(page, 28);
        await page.locator('.rm-settings summary').click();
      }
      const card = page.locator('[data-fullname="t3_video"]');
      await card.scrollIntoViewIfNeeded();
      const fits = await card.locator('.linkflairlabel').evaluate((flair) => {
        const range = document.createRange();
        range.selectNodeContents(flair);
        const text = range.getBoundingClientRect();
        const box = flair.getBoundingClientRect();
        return text.top >= box.top && text.bottom <= box.bottom && text.width <= box.width;
      });
      assert.ok(fits, `Flair text must not be clipped at ${width}px`);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await page.mouse.move(0, 0);
      if (width === 430) await screenshot(card, 'large-text-light-video');
    }
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('titles, comments and lightbox discussions navigate in this tab, and Back restores the feed and scroll', async () => {
  const { page, errors } = await openFeed({ pathname: '/best/?count=25&after=t3_previous' });
  try {
    await page.route('https://www.reddit.com/r/**', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><h1>Normal Reddit discussion</h1>' }));
    const feedURL = page.url();
    const tabs = context.pages().length;
    for (const kind of ['title', 'comments', 'lightbox']) {
      const card = page.locator(`[data-fullname="${kind === 'lightbox' ? 't3_gallery' : 't3_video'}"]`);
      await card.scrollIntoViewIfNeeded();
      await card.locator(kind === 'lightbox' ? '.rm-image-button' : 'iframe').waitFor();
      const scroll = await page.evaluate(() => scrollY);
      let link = card.locator(kind === 'comments' ? 'a.comments' : 'a.title');
      if (kind === 'lightbox') {
        await card.locator('.rm-image-button').click();
        link = page.getByRole('link', { name: 'Open discussion' });
      }
      const leavingScroll = await page.evaluate(() => scrollY);
      await link.click();
      await page.waitForURL('https://www.reddit.com/r/**');
      assert.equal(context.pages().length, tabs, 'Discussion should not open another tab');
      assert.ok(await page.getByRole('heading', { name: 'Normal Reddit discussion' }).isVisible());
      await page.goBack();
      await page.waitForSelector('.rm-card');
      assert.equal(page.url(), feedURL);
      await page.waitForFunction((expected) => Math.abs(scrollY - expected) < 2, scroll, { timeout: 2500 }).catch(async (error) => {
        throw new Error(`${kind}: expected scroll ${scroll}; before departure ${leavingScroll}; actual ${await page.evaluate(() => scrollY)}. ${error.message}`);
      });
      // A bfcache restoration may retain an open lightbox, just like native history.
      if (await page.locator('dialog[open]').count()) await page.keyboard.press('Escape');
    }
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('external pages show their destination without previews or metadata, while post links stay on Reddit', async () => {
  const destinations = ['https://www.news.example.org/story/an-interesting-article?edition=eu&lang=en', 'https://reddit.com.news.example.org/a-longer-page-about-something-interesting', 'https://images.example.org/photo.png'];
  const posts = destinations.map((url, index) => `<div class="thing link" data-fullname="t3_external${index}" data-url="${url.replaceAll('&', '&amp;')}" data-permalink="/r/example/comments/external${index}/discussion/">
    <div class="midcol"><div class="score unvoted">123</div></div><div class="entry">
    <p class="title"><a class="title" href="${url.replaceAll('&', '&amp;')}">${index ? 'A page with a longer external address' : 'An interesting article from an external site'}</a></p>
    <p class="tagline">submitted 2 hours ago to <a class="subreddit" href="/r/example/">r/example</a></p>
    ${index === 0 ? '<div class="expando-button collapsed image"></div><div class="expando" style="display:none"><img src="https://i.redd.it/article-preview.jpg"></div>' : ''}
    <ul class="flat-list buttons"><li><a class="comments" href="/r/example/comments/external${index}/discussion/">42 comments</a></li><li><a href="#">save</a></li></ul>
    </div></div>`).join('');
  const html = fixture.replace('<div id="siteTable" class="sitetable linklisting">', `<div id="siteTable" class="sitetable linklisting">${posts}`);
  await context.route('https://www.news.example.org/**', (route) => route.fulfill({ contentType: 'text/html', body: '<h1>External article</h1>' }));
  try {
    for (const fail of [true, false]) {
      const { page, errors, mediaRequests } = await openFeed({ html, fail });
      try {
        const first = page.locator('[data-fullname="t3_external0"]');
        const links = page.locator('.rm-external-link');
        await links.first().waitFor({ timeout: 2500 });
        assert.equal(await links.count(), 2);
        assert.equal(await first.locator('.rm-external-link strong').textContent(), 'news.example.org');
        for (let i = 0; i < 2; i++) {
          const card = page.locator(`[data-fullname="t3_external${i}"]`);
          assert.equal(await card.locator('.rm-external-link').getAttribute('href'), destinations[i]);
          assert.equal(await card.locator('.rm-external-link').evaluate((link) => link.textContent.includes(link.href)), true);
          assert.equal(await card.locator('.rm-media, .rm-media-note, .rm-retry, .rm-source').count(), 0);
          assert.equal(await card.locator('a.title').getAttribute('href'), `https://www.reddit.com/r/example/comments/external${i}/discussion/`);
        }
        assert.equal(await first.locator('.expando').isVisible(), false);
        assert.equal(await page.locator('[data-fullname="t3_external2"] .rm-image-button').count(), 1, 'Direct external images retain their viewer');
        await page.locator('[data-fullname="t3_gallery"] .rm-media, [data-fullname="t3_gallery"] .rm-retry, [data-fullname="t3_gallery"] .gallery-preview').first().waitFor({ state: 'attached' });
        assert.ok(mediaRequests.every((url) => !/t3_external[012]/.test(url)));
        if (fail) {
          await screenshot(first, 'external-links-dark');
          await page.setViewportSize({ width: 430, height: 1100 });
          await page.locator('.rm-settings summary').click();
          await page.locator('#rm-theme').selectOption('light');
          await setSize(page, 28);
          await page.locator('.rm-settings summary').click();
          assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
          await screenshot(first, 'external-links-large-light');
          assert.equal(await page.locator('.rm-settings').evaluate((node) => node.open), false, 'Appearance must be closed before clicking a destination');
          const [popup] = await Promise.all([page.waitForEvent('popup'), first.locator('.rm-external-link').click()]);
          await popup.waitForLoadState();
          assert.equal(popup.url(), destinations[0]);
          assert.ok(await popup.getByRole('heading', { name: 'External article' }).isVisible());
          await popup.close();
          assert.equal(new URL(page.url()).hostname, 'old.reddit.com');
          await page.route('https://www.reddit.com/r/**', (route) => route.fulfill({ contentType: 'text/html', body: '<h1>Reddit discussion</h1>' }));
          await first.locator('a.title').click();
          await page.waitForURL('https://www.reddit.com/r/example/comments/external0/discussion/');
          assert.ok(await page.getByRole('heading', { name: 'Reddit discussion' }).isVisible());
        }
        assert.deepEqual(errors, []);
      } finally { await page.close(); }
    }
  } finally { await context.unroute('https://www.news.example.org/**'); }
});

test('usable native galleries open the first full image without a media error when JSON fails', async () => {
  for (const destination of ['https://www.reddit.com/gallery/gallery', 'https://www.reddit.com/r/food/comments/gallery/sample_gallery/']) {
    const html = fixture.replace('<div class="expando-button collapsed selftext"></div>', '').replace('data-url="https://www.reddit.com/gallery/gallery"', `data-url="${destination}"`);
    const { page, errors, mediaRequests } = await openFeed({ html, fail: true });
    try {
      const gallery = page.locator('[data-fullname="t3_gallery"]');
      await page.locator('.rm-settings summary').click();
      await gallery.scrollIntoViewIfNeeded();
      await gallery.getByText('This second paragraph should remain visible below the gallery.').waitFor({ timeout: 2500 });
      assert.equal(await page.locator('.rm-settings').evaluate((node) => node.open), true, 'Auto-opening a gallery must not dismiss Appearance');
      await page.keyboard.press('Escape');
      assert.equal(await gallery.locator('.gallery-tiles, .gallery-preview').count(), 0);
      assert.equal(await gallery.locator('.rm-feed-image').getAttribute('src'), 'https://i.redd.it/gallery-b.jpg');
      assert.equal(await gallery.locator('.rm-gallery-controls span').textContent(), '1 / 2');
      assert.equal(await gallery.locator('.rm-media-note, .rm-retry').count(), 0);
      assert.equal(await gallery.locator('.rm-video-badge, iframe').count(), 0);
      await waitFor(page, () => document.querySelector('[data-fullname="t3_gallery"] .rm-feed-image')?.naturalWidth > 0);
      await screenshot(gallery, 'gallery-fallback');
      await gallery.getByRole('button', { name: 'Next preview', exact: true }).click();
      assert.equal(await gallery.locator('.rm-feed-image').getAttribute('src'), 'https://i.redd.it/gallery-a.jpg');
      await page.locator('.rm-settings summary').click();
      await setSize(page, 22);
      await page.locator('.rm-settings summary').click();
      assert.equal(await gallery.locator('.rm-feed-image').getAttribute('src'), 'https://i.redd.it/gallery-a.jpg', 'Preference changes must not reset gallery selection');
      await gallery.locator('.rm-image-button').click();
      assert.equal(await page.locator('.rm-caption').textContent(), '2 / 2 · Second image caption');
      await page.keyboard.press('Escape');
      if (destination.includes('/comments/')) {
        await page.setViewportSize({ width: 430, height: 1100 });
        await page.locator('.rm-settings summary').click();
        await page.locator('#rm-theme').selectOption('light');
        await setSize(page, 28);
        await page.locator('.rm-settings summary').click();
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        await screenshot(gallery, 'gallery-fallback-large-light');
      }
      const text = page.locator('[data-fullname="t3_text"]');
      assert.equal(await text.locator('.rm-media, .rm-media-note, .rm-retry, .rm-external-link').count(), 0);
      assert.ok(mediaRequests.every((url) => !url.includes('t3_text')));
      await screenshot(text, 'text-only');
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  }
});

test('long text is clamped across paragraphs and scales with headlines without enlarging media', async () => {
  const paragraph = 'The library was supposed to close at six, but one reading lamp was still glowing in the far corner. I had already checked the doors when I noticed a book on the return desk. Its pages were warm, and a handwritten note was tucked between the chapters. Someone had underlined a sentence I was certain had not been there yesterday.';
  const body = Array.from({ length: 8 }, (_, index) => `<p>${index === 0 ? '<strong>After the last reader left.</strong> ' : ''}${paragraph}</p>`).join('');
  const html = fixture.replace('An expanded text post, without an extra click.', body).replace('What tiny thing always makes your day better?', 'The book that would not stay on its shelf');
  const { page, errors } = await openFeed({ html });
  try {
    const card = page.locator('[data-fullname="t3_text"]');
    const image = page.locator('.rm-feed-image').first();
    await waitFor(page, () => document.querySelector('.rm-feed-image')?.naturalWidth > 0);
    const imageBefore = await image.boundingBox();
    const titleBefore = await card.locator('a.title').evaluate((node) => parseFloat(getComputedStyle(node).fontSize));
    for (const { width, size, theme, shot } of [
      { width: 1440, size: 20, theme: 'dark', shot: 'text-preview-dark' },
      { width: 1440, size: 16, theme: 'dark' },
      { width: 430, size: 28, theme: 'light', shot: 'text-preview-large-light' },
    ]) {
      await page.setViewportSize({ width, height: 1100 });
      await page.locator('.rm-settings summary').click();
      await page.locator('#rm-theme').selectOption(theme);
      await setSize(page, size);
      await page.locator('.rm-settings summary').click();
      await card.scrollIntoViewIfNeeded();
      await card.locator('.expando').waitFor();
      const bodyMetrics = await card.locator('.md').evaluate((node) => {
        const box = node.getBoundingClientRect();
        const lines = new Set();
        for (const p of node.querySelectorAll('p')) {
          const range = document.createRange();
          range.selectNodeContents(p);
          for (const rect of range.getClientRects()) if (rect.top >= box.top && rect.top < box.bottom) lines.add(Math.round(rect.top));
        }
        return { lines: lines.size, size: parseFloat(getComputedStyle(node.querySelector('p')).fontSize) };
      });
      assert.ok(Math.abs(bodyMetrics.size - size * .9) < .1, 'Body text must follow the text-size preference, not the old fixed-size form');
      assert.equal(bodyMetrics.lines, 10, 'Clamp the whole article to ten visible text lines, not each paragraph separately');
      await card.getByRole('link', { name: 'Continue reading →', exact: true }).waitFor();
      assert.ok(await card.getByRole('link', { name: '85 comments' }).isVisible(), 'Actions must remain outside the clamped body');
      const titleSize = await card.locator('a.title').evaluate((node) => parseFloat(getComputedStyle(node).fontSize));
      if (width === 1440) assert.ok(Math.abs(titleSize / titleBefore - size / 20) < .01, 'Body and headline should scale proportionally at the same viewport width');
      if (width === 1440) {
        const bounds = await image.boundingBox();
        assert.equal(bounds.width, imageBefore.width);
        assert.equal(bounds.height, imageBefore.height);
      }
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      if (shot) await screenshot(card, shot);
    }
    const feedURL = page.url();
    await page.route('https://www.reddit.com/r/**', (route) => route.fulfill({ contentType: 'text/html', body: '<h1>Full text discussion</h1>' }));
    const tabs = context.pages().length;
    await card.getByRole('link', { name: 'Continue reading →', exact: true }).click();
    await page.waitForURL('https://www.reddit.com/r/AskReddit/comments/text/question/');
    assert.equal(context.pages().length, tabs);
    assert.ok(await page.getByRole('heading', { name: 'Full text discussion' }).isVisible());
    await page.goBack();
    await page.waitForURL(feedURL);
    await card.getByRole('link', { name: 'Continue reading →', exact: true }).waitFor();
    await card.locator('.md').evaluate((node) => { node.textContent = 'A short post does not need a continuation link.'; });
    await card.locator('.rm-read-more').waitFor({ state: 'hidden' });
    await screenshot(card, 'text-short');
    for (const count of [10, 11]) {
      await card.locator('.md').evaluate((node, count) => { node.innerHTML = `<p>${Array.from({ length: count }, (_, i) => `Line ${i + 1}.`).join('<br>')}</p>`; }, count);
      await card.locator('.rm-read-more').waitFor({ state: count === 10 ? 'hidden' : 'visible' });
    }
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('a fixed-size nested Shorts embed fills a centered portrait player at desktop and narrow widths', async () => {
  // Reproduce Reddit's fixed-size portrait wrapper with a synthetic video ID.
  const embedHTML = '<!doctype html><style>*{margin:0;padding:0}</style><iframe width="113" height="200" src="https://www.youtube.com/embed/testShort01?feature=oembed&enablejsapi=1" frameborder="0" allowfullscreen title="Portrait video fixture"></iframe>';
  const html = fixture.replace('data-url="https://v.redd.it/example"', 'data-url="https://www.youtube.com/shorts/testShort01"');
  const youtubeHTML = '<!doctype html><meta charset="utf-8"><style>html,body{margin:0;height:100%;background:#18252c;color:#fff;font:16px sans-serif;display:grid;place-items:center}button{font:inherit;border:1px solid #aaa;border-radius:30px;background:#263b46;color:#fff;padding:20px}p{text-align:center}</style><div><p>Shorts sizing test</p><button aria-label="Play">▶ Play</button></div>';
  const { page, errors } = await openFeed({ html, embedHTML, youtubeHTML });
  try {
    const card = page.locator('[data-fullname="t3_video"]');
    await card.scrollIntoViewIfNeeded();
    const frame = card.locator('.expando > iframe');
    await frame.waitFor();
    await page.waitForFunction(() => document.querySelector('[data-fullname="t3_video"] .expando > iframe')?.style.aspectRatio, null, { timeout: 2500 });
    for (const width of [1440, 430]) {
      await page.setViewportSize({ width, height: 1100 });
      await card.scrollIntoViewIfNeeded();
      const outer = await frame.boundingBox();
      const inner = await card.frameLocator('iframe').locator('iframe').boundingBox();
      assert.ok(Math.abs(outer.width / outer.height - 113 / 200) < .01);
      assert.ok(outer.height <= 620 && outer.height > 450, 'The portrait player must not remain at 113×200');
      assert.ok(Math.abs(inner.width - outer.width) < 2 && Math.abs(inner.height - outer.height) < 2, 'The nested YouTube frame must fill the Reddit frame');
      const expando = await card.locator('.expando').boundingBox();
      assert.ok(Math.abs(outer.x + outer.width / 2 - expando.x - expando.width / 2) < 1, 'Portrait video should be centered');
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await card.frameLocator('iframe').frameLocator('iframe').getByRole('button', { name: 'Play', exact: true }).waitFor();
      await screenshot(card, width === 1440 ? 'shorts-desktop' : 'shorts-narrow');
    }
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('Reddit discussion-link video crossposts get a badge from confirmed media, not their expander class', async () => {
  const html = fixture.replace('data-url="https://v.redd.it/example"', 'data-url="https://www.reddit.com/r/funny/comments/original/fun/"');
  const crosspostMetadata = structuredClone(metadata);
  const post = crosspostMetadata.data.children.find((post) => post.data.name === 't3_video');
  post.data = { name: 't3_video', crosspost_parent_list: [post.data] };
  const { page, errors } = await openFeed({ html, metadata: crosspostMetadata });
  try {
    const card = page.locator('[data-fullname="t3_video"]');
    await card.scrollIntoViewIfNeeded();
    await card.locator('.rm-video-badge').waitFor();
    await card.locator('.expando iframe').waitFor();
    assert.equal(await card.locator('.rm-image-button').count(), 0, 'A video still preview must not become a photo post');
    assert.equal(await card.locator('.rm-video-badge').count(), 1);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
