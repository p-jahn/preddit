(() => {
  'use strict';

  const embedded = window !== window.top;
  const oldReddit = 'https://old.reddit.com';
  // Never change standalone players or videos on normal Reddit discussions.
  if (embedded) {
    if (![...location.ancestorOrigins].includes(oldReddit)) return;
  } else if (location.origin !== oldReddit || !/^\/(?:r\/[^/]+\/)?(?:(?:best|hot|new|rising|controversial|top)\/?)?$/.test(location.pathname)) return;

  let interacted = false;
  const allowedCards = new WeakSet();
  const prepared = new WeakSet();
  const canPlay = (video) => {
    if (embedded) return interacted;
    let node = video;
    while (node) {
      if (allowedCards.has(node.closest('.rm-native-video'))) return true;
      node = node.getRootNode().host;
    }
    return false;
  };
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function () {
    if (this instanceof HTMLVideoElement && !canPlay(this)) {
      // Wait for the caller's optimistic playback-state update to finish.
      queueMicrotask(() => {
        if (!canPlay(this)) {
          pauseVideo(this);
          // Other controllers listen to media events, but pausing an already
          // paused element emits nothing after a blocked play request.
          if (this.paused) this.dispatchEvent(new Event('pause'));
        }
      });
      return Promise.reject(new DOMException('Press play to start this video.', 'NotAllowedError'));
    }
    return play.call(this);
  };

  function pauseVideo(video) {
    const root = video.closest('.reddit-video-player-root');
    const player = root && window.jQuery?.(root).data('video-player-object');
    // Reddit's legacy player keeps its own paused state and action-based UI;
    // a raw media pause event does not update either. Use its public API once
    // initialization has attached the player, and avoid duplicate UI toggles.
    if (player?.video?.[0] === video && !player.paused) player.pause();
    else video.pause();
  }

  function allowPlayback(event) {
    if (!event.isTrusted) return;
    if (event.type === 'pointerdown' && event.button !== 0) return;
    if (event.type === 'keydown' && ![' ', 'Enter', 'MediaPlayPause'].includes(event.key)) return;
    if (embedded) interacted = true;
    else {
      const card = event.target.closest?.('.rm-native-video');
      if (card) allowedCards.add(card);
    }
  }
  document.addEventListener('pointerdown', allowPlayback, true);
  document.addEventListener('keydown', allowPlayback, true);
  // Reddit may call play() even without an autoplay attribute. Capture the
  // media event in its own frame and pause until a real player interaction.
  function blockAutoplay(event) {
    if (event.target instanceof HTMLVideoElement && !canPlay(event.target)) pauseVideo(event.target);
  }

  function prepare(video) {
    if (prepared.has(video)) return;
    prepared.add(video);
    video.autoplay = false;
    if (!canPlay(video)) pauseVideo(video);
  }
  function sizeYouTubeEmbed(frame) {
    if (!embedded) return;
    let url;
    try { url = new URL(frame.src); } catch { return; }
    if (!['www.youtube.com', 'www.youtube-nocookie.com'].includes(url.hostname) || !url.pathname.startsWith('/embed/')) return;
    const width = Number(frame.getAttribute('width'));
    const height = Number(frame.getAttribute('height'));
    if (!(width > 0 && height > 0)) return;
    // The Reddit wrapper can contain a fixed 113×200 Shorts iframe. Fill the
    // wrapper and tell the feed to retain that original portrait aspect ratio.
    frame.style.cssText += ';position:fixed!important;inset:0!important;width:100vw!important;height:100vh!important;max-width:none!important;max-height:none!important;border:0!important;';
    window.top.postMessage({ type: 'reddit-modern-embed-size', width, height }, 'https://old.reddit.com');
  }
  function watch(root) {
    root.addEventListener('play', blockAutoplay, true);
    new MutationObserver((records) => {
      for (const record of records) for (const node of record.addedNodes) {
        if (node instanceof HTMLVideoElement) prepare(node);
        if (node instanceof HTMLIFrameElement) sizeYouTubeEmbed(node);
        node.querySelectorAll?.('video').forEach(prepare);
        node.querySelectorAll?.('iframe').forEach(sizeYouTubeEmbed);
      }
    }).observe(root, { childList: true, subtree: true });
  }
  watch(document);
  // Web-component players keep their video and non-composed media events in
  // shadow roots. Run in the page world so roots created by the player are seen.
  const attachShadow = Element.prototype.attachShadow;
  Element.prototype.attachShadow = function (options) {
    const root = attachShadow.call(this, options);
    watch(root);
    return root;
  };
})();
