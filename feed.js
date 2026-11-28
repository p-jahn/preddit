(() => {
  'use strict';

  // Deliberately leave comments, profiles, search, settings, and moderation alone.
  if (!/^\/(?:r\/[^/]+\/)?(?:(?:best|hot|new|rising|controversial|top)\/?)?$/.test(location.pathname)) return;
  const listing = document.querySelector('#siteTable');
  if (!listing?.querySelector(':scope > .thing.link')) return;

  const root = document.documentElement;
  const savedScroll = history.state?.redditModernScroll;
  history.scrollRestoration = 'manual';
  window.addEventListener('pagehide', () => {
    history.replaceState({ ...history.state, redditModernScroll: scrollY }, '');
  });
  const defaults = { theme: 'system', textSize: 20 };
  let preferences = { ...defaults };
  const cards = new Map();
  const pending = new Set();
  let requestTimer;
  window.addEventListener('message', (event) => {
    if (!['https://www.redditmedia.com', 'https://www.reddit.com', location.origin].includes(event.origin) || event.data?.type !== 'reddit-modern-embed-size') return;
    const ratio = event.data.width / event.data.height;
    if (!Number.isFinite(ratio) || ratio <= 0) return;
    const frame = [...listing.querySelectorAll('.rm-card .expando iframe')].find((frame) => frame.contentWindow === event.source);
    if (!frame) return;
    frame.style.aspectRatio = String(ratio);
    frame.style.width = `min(100%, ${620 * ratio}px)`;
    frame.style.height = 'auto';
  });
  // Open Reddit's own media as its card approaches the viewport.
  // This uses the page's existing expando data/handler, not the metadata API.
  const mediaObserver = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      const expander = entry.target.querySelector('.expando-button.collapsed');
      if (expander && (!entry.target.classList.contains('rm-has-images') || entry.target.classList.contains('rm-native-gallery'))) expander.click();
      mediaObserver.unobserve(entry.target);
    }
  }, { rootMargin: '200px' });

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function button(className, text, label = text) {
    const node = element('button', className, text);
    node.type = 'button';
    node.setAttribute('aria-label', label);
    return node;
  }

  function safeURL(value) {
    if (!value) return null;
    try {
      const url = new URL(value.replaceAll('&amp;', '&'), location.origin);
      return ['https:', 'http:'].includes(url.protocol) ? url.href : null;
    } catch { return null; }
  }

  function applyPreferences() {
    const theme = ['system', 'light', 'dark'].includes(preferences.theme) ? preferences.theme : defaults.theme;
    const size = Number(preferences.textSize);
    preferences = { theme, textSize: Number.isFinite(size) ? Math.min(28, Math.max(16, size)) : defaults.textSize };
    root.dataset.rmTheme = preferences.theme;
    root.style.setProperty('--rm-text-size', `${preferences.textSize}px`);
    themeSelect.value = preferences.theme;
    sizeInput.value = preferences.textSize;
    sizeOutput.value = `${preferences.textSize}px`;
  }

  function savePreferences() {
    applyPreferences();
    chrome.storage.local.set({ redditModern: preferences }).catch(() => {
      saveStatus.textContent = 'Could not save. These settings still apply to this page.';
    });
  }

  const toolbar = element('header', 'rm-toolbar');
  const toolbarInner = element('div', 'rm-toolbar-inner');
  const brand = element('a', 'rm-brand', 'reddit');
  brand.href = '/';
  brand.setAttribute('aria-label', 'Old Reddit home');
  const tools = button('rm-tools-toggle', 'Reddit tools');
  tools.setAttribute('aria-expanded', 'false');
  tools.addEventListener('click', () => {
    const shown = root.classList.toggle('rm-show-tools');
    tools.setAttribute('aria-expanded', String(shown));
  });
  const settings = element('details', 'rm-settings');
  const summary = element('summary', '', 'Appearance');
  const panel = element('div', 'rm-settings-panel');
  const themeLabel = element('label', '', 'Theme');
  const themeSelect = element('select');
  themeSelect.id = 'rm-theme';
  themeLabel.htmlFor = themeSelect.id;
  for (const [value, label] of [['system', 'System default'], ['dark', 'Dark'], ['light', 'Light']]) {
    const option = element('option', '', label);
    option.value = value;
    themeSelect.append(option);
  }
  themeSelect.addEventListener('change', () => {
    preferences.theme = themeSelect.value;
    savePreferences();
  });
  const sizeLabel = element('label', '', 'Text size');
  const sizeOutput = element('output');
  const sizeInput = element('input');
  sizeInput.type = 'range';
  sizeInput.id = 'rm-text-size';
  sizeInput.min = '16';
  sizeInput.max = '28';
  sizeInput.step = '1';
  sizeLabel.htmlFor = sizeInput.id;
  sizeOutput.htmlFor = sizeInput.id;
  sizeInput.addEventListener('input', () => {
    preferences.textSize = Number(sizeInput.value);
    savePreferences();
  });
  const saveStatus = element('p', 'rm-setting-note', 'Text grows. Images stay the same size.');
  saveStatus.setAttribute('role', 'status');
  panel.append(element('h2', '', 'Appearance'), themeLabel, themeSelect, sizeLabel, sizeOutput, sizeInput, saveStatus);
  settings.append(summary, panel);
  toolbarInner.append(brand, tools, settings);
  toolbar.append(toolbarInner);

  const sortNav = element('nav', 'rm-sort');
  sortNav.setAttribute('aria-label', 'Feed sorting');
  // Move, rather than rebuild, Reddit's real sorting links (including selected state).
  const originalTabs = document.querySelector('#header .tabmenu');
  if (originalTabs) sortNav.append(originalTabs);
  listing.before(sortNav);
  listing.closest('.content')?.classList.add('rm-feed');
  document.body.prepend(toolbar);
  root.classList.add('rm-enabled');
  applyPreferences();
  chrome.storage.local.get('redditModern').then(({ redditModern }) => {
    preferences = { ...defaults, ...redditModern };
    applyPreferences();
  }).catch(() => {});
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.redditModern) {
      preferences = { ...defaults, ...changes.redditModern.newValue };
      applyPreferences();
    }
  });
  document.addEventListener('click', (event) => {
    if (event.isTrusted && !settings.contains(event.target)) settings.open = false;
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') settings.open = false;
  });

  const dialog = element('dialog', 'rm-lightbox');
  dialog.setAttribute('aria-label', 'Image viewer');
  const lightboxTop = element('div', 'rm-lightbox-top');
  const lightboxTitle = element('h2', 'rm-lightbox-title');
  lightboxTitle.id = 'rm-lightbox-title';
  dialog.setAttribute('aria-labelledby', lightboxTitle.id);
  const close = button('rm-close', '×', 'Close image viewer');
  const stage = element('div', 'rm-lightbox-stage');
  const previous = button('rm-gallery-arrow', '‹', 'Previous image');
  const next = button('rm-gallery-arrow', '›', 'Next image');
  const fullImage = element('img', 'rm-lightbox-image');
  const bottom = element('div', 'rm-lightbox-bottom');
  const caption = element('p', 'rm-caption');
  caption.setAttribute('aria-live', 'polite');
  const discussion = element('a', 'rm-pill', 'Open discussion ↗');
  const original = element('a', 'rm-pill', 'Original image ↗');
  original.target = '_blank';
  original.rel = 'noopener noreferrer';
  const imageError = element('p', 'rm-image-error', 'This image could not load. Try the original image link below.');
  imageError.hidden = true;
  fullImage.addEventListener('error', () => { imageError.hidden = false; });
  fullImage.addEventListener('load', () => { imageError.hidden = true; });
  lightboxTop.append(lightboxTitle, close);
  stage.append(previous, fullImage, imageError, next);
  bottom.append(caption, discussion, original);
  dialog.append(lightboxTop, stage, bottom);
  document.body.append(dialog);
  let activeGallery;
  let activeIndex = 0;

  function showSlide(index) {
    activeIndex = (index + activeGallery.images.length) % activeGallery.images.length;
    const image = activeGallery.images[activeIndex];
    imageError.hidden = true;
    fullImage.src = image.url;
    fullImage.alt = image.caption || activeGallery.title;
    original.href = image.url;
    caption.textContent = `${activeIndex + 1} / ${activeGallery.images.length}${image.caption ? ` · ${image.caption}` : ''}`;
    previous.hidden = next.hidden = activeGallery.images.length < 2;
  }

  function openLightbox(card, images, index) {
    activeGallery = { images, title: card.title.textContent };
    lightboxTitle.textContent = activeGallery.title;
    discussion.href = card.permalink;
    showSlide(index);
    dialog.showModal();
    root.classList.add('rm-lightbox-open');
    close.focus();
  }

  close.addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (event) => { if (event.target === dialog) dialog.close(); });
  dialog.addEventListener('close', () => {
    root.classList.remove('rm-lightbox-open');
    fullImage.removeAttribute('src');
    activeGallery = null;
  });
  previous.addEventListener('click', () => showSlide(activeIndex - 1));
  next.addEventListener('click', () => showSlide(activeIndex + 1));
  dialog.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      showSlide(activeIndex + (event.key === 'ArrowRight' ? 1 : -1));
    }
  });

  function setImages(card, images, sensitive = false) {
    if (!images.length || card.media) return;
    card.media = element('div', 'rm-media');
    card.node.classList.add('rm-has-images');
    card.node.querySelector('.rm-native-reveal')?.remove();
    card.node.querySelector(':scope > .entry').append(card.media);
    function reveal() {
      card.media.replaceChildren();
      let index = 0;
      const imageButton = button('rm-image-button', '', `View image: ${card.title.textContent}`);
      const image = element('img', 'rm-feed-image');
      image.loading = 'lazy';
      image.decoding = 'async';
      image.alt = images[0].caption || card.title.textContent;
      image.src = images[0].preview || images[0].url;
      const error = element('span', 'rm-media-fallback', 'Preview unavailable · Open image viewer');
      error.hidden = true;
      imageButton.append(image, error);
      imageButton.addEventListener('click', () => openLightbox(card, images, index));
      image.addEventListener('error', () => {
        image.hidden = true;
        error.hidden = false;
      });
      image.addEventListener('load', () => {
        image.hidden = false;
        error.hidden = true;
      });
      card.media.append(imageButton);
      if (images.length > 1) {
        const controls = element('div', 'rm-gallery-controls');
        const back = button('rm-pill', '‹', 'Previous preview');
        const forward = button('rm-pill', '›', 'Next preview');
        const count = element('span', '', `1 / ${images.length}`);
        count.setAttribute('aria-live', 'polite');
        const advance = (direction) => {
          index = (index + direction + images.length) % images.length;
          image.hidden = false;
          error.hidden = true;
          image.src = images[index].preview || images[index].url;
          image.alt = images[index].caption || card.title.textContent;
          count.textContent = `${index + 1} / ${images.length}`;
          imageButton.setAttribute('aria-label', `View image ${index + 1}: ${card.title.textContent}`);
        };
        back.addEventListener('click', () => advance(-1));
        forward.addEventListener('click', () => advance(1));
        controls.append(back, count, forward);
        card.media.append(controls);
      }
    }
    if (sensitive) {
      const revealButton = button('rm-reveal', 'Sensitive media · Click to reveal');
      revealButton.addEventListener('click', reveal, { once: true });
      card.media.append(revealButton);
    } else reveal();
  }

  function imageMedia(data) {
    if (data.gallery_data?.items && data.media_metadata) {
      return data.gallery_data.items.flatMap((item) => {
        const media = data.media_metadata[item.media_id];
        if (!media || media.status !== 'valid') return [];
        const url = safeURL(media.e === 'AnimatedImage' ? media.s?.gif : media.s?.u);
        return url ? [{ url, preview: safeURL(media.p?.at(-1)?.u), caption: item.caption || '' }] : [];
      });
    }
    const url = safeURL(data.url_overridden_by_dest || data.url);
    // Never treat a video's still preview as an image-only post.
    if (data.is_video || data.post_hint === 'hosted:video' || data.post_hint === 'rich:video') return [];
    if (url && /\.(?:jpe?g|png|gif|webp|avif)(?:[?#]|$)/i.test(url)) return [{ url }];
    const preview = data.preview?.images?.[0];
    const source = safeURL(preview?.variants?.gif?.source?.url || preview?.source?.url);
    return source ? [{ url: source, preview: safeURL(preview.resolutions?.at(-1)?.url) }] : [];
  }

  function hydrate(card, data) {
    // Crossposts carry their original media on the parent, not the wrapper post.
    const media = data.crosspost_parent_list?.[0] || data;
    if (media.gallery_data?.items) card.node.classList.add('rm-native-gallery');
    setImages(card, imageMedia(media), data.over_18 || data.spoiler || media.over_18 || media.spoiler || card.sensitive);
    if (!card.media && (media.is_video || ['hosted:video', 'rich:video'].includes(media.post_hint)) && !card.node.classList.contains('rm-native-video')) {
      card.node.classList.add('rm-native-video');
      card.node.querySelector(':scope > .entry').append(element('span', 'rm-video-badge', '▶ Video'));
    }
    card.status?.remove();
    card.status = null;
    if (!card.media && !card.node.querySelector('.expando-button')) {
      card.status = element('p', 'rm-media-note', data.is_self ? 'Text post · Open the discussion to read more.' : 'Link post · Open the source or discussion.');
      card.node.querySelector(':scope > .entry').append(card.status);
    }
  }

  async function fetchMedia() {
    const ids = [...pending].slice(0, 50);
    ids.forEach((id) => pending.delete(id));
    if (!ids.length) return;
    try {
      // Fetch only media metadata for the cards already on the page. Never replace
      // or re-sort the feed, and never call the newer Reddit home-feed endpoint.
      const response = await fetch(`/by_id/${ids.join(',')}.json?raw_json=1`, { credentials: 'same-origin' });
      if (!response.ok) throw new Error(`Media request: ${response.status}`);
      const result = await response.json();
      const received = new Set();
      for (const post of result.data.children) {
        received.add(post.data.name);
        const card = cards.get(post.data.name);
        if (card) hydrate(card, post.data);
      }
      for (const id of ids) {
        const card = cards.get(id);
        if (!received.has(id) && card?.status) card.status.textContent = 'Preview unavailable. Use the source or discussion link.';
      }
    } catch {
      // Rate limits and unavailable JSON must not make the underlying feed unusable.
      for (const id of ids) {
        const card = cards.get(id);
        if (card?.status) {
          card.status.textContent = 'Media preview unavailable. ';
          const retry = button('rm-retry', 'Retry');
          retry.addEventListener('click', () => {
            retry.disabled = true;
            pending.add(id);
            clearTimeout(requestTimer);
            requestTimer = setTimeout(fetchMedia, 100);
          });
          card.status.append(retry);
        }
      }
    }
    if (pending.size) requestTimer = setTimeout(fetchMedia, 300);
  }

  function enhance(node) {
    if (node.classList.contains('rm-card')) return;
    const title = node.querySelector('a.title');
    const entry = node.querySelector(':scope > .entry');
    if (!title || !entry) return;
    const id = node.dataset.fullname;
    const comments = node.querySelector('a.comments');
    const originalPermalink = safeURL(node.dataset.permalink || comments?.getAttribute('href'));
    if (!originalPermalink) return;
    const discussionURL = new URL(originalPermalink);
    discussionURL.hostname = 'www.reddit.com';
    const permalink = discussionURL.href;
    const sourceURL = safeURL(node.dataset.url || title.href);
    const destination = sourceURL && new URL(sourceURL);
    const expander = node.querySelector('.expando-button');
    const isDirect = sourceURL && /\.(?:jpe?g|png|gif|webp|avif)(?:[?#]|$)/i.test(sourceURL);
    const isReddit = destination && /(^|\.)(reddit\.com|redd\.it|redditmedia\.com)$/.test(destination.hostname);
    // Old Reddit also uses the "video" expander class for image galleries.
    const isGallery = isReddit && destination.pathname.startsWith('/gallery/');
    const isVideo = expander && (destination?.hostname === 'v.redd.it' || (!isReddit && expander.classList.contains('video')));
    const isExternalPage = destination && !node.classList.contains('self') && !isDirect && !isVideo && !isReddit;
    const card = { node, title, permalink, sensitive: node.classList.contains('over18') || node.classList.contains('spoiler') };
    node.classList.add('rm-card');
    for (const link of [title, comments].filter(Boolean)) {
      link.href = permalink;
      link.target = '_self';
      link.classList.remove('may-blank');
      link.removeAttribute('data-href-url');
      link.removeAttribute('data-inbound-url');
      link.removeAttribute('data-outbound-url');
    }
    title.classList.remove('open-expando');
    if (sourceURL && !isExternalPage && !node.classList.contains('self') && sourceURL !== permalink) {
      const source = element('a', 'rm-source', 'Source ↗');
      source.href = sourceURL;
      source.rel = 'noopener noreferrer';
      source.target = '_blank';
      const item = element('li', 'rm-source-item');
      item.append(source);
      entry.querySelector('.buttons')?.append(item);
    }
    // Keep Reddit's actual voting elements and event handlers, but arrange them
    // beside the discussion/actions instead of in a tiny left-hand column.
    const votes = node.querySelector(':scope > .midcol');
    if (votes) entry.append(votes);
    for (const arrow of node.querySelectorAll('.arrow')) {
      if (!arrow.getAttribute('aria-label')) arrow.setAttribute('aria-label', arrow.classList.contains('up') || arrow.classList.contains('upmod') ? 'Upvote' : 'Downvote');
      arrow.tabIndex = 0;
      arrow.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); arrow.click(); }
      });
    }
    if (expander) {
      expander.tabIndex = -1;
      expander.setAttribute('aria-hidden', 'true');
    }
    if (isGallery) node.classList.add('rm-native-gallery');
    if (isExternalPage) {
      node.classList.add('rm-external-page');
      const link = element('a', 'rm-external-link');
      link.href = sourceURL;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      const icon = element('span', 'rm-link-icon', '🔗');
      icon.setAttribute('aria-hidden', 'true');
      const label = element('span', 'rm-external-destination');
      label.append(element('strong', '', destination.hostname.replace(/^www\./, '')), element('span', 'rm-external-url', sourceURL));
      link.append(icon, label);
      entry.append(link);
    } else if (isVideo) {
      node.classList.add('rm-native-video');
      entry.append(element('span', 'rm-video-badge', '▶ Video'));
    } else if (isDirect) setImages(card, [{ url: sourceURL }], card.sensitive);
    else if (!node.classList.contains('self') && /^t3_[a-z0-9]+$/.test(id || '') && !node.classList.contains('promoted')) {
      cards.set(id, card);
      pending.add(id);
      card.status = element('p', 'rm-media-note', 'Loading media preview…');
      entry.append(card.status);
    }
    if (expander && !card.media && !isExternalPage) {
      if (card.sensitive) {
        const reveal = button('rm-reveal rm-native-reveal', 'Sensitive media · Click to reveal');
        reveal.addEventListener('click', () => {
          if (expander.classList.contains('collapsed')) expander.click();
          reveal.remove();
        }, { once: true });
        entry.append(reveal);
      } else mediaObserver.observe(node);
    }
    if (node.classList.contains('self')) {
      const textBodies = new Map();
      const prepareText = () => {
        for (const body of entry.querySelectorAll('.usertext-body .md')) {
          if (textBodies.has(body)) { textBodies.get(body)(); continue; }
          const more = element('a', 'rm-read-more', 'Continue reading →');
          more.href = permalink;
          more.target = '_self';
          more.hidden = true;
          body.after(more);
          const update = () => {
            if (!body.getClientRects().length) return;
            const height = body.getBoundingClientRect().height;
            const clamp = body.style.webkitLineClamp;
            body.style.webkitLineClamp = 'unset';
            const fullHeight = body.getBoundingClientRect().height;
            body.style.webkitLineClamp = clamp;
            more.hidden = fullHeight <= height + 1;
          };
          textBodies.set(body, update);
          new ResizeObserver(update).observe(body);
          update();
        }
      };
      new MutationObserver(prepareText).observe(entry, { childList: true, subtree: true, characterData: true });
      prepareText();
    }
    if (!isExternalPage && !isVideo && !isDirect && (expander || entry.querySelector('.gallery-preview'))) {
      const prepareGallery = () => {
        if (expander?.classList.contains('collapsed')) return;
        const native = entry.querySelector('.expando');
        const previews = [...entry.querySelectorAll('.expando .gallery-preview')];
        const images = previews.flatMap((preview) => {
          const image = preview.querySelector('img.preview, img');
          if (!image) return [];
          const original = safeURL(image.closest('a')?.getAttribute('href'));
          const source = safeURL(image.dataset.src || image.getAttribute('src'));
          const url = original && /\.(?:jpe?g|png|gif|webp|avif)(?:[?#]|$)/i.test(original) ? original : source;
          return url ? [{ url, caption: preview.querySelector('.md')?.textContent.trim() || image.alt || '' }] : [];
        });
        if (!images.length) return;
        // Use the page's full images directly, without trusting a synthetic click
        // or requiring a /gallery/ destination and a successful JSON response.
        setImages(card, images, card.sensitive && Boolean(entry.querySelector('.rm-native-reveal')));
        native.prepend(card.media);
        native.querySelectorAll('.gallery-tiles, .gallery-preview, .gallery-nav-bar').forEach((node) => node.remove());
        node.classList.add('rm-native-gallery', 'rm-inline-gallery');
        card.status?.remove();
        card.status = null;
        observer.disconnect();
      };
      const observer = new MutationObserver(prepareGallery);
      observer.observe(entry, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
      prepareGallery();
    }
  }

  function scan() {
    listing.querySelectorAll(':scope > .thing.link:not(.rm-card)').forEach(enhance);
    if (pending.size) {
      clearTimeout(requestTimer);
      requestTimer = setTimeout(fetchMedia, 100);
    }
  }
  scan();
  if (Number.isFinite(savedScroll)) {
    // Rehydrated images/embeds can change the listing height after Chrome has
    // already tried to restore it. Keep the history entry's position as it grows.
    const input = new AbortController();
    const restore = () => window.scrollTo(0, savedScroll);
    const observer = new ResizeObserver(restore);
    const stop = () => { observer.disconnect(); input.abort(); clearTimeout(timer); };
    const timer = setTimeout(stop, 5000);
    for (const type of ['pointerdown', 'wheel', 'touchstart', 'keydown']) {
      window.addEventListener(type, stop, { passive: true, signal: input.signal });
    }
    observer.observe(listing);
    restore();
  }
  // Supports cards inserted by Reddit or an existing infinite-scroll extension.
  new MutationObserver((records) => {
    if (records.some((record) => record.target === listing && record.addedNodes.length)) scan();
  }).observe(listing, { childList: true });
})();
