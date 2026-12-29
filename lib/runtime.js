(function (t3wpOptions, t3wpVideoData) {
  "use strict";

  var GESTURES = ["pointerup", "touchend", "keydown"];
  var doc = document;
  var root = doc.documentElement;
  var previous = globalThis.__t3wp;
  if (previous && typeof previous.dispose === "function") previous.dispose();

  var state = {
    status: "static",
    appliedAt: Date.now(),
    nodes: [],
    urls: [],
    listeners: [],
    observer: null,
    video: null,
    source: null,
    variant: null,
    viaBlob: false,
    armed: false,
    token: {},
  };

  function addNode(node, parent) {
    parent.appendChild(node);
    state.nodes.push(node);
    return node;
  }

  function listen(target, type, fn, capture) {
    target.addEventListener(type, fn, capture);
    state.listeners.push({ target, type, fn, capture });
  }

  function play(v, onReject) {
    var result = v.play();
    if (result && typeof result.then === "function") {
      result.catch(function (error) {
        if (onReject && error && error.name !== "AbortError") onReject();
      });
    }
  }

  var style = addNode(doc.createElement("style"), doc.head);
  style.id = "t3wp-style";
  style.textContent = t3wpOptions.css;

  if (t3wpOptions.poster) {
    var poster = addNode(doc.createElement("div"), root);
    poster.id = "t3wp-poster";
    poster.className = "t3wp-poster";
    poster.setAttribute("aria-hidden", "true");
    poster.style.backgroundImage = 'url("' + t3wpOptions.poster.url + '")';
  }

  function ensureNodes() {
    for (var i = 0; i < state.nodes.length; i++) {
      var node = state.nodes[i];
      var parent = node === style ? doc.head || root : root;
      if (node.parentNode !== parent) parent.appendChild(node);
    }
  }

  state.observer = new MutationObserver(ensureNodes);
  state.observer.observe(root, { childList: true });
  if (doc.head && doc.head !== root) state.observer.observe(doc.head, { childList: true });

  function disarm() {
    state.listeners = state.listeners.filter(function (item) {
      if (item.target !== doc || GESTURES.indexOf(item.type) === -1) return true;
      item.target.removeEventListener(item.type, item.fn, item.capture);
      return false;
    });
    state.armed = false;
  }

  function arm() {
    if (state.armed) return;
    state.armed = true;
    for (var i = 0; i < GESTURES.length; i++) listen(doc, GESTURES[i], resume, true);
  }

  function resume() {
    var v = state.video;
    if (!v || !v.getAttribute("src") || !v.paused || v.error) return;
    play(v, function () {
      if (state.status === "playing") state.status = "waiting-for-gesture";
    });
  }

  function sourceUrl(src) {
    if (src.url) return src.url;
    if (!t3wpVideoData) return "";
    var binary = atob(t3wpVideoData);
    var bytes = new Uint8Array(binary.length);
    for (var i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    t3wpVideoData = null;
    var url = URL.createObjectURL(new Blob([bytes], { type: src.type || "video/mp4" }));
    state.urls.push(url);
    return url;
  }

  function removeVideo() {
    var v = state.video;
    if (!v) return;
    state.video = null;
    state.source = null;
    state.variant = null;
    disarm();
    v.onplaying = v.onpause = v.onerror = null;
    v.removeAttribute("src");
    v.load();
    if (v.parentNode) v.parentNode.removeChild(v);
    state.nodes = state.nodes.filter(function (node) {
      return node !== v;
    });
  }

  function fail() {
    removeVideo();
    state.status = "failed";
  }

  function load(src, viaBlob) {
    var v = state.video;
    var url = sourceUrl(src);
    if (!url) return fail();
    state.source = src;
    state.variant = src === video.mobile ? "mobile" : "desktop";
    state.viaBlob = viaBlob;
    disarm();
    v.classList.remove("is-active");
    state.status = "loading";
    arm();
    v.src = url;
    play(v, function () {
      if (state.status === "loading") state.status = "waiting-for-gesture";
    });
  }

  function onError() {
    var v = state.video;
    var src = state.source;
    var token = state.token;
    var code = v && v.error ? v.error.code : 0;
    if (state.viaBlob || !src || !src.url || code !== 4 || !t3wpOptions.video.blobRetry) return fail();
    state.status = "loading";
    fetch(src.url)
      .then(function (response) {
        if (!response.ok) throw new Error("HTTP " + response.status);
        return response.blob();
      })
      .then(function (blob) {
        if (!blob.size) throw new Error("empty video");
        var url = URL.createObjectURL(new Blob([blob], { type: src.type || "video/mp4" }));
        if (state.token !== token) return URL.revokeObjectURL(url);
        state.urls.push(url);
        load({ url: url, type: src.type }, true);
      })
      .catch(function () {
        if (state.token === token) fail();
      });
  }

  function startVideo(src) {
    removeVideo();
    var v = addNode(doc.createElement("video"), root);
    state.video = v;
    v.id = "t3wp-video";
    v.className = "t3wp-video";
    v.setAttribute("aria-hidden", "true");
    v.setAttribute("tabindex", "-1");
    v.setAttribute("muted", "");
    v.setAttribute("playsinline", "");
    v.setAttribute("disablepictureinpicture", "");
    v.setAttribute("disableremoteplayback", "");
    v.muted = v.defaultMuted = v.loop = v.playsInline = true;
    v.onplaying = function () {
      disarm();
      v.classList.add("is-active");
      state.status = "playing";
    };
    v.onpause = function () {
      v.classList.remove("is-active");
      if (state.status === "loading" || state.status === "failed") return;
      arm();
      state.status = "waiting-for-gesture";
    };
    v.onerror = onError;
    load(src, false);
  }

  var video = t3wpOptions.video;
  var query = video ? "(max-width: " + video.breakpoint + "px), (pointer: coarse)" : "";
  var reducedQuery = "(prefers-reduced-motion: reduce)";

  function pick() {
    if (!video) return null;
    if (video.reducedMotion !== "video" && globalThis.matchMedia(reducedQuery).matches) return null;
    return video.mobile && globalThis.matchMedia(query).matches ? video.mobile : video.desktop;
  }

  function onPreferenceChange() {
    var next = pick();
    if (!next) {
      removeVideo();
      state.status = "static";
    } else if (next !== state.source) {
      startVideo(next);
    }
  }

  if (video) {
    var breakpoint = globalThis.matchMedia(query);
    var reduced = globalThis.matchMedia(reducedQuery);
    if (typeof breakpoint.addEventListener === "function") listen(breakpoint, "change", onPreferenceChange);
    if (typeof reduced.addEventListener === "function") listen(reduced, "change", onPreferenceChange);
    listen(doc, "visibilitychange", function () {
      if (doc.visibilityState === "visible") resume();
    });
    var initial = pick();
    if (initial) startVideo(initial);
    else state.status = "reduced-motion";
  }

  function dispose() {
    state.token = null;
    if (state.observer) state.observer.disconnect();
    state.observer = null;
    for (var i = 0; i < state.listeners.length; i++) {
      var item = state.listeners[i];
      item.target.removeEventListener(item.type, item.fn, item.capture);
    }
    state.listeners = [];
    removeVideo();
    for (i = 0; i < state.nodes.length; i++) {
      var node = state.nodes[i];
      if (node.parentNode) node.parentNode.removeChild(node);
    }
    state.nodes = [];
    for (i = 0; i < state.urls.length; i++) URL.revokeObjectURL(state.urls[i]);
    state.urls = [];
    state.status = "disposed";
    if (globalThis.__t3wp === api) delete globalThis.__t3wp;
  }

  function describe(src) {
    return src ? { url: src.url || null, type: src.type, sha256: src.sha256 || null } : null;
  }

  var api = {
    version: 1,
    appliedAt: state.appliedAt,
    options: {
      mobileList: !!t3wpOptions.mobileList,
      video: video
        ? { desktop: describe(video.desktop), mobile: describe(video.mobile), breakpoint: video.breakpoint, reducedMotion: video.reducedMotion }
        : null,
    },
    state: function () {
      var v = state.video;
      return {
        status: state.status,
        variant: state.variant,
        mobile: !!query && globalThis.matchMedia(query).matches,
        reducedMotion: globalThis.matchMedia(reducedQuery).matches,
        src: v && v.currentSrc ? (v.currentSrc.indexOf("blob:") === 0 ? "blob:" : v.currentSrc) : null,
        paused: v ? v.paused : null,
        currentTime: v ? v.currentTime : null,
        duration: v && Number.isFinite(v.duration) ? v.duration : null,
        videoWidth: v ? v.videoWidth : 0,
        videoHeight: v ? v.videoHeight : 0,
        error: v && v.error ? v.error.code : null,
        armed: state.armed,
        nodes: state.nodes.length,
      };
    },
    dispose: dispose,
  };
  globalThis.__t3wp = api;
})
