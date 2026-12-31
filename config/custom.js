/* Time-of-day wallpaper, and live pills in the menu bar.
   Everything is read through Homepage's own API, so no keys reach the browser.
   Address options: ?sky=night|dawn|day|dusk   ?live=demo|0
   Tiles are found by their names in services.yaml: NAS, Backup NAS, Tautulli, Seerr, SABnzbd, qBittorrent, UniFi, Dockhand, Beszel. */
(() => {
  if (window.__hbGlass) return;
  window.__hbGlass = true;

  const EVERY = 15000;

  const q = new URLSearchParams(location.search);
  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text; // titles come from outside, so never as HTML
    return n;
  };
  const json = async (url) => {
    const r = await fetch(url);
    if (!r.ok) throw new Error(r.status);
    return r.json();
  };
  const ask = (group, service, endpoint) =>
    json(`/api/services/proxy?${new URLSearchParams({ group, service, endpoint, index: 0 })}`);

  /* ---------- up-to-date styles ----------
     Homepage sends custom.css without saying how long to keep it, and iPhones hold on to old copies. So check once
     each time the page opens (the server only answers "no change" if it is current) and swap in a newer version. */
  const freshStyles = async () => {
    const r = await fetch("/api/config/custom.css", { cache: "no-cache" });
    if (!r.ok || !r.headers.get("content-type")?.includes("css")) return; // e.g. the sign-in page
    const fresh = new CSSStyleSheet();
    fresh.replaceSync(await r.text());
    const rules = (s) => [...s.cssRules].map((x) => x.cssText).join("");
    const used = [...document.styleSheets].find((s) => s.href?.includes("/api/config/custom.css"));
    if (used && rules(used) === rules(fresh)) return;
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, fresh];
    if (used) used.disabled = true;
  };

  /* ---------- UniFi card: Download and Upload turn amber above 2 Gbit/s ----------
     Homepage rounds these to whole Gbit/s before its own highlight rules see them, so this looks at the exact figures
     in the answers the card already gets. The card's first answer can come before this script is ready: then it asks
     once itself, but only if the card shows Gbit/s. */
  const FAST = 2e9; // bits per second
  let wan, seenWan = false;
  const shadeWan = () => {
    const blocks = document.querySelectorAll('.service[data-name="UniFi"] .service-card > .service-container .service-block');
    if (!seenWan && [...blocks].some((b) => b.textContent.includes("Gbit"))) {
      seenWan = true;
      window.fetch("/api/services/proxy?group=Infrastructure&index=0&service=UniFi").catch(() => {});
    }
    [wan?.["rx_bytes-r"], wan?.["tx_bytes-r"]].forEach((bytes, i) => {
      if (!blocks[i]) return;
      if (bytes * 8 > FAST) blocks[i].dataset.highlightLevel = "warn";
      else delete blocks[i].dataset.highlightLevel;
    });
  };
  const pageFetch = window.fetch;
  window.fetch = (...args) => {
    const answer = pageFetch.apply(window, args);
    if (/\/services\/proxy\?.*service=UniFi(&|$)/.test(String(args[0]?.url ?? args[0]))) {
      seenWan = true;
      answer.then((r) => r.clone().json()).then((d) => { wan = d.data[0].health.find((h) => h.subsystem === "wan"); })
        .catch(() => { wan = undefined; }).then(shadeWan);
    }
    return answer;
  };
  setInterval(shadeWan, 2000); // when the tab is opened again

  /* ---------- wallpaper ---------- */
  const skyNow = () => {
    const h = new Date().getHours();
    return h < 6 || h >= 20 ? "night" : h < 9 ? "dawn" : h < 17 ? "day" : "dusk";
  };
  const setSky = () => { document.documentElement.dataset.sky = q.get("sky") || skyNow(); };
  const buildSky = () => {
    const sky = el("div"); sky.id = "hb-sky";
    for (const s of ["night", "dawn", "day", "dusk"]) sky.append(el("i", s));
    const stars = el("div"); stars.id = "hb-stars";
    for (let i = 0; i < 90; i++) {
      const b = el("b");
      const size = 1 + Math.random() * 1.4;
      b.style.cssText = `left:${Math.random() * 100}%;top:${Math.random() * 100}%;width:${size}px;height:${size}px;opacity:${0.25 + Math.random() * 0.6};`;
      stars.append(b);
    }
    document.body.prepend(sky, stars);
    setSky();
    setInterval(setSky, 60000);
  };

  /* ---------- live pills: each source returns a list of {id, t, s, k, p, href, dot, paused} ---------- */
  let tiles = []; // every tile with its group name
  const tile = (name) => tiles.find((x) => x.name === name);
  const from = (name, endpoint) => {
    const x = tile(name);
    return x ? ask(x.group, name, endpoint) : Promise.reject(new Error("no tile"));
  };

  // Dockhand's container list, filtered to this container. wildcard=1 matches whole names,
  // which keeps the list short. Dockhand searches labels too, so a sibling such as sonarr4k can still show up.
  const inDockhand = (x) => {
    const base = tile("Dockhand")?.href;
    return base ? `${base.replace(/\/$/, "")}/containers?${new URLSearchParams({ search: x.container, wildcard: 1 })}` : x.href;
  };

  // For answers that rarely change: ask at most once per "ms", and again when you come back to the page.
  const slowly = (ms, check) => {
    let at = 0, kept;
    const source = async () => {
      if (Date.now() - at < ms - 1000) return kept;
      kept = await check();
      at = Date.now();
      return kept;
    };
    source.again = () => { at = 0; };
    return source;
  };

  /* ---------- how far ahead Plex has prepared a stream: the darker part of its bar and circle ----------
     Comes with the same Tautulli answer as the pills, so nothing extra is asked. In percent of the whole title, the way
     Tautulli's own page works it out. 0 for direct play, where Plex prepares nothing. */
  let streams = [];
  const ahead = (x) => {
    const made = (Number(x.transcode_max_offset_available) * 100000) / Number(x.duration);
    return Math.round(Math.min(100, made > 0 && made < Infinity ? made : Number(x.transcode_progress) || 0));
  };
  // Homepage's Tautulli card doesn't draw this, so mark its bars; custom.css does the drawing. Bars are found by the title
  // on them. Two people watching the same title are told apart by position, which is how the card sorts its rows.
  const placeAhead = () => {
    const left = [...streams].sort((a, b) => (a.view_offset > b.view_offset ? 1 : a.view_offset < b.view_offset ? -1 : 0));
    for (const name of document.querySelectorAll('.service[data-name="Tautulli"] .h-5.w-full [title]')) {
      const row = name.closest(".h-5.w-full");
      const bar = row.querySelector(":scope > .h-5.absolute") ? row : row.nextElementSibling; // one stream: the bar has its own row
      const i = left.findIndex((x) => x.full_title === name.title);
      const n = i < 0 ? 0 : ahead(left.splice(i, 1)[0]);
      if (!bar || bar.dataset.ahead === String(n)) continue;
      bar.dataset.ahead = n;
      bar.style.setProperty("--ahead", `${n}%`);
    }
  };

  /* ---------- the SABnzbd and qBittorrent cards follow the pills ----------
     Homepage only loads these cards' numbers when the page opens or you come back to it. The pills' answers have the
     same figures, so write them into the cards too; nothing extra is asked. Written the way Homepage writes them. The
     green counts repeat the highlight rules in services.yaml (above 0), so change both together. */
  const count = (n) => Number(n).toLocaleString("en");
  const rate = (n, step, units, digits) => {
    const i = n >= 1 ? Math.floor(Math.log(n) / Math.log(step)) : 0;
    return n >= 1 ? `${(n / step ** i).toLocaleString("en", { minimumFractionDigits: digits, maximumFractionDigits: digits })} ${units[i]}/s` : "0 B/s";
  };
  // One [text, green] for each number on the card, in the card's order.
  const fillCard = (name, values) => {
    const blocks = document.querySelectorAll(`.service[data-name="${name}"] .service-card > .service-container .service-block`);
    if (blocks.length !== values.length) return; // another tab is open, or the card shows an error
    values.forEach(([text, green], i) => {
      const value = blocks[i].querySelector(".service-block-value");
      if (value && value.textContent !== text) value.textContent = text;
      if (green) blocks[i].dataset.highlightLevel = "good";
      else delete blocks[i].dataset.highlightLevel;
    });
  };
  const usenetCard = (queue) => {
    const [n, unit] = String(queue.speed).split(" "); // such as "12.3 M", or "0" when idle
    const speed = (parseFloat(n) || 0) * 1024 ** Math.max(0, "BKMGT".indexOf(unit || "B"));
    fillCard("SABnzbd", [
      [rate(speed, 1000, ["B", "kB", "MB", "GB", "TB"], 0)],
      [count(queue.noofslots), Number(queue.noofslots) > 0],
      [queue.timeleft],
    ]);
  };
  const torrentCard = (list) => {
    const leech = list.filter((x) => x.progress !== 1).length;
    const seed = list.filter((x) => ["uploading", "stalledUP", "forcedUP"].includes(x.state)).length;
    const speed = (key) => rate(list.reduce((a, x) => a + x[key], 0), 1024, ["B", "kiB", "MiB", "GiB", "TiB"], 1);
    fillCard("qBittorrent", [[count(leech), leech > 0], [speed("dlspeed")], [count(seed), seed > 0], [speed("upspeed")]]);
  };

  const SOURCES = [
    async function containers() {
      const watched = tiles.filter((x) => x.container && x.server);
      const out = [];
      for (const server of new Set(watched.map((x) => x.server))) {
        const { statuses } = await json(`/api/docker/statuses?server=${encodeURIComponent(server)}`);
        for (const x of watched.filter((w) => w.server === server)) {
          const st = statuses[x.container];
          if (!st || !st.status?.includes("running")) out.push({ id: x.name, t: `${x.name} down`, s: st?.status || "not found", k: "bad", href: inDockhand(x) });
          else if (st.health === "unhealthy") out.push({ id: x.name, t: `${x.name} unhealthy`, k: "bad", href: inDockhand(x) });
        }
      }
      return out;
    },
    // Each TrueNAS call is a fresh login and TrueNAS limits those, so read the cards on the page instead of asking again.
    ...["NAS", "Backup NAS"].map((name) => {
      let seen = [];
      return async function server() {
        const card = document.querySelector(`.service[data-name="${name}"] .service-card`);
        const href = tile(name)?.href;
        if (!card) return seen; // another tab is open: keep the last answer
        const value = card.querySelector(".service-block-value");
        if (!value) return (seen = [{ t: `${name} widget error`, k: "warn", href }]);
        if (value.textContent === "-") return seen; // still loading
        const n = Number(value.textContent) || 0;
        const sick = card.querySelectorAll(".bg-yellow-500").length;
        seen = [];
        if (sick) seen.push({ t: `${name}: pool unhealthy`, k: "bad", href });
        if (n) seen.push({ id: `${name} alerts`, t: `${name}: ${n} alert${n > 1 ? "s" : ""}`, s: "TrueNAS", k: "warn", href });
        return seen;
      };
    }),
    slowly(60000, async function requests() {
      const { pending } = await from("Seerr", "request/count");
      return pending > 0 ? [{ id: "requests", t: `${pending} request${pending > 1 ? "s" : ""}`, s: "Waiting for approval", k: "warn", href: tile("Seerr").href }] : [];
    }),
    slowly(300000, async function updates() {
      const envs = await from("Dockhand", "dashboard/stats");
      const n = envs.reduce((a, e) => a + (e?.containers?.pendingUpdates ?? 0), 0);
      return n > 0 ? [{ id: "updates", t: `${n} update${n > 1 ? "s" : ""}`, s: "Containers", k: "warn", href: tile("Dockhand").href }] : [];
    }),
    async function plex() {
      // The same Bandwidth figure Tautulli shows: what Plex reserves for the stream, in kbps. stream_bitrate is the average.
      const mbps = (kbps) => { const n = Number(kbps) || 0; return n >= 1000 ? `${(n / 1000).toFixed(1)} Mbps` : n ? `${n} kbps` : ""; };
      const sessions = (await from("Tautulli", "get_activity"))?.response?.data?.sessions ?? [];
      streams = sessions;
      placeAhead();
      return sessions.map((x) => ({
        id: `stream ${x.session_key}`, t: x.grandparent_title || x.title,
        s: [mbps(x.bandwidth), x.friendly_name].filter(Boolean).join(" · "),
        p: Number(x.progress_percent) || 0, ahead: ahead(x), href: tile("Tautulli").href,
        k: x.state === "buffering" ? "warn" : "", // amber tile
        paused: x.state === "paused", // a pause symbol instead of the progress circle
        dot: x.video_decision === "transcode" ? "dot-transcode" : "dot-direct", // green only when the video is transcoded, also on an amber tile
      }));
    },
    async function usenet() {
      const { queue } = await from("SABnzbd", "queue");
      if (queue) usenetCard(queue); // before the next line, so an empty queue shows as zero
      if (!queue || !Number(queue.noofslots)) return [];
      const mb = Number(queue.mb), left = Number(queue.mbleft);
      return [{ id: "usenet", t: "SABnzbd", s: `${queue.noofslots} in queue · ${queue.timeleft}`, p: mb ? ((mb - left) / mb) * 100 : 0, k: queue.paused ? "warn" : "", href: tile("SABnzbd").href }]; // amber while paused
    },
    async function torrents() {
      const list = await from("qBittorrent", "torrents");
      torrentCard(list); // all of them, also when nothing is downloading
      const active = list.filter((x) => x.progress < 1 && /downloading|forcedDL|metaDL/i.test(x.state));
      if (!active.length) return [];
      return [{ t: "qBittorrent", s: `${active.length} downloading`, p: (active.reduce((a, x) => a + x.progress, 0) / active.length) * 100, href: tile("qBittorrent").href }];
    },
  ];
  const demo = () => [
    { t: "Handbrake down", s: "exited", k: "bad", href: tile("Handbrake") && inDockhand(tile("Handbrake")) }, { t: "2 requests", s: "Waiting for approval", k: "warn", href: tile("Seerr")?.href },
    { t: "The Bear", s: "12.4 Mbps · Sample", p: 62, href: tile("Tautulli")?.href }, { t: "SABnzbd", s: "3 in queue · 0:12:40", p: 35, href: tile("SABnzbd")?.href },
  ];

  const last = SOURCES.map(() => []);
  let live;
  const place = () => {
    const wrap = document.getElementById("widgets-wrap");
    const right = document.getElementById("information-widgets-right");
    if (wrap && right && live && live.parentNode !== wrap) wrap.insertBefore(live, right);
  };
  let shown = "";
  const draw = (found, failed = 0) => {
    const items = found.length ? found : failed ? [{ t: "Some checks failed", s: `${failed} not answering`, k: "warn" }] : []; // nothing to say, no tile
    const order = { bad: 0, warn: 1 };
    items.sort((a, b) => (order[a.k] ?? 2) - (order[b.k] ?? 2));
    const sig = JSON.stringify(items);
    if (sig === shown) return;
    shown = sig;
    render(items);
  };
  // Each pill is kept and updated in place, so a refresh doesn't make it jump. Only a new pill slides in.
  const pills = new Map();
  const put = (node, key, value) => { if (node[key] !== value) node[key] = value; };
  const fill = (parent, nodes) => {
    if (parent.children.length !== nodes.length || nodes.some((n, i) => parent.children[i] !== n)) parent.replaceChildren(...nodes);
  };
  const pill = (x) => {
    const key = x.id ?? x.t;
    let a = pills.get(key);
    if (!a || (a.tagName === "A") !== !!x.href) {
      a = el(x.href ? "a" : "div");
      if (x.href) { a.target = "_blank"; a.rel = "noreferrer"; }
      const box = el("div");
      box.append(el("span"), el("small"));
      a.append(box, el("i", "ring"));
      if (!matchMedia("(prefers-reduced-motion: reduce)").matches)
        a.animate([{ opacity: 0, transform: "translateY(-6px)" }, { opacity: 1, transform: "none" }], { duration: 350, easing: "ease" });
      pills.set(key, a);
    }
    const [box, ring] = a.children, [name, more] = box.children;
    put(a, "className", `hb-pill ${x.k || ""} ${x.dot || ""}`);
    if (x.href) put(a, "href", new URL(x.href, location.href).href);
    put(a, "title", x.s ? `${x.t}: ${x.s}` : x.t);
    put(name, "textContent", x.t);
    put(more, "textContent", x.s || "");
    more.style.display = x.s ? "" : "none";
    put(ring, "className", x.paused ? "ring paused" : "ring");
    ring.style.display = x.p === undefined ? "none" : "";
    ring.style.setProperty("--p", Math.round(x.p ?? 0));
    ring.style.setProperty("--a", Math.max(Math.round(x.p ?? 0), x.ahead ?? 0));
    return a;
  };
  // Pills stay on one line. What doesn't fit goes behind "+N", which opens a list. Phones show them all.
  let items = [];
  let more; // the +N pill
  const render = (next = items) => {
    items = next;
    const all = items.map(pill);
    for (const [key, a] of pills) if (!all.includes(a)) pills.delete(key);
    const room = matchMedia("(max-width: 640px)").matches ? 99 : Math.max(1, Math.floor((live.clientWidth + 10) / 150));
    if (items.length <= room) { if (more) more.open = false; return fill(live, all); }
    const show = Math.max(0, Math.floor((live.clientWidth - 70) / 150));
    if (!more) {
      more = el("details", "hb-more");
      more.append(el("summary"), el("div", "hb-list"));
    }
    const [sum, list] = more.children, n = items.length - show;
    put(sum, "className", `hb-pill ${items[show].k || ""}`);
    put(sum, "textContent", `+${n}`);
    sum.setAttribute("aria-label", `${n} more`);
    fill(list, all.slice(show));
    fill(live, [...all.slice(0, show), more]);
  };
  const poll = async () => {
    place();
    if (document.hidden) return;
    const res = await Promise.allSettled(SOURCES.map((s) => s()));
    let failed = 0;
    res.forEach((r, i) => { if (r.status === "fulfilled") last[i] = r.value; else { failed++; last[i] = []; } });
    draw(last.flat(), failed);
  };

  /* ---------- posters under the full-width calendar (the tile with id hb-cal-posters) ----------
     Shows what's coming up. Clicking a day, or the month arrows, shows that day or month instead.
     Clicking the month's name goes back to today, and from there switches between coming up and the whole month. */
  const AHEAD = 14; // days in "Coming up"
  const DAY = 864e5;
  const dayOf = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const plus = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const nice = (d) => {
    const n = Math.round((dayOf(d) - dayOf(new Date())) / DAY);
    if (n === 0) return "Today";
    if (n === 1) return "Tomorrow";
    return d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
  };
  const poster = (x) => {
    const url = x.images?.find((i) => i.coverType === "poster")?.remoteUrl || "";
    if (!url.startsWith("https://")) return [];
    // the small versions first, the full picture if there is none
    const small = url.includes("image.tmdb.org") ? url.replace("/original/", "/w342/") : url.includes("artworks.thetvdb.com") ? url.replace(/\.(jpg|png)$/, "_t.$1") : url;
    return [...new Set([small, url])];
  };

  const cache = new Map();
  const calendar = (integration, start, end) => {
    const key = [integration.service_name, start, end].join();
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < 600000) return hit.data;
    const query = { start, end, unmonitored: false };
    if (integration.type === "sonarr") Object.assign(query, { includeSeries: true, includeEpisodeFile: false, includeEpisodeImages: false });
    const data = json(`/api/services/proxy?${new URLSearchParams({ group: integration.service_group, service: integration.service_name, endpoint: "calendar", index: 0, query: JSON.stringify(query) })}`)
      .then((list) => { if (!Array.isArray(list)) throw new Error("no list"); return list; });
    data.catch(() => cache.delete(key));
    cache.set(key, { at: Date.now(), data });
    return data;
  };
  // Every release from one day up to and including another. Asks for a day extra each side, because Sonarr counts in UTC.
  const releases = async (first, lastDay) => {
    const integrations = tiles.find((x) => x.id === "hb-cal-posters")?.widgets?.[0]?.integrations ?? [];
    const res = await Promise.allSettled(integrations.map(async (g) => {
      const list = await calendar(g, iso(plus(first, -1)), iso(plus(lastDay, 2)));
      if (g.type === "sonarr") return list.filter((x) => x.airDateUtc).map((x) => ({
        kind: "tv", id: x.series?.tvdbId ? `tv-${x.series.tvdbId}` : `${g.service_name}-${x.seriesId}`, at: new Date(x.airDateUtc), title: x.series?.title || x.title, note: `S${x.seasonNumber} E${x.episodeNumber}`,
        have: x.hasFile, art: poster(x.series ?? {}), href: x.series?.titleSlug && `${g.baseUrl}/series/${x.series.titleSlug}`,
      }));
      return list.flatMap((x) => [["inCinemas", "In cinemas"], ["digitalRelease", "Digital"], ["physicalRelease", "Disc"]].filter(([k]) => x[k]).map(([k, note]) => ({
        // film dates have no time, so take the day as written instead of converting midnight UTC to the evening before
        kind: "film", id: x.tmdbId ? `film-${x.tmdbId}` : `${g.service_name}-${x.id}`, at: new Date(`${x[k].slice(0, 10)}T00:00:00`), title: x.title, note,
        have: x.hasFile, art: poster(x), href: x.titleSlug && `${g.baseUrl}/movie/${x.titleSlug}`,
      })));
    }));
    const failed = integrations.filter((g, i) => res[i].status === "rejected").map((g) => g.service_name);
    const all = res.flatMap((r) => r.value ?? []).filter((x) => x.at >= first && x.at < plus(lastDay, 1)).sort((a, b) => a.at - b.at || a.title.localeCompare(b.title));
    // the same episode or film from the regular and the 4K app counts once, downloaded when either copy is. The first app in the list gives the link
    const once = new Map();
    for (const x of all) {
      const key = [x.id, x.note, +dayOf(x.at)].join(), had = once.get(key);
      if (had) had.have ||= x.have; else once.set(key, x);
    }
    return { items: [...once.values()], failed };
  };

  const card = (group) => {
    const x = group[0];
    const a = el(x.href ? "a" : "div", "hb-poster");
    if (x.href) { a.href = x.href; a.target = "_blank"; a.rel = "noreferrer"; }
    a.title = [x.title, ...group.map((e) => `${e.note} · ${nice(e.at)}${e.have ? " · downloaded" : ""}`)].join("\n");
    const art = el("div", "art");
    art.append(el("span", "none", x.title));
    if (x.art.length) {
      const img = el("img");
      const urls = [...x.art];
      img.alt = ""; img.loading = "lazy"; img.referrerPolicy = "no-referrer";
      img.onerror = () => { if (urls.length) img.src = urls.shift(); else img.remove(); };
      img.src = urls.shift();
      art.append(img);
    }
    if (x.have) { const b = el("span", "have", "✓"); b.setAttribute("aria-label", "Downloaded"); art.append(b); }
    // more episodes on the same day are counted in the line below, later ones are in the tooltip
    const same = group.filter((e) => +dayOf(e.at) === +dayOf(x.at));
    const note = x.kind === "tv" && same.length > 1 ? `${x.note}, +${same.length - 1}` : x.note;
    a.append(art, el("b", "", x.title), el("small", "", `${note} · ${nice(x.at)}`));
    return a;
  };

  let pick = null; // null: coming up; {day}: one day; {month}: a whole month
  let box, drawn = "", turn = 0;
  const calCard = () => document.querySelector('.service[id="hb-cal-posters"] .service-card');
  // The day buttons on screen with their dates, counted from the Sunday on or before the 1st. Homepage's own numbers can't
  // be used: around New Year it can leave out the first week (January 2027 starts at the 3rd).
  const month = (c) => {
    const heading = [...c.querySelectorAll("button")].find((b) => /^\p{L}+ \d{4}$/u.test(b.textContent));
    const first = heading && new Date(`1 ${heading.textContent}`);
    if (!first || isNaN(first)) return null;
    const days = [...c.querySelectorAll(".flex-wrap > button")];
    return days.length ? { first, heading, days: days.map((b, i) => [b, plus(first, i - first.getDay())]) } : null;
  };
  const drawPosters = async () => {
    const mine = ++turn;
    const today = dayOf(new Date());
    const [from, to, label] = pick?.day ? [pick.day, pick.day, nice(pick.day)]
      : pick?.month ? [pick.month, new Date(pick.month.getFullYear(), pick.month.getMonth() + 1, 0), pick.month.toLocaleDateString("en-US", { month: "long", year: "numeric" })]
      : [today, plus(today, AHEAD), "Coming up"];
    const { items: found, failed } = await releases(from, to);
    if (mine !== turn) return; // something else was picked meanwhile
    const sig = JSON.stringify([label, +today, failed, found]);
    if (sig === drawn) return;
    drawn = sig;
    const groups = new Map();
    for (const x of found) groups.set(x.id, [...(groups.get(x.id) ?? []), x]);
    const head = el("div", "head");
    head.append(el("h3", "", label));
    if (pick) { const back = el("button", "", "Back to coming up"); back.type = "button"; back.onclick = () => { pick = null; drawPosters(); }; head.append(back); }
    const row = el("div", "row");
    row.append(...[...groups.values()].map(card));
    box.replaceChildren(head, row);
    if (failed.length) box.append(el("p", "", `${failed.join(" and ")} didn't answer, so some releases may be missing.`));
    else if (!groups.size) box.append(el("p", "", pick?.day ? "Nothing on this day." : "Nothing scheduled."));
  };
  // The calendar itself: each day gets its own number and a bar per title. A title always has the same colour,
  // so a weekly show is easy to follow down the month.
  const hue = (s) => { let h = 7; for (const ch of s) h = (h * 31 + ch.codePointAt(0)) % 3600; return Math.round((h * 137.5) % 360); };
  const dayTile = (d, list) => {
    const box = el("span", "hb-day");
    box.append(el("span", "num", String(d.getDate())));
    if (!list.length) return box;
    // room for three lines; with more than three titles the third one becomes "+N more" (phones have no text and keep the bar)
    const bars = el("span", `bars${list.length > 3 ? " many" : ""}`);
    for (const x of list.slice(0, 3)) {
      const b = el("span", `bar${x.have ? " have" : ""}`);
      b.append(el("span", "", x.title));
      b.style.setProperty("--h", hue(x.title));
      bars.append(b);
    }
    if (list.length > 3) bars.append(el("span", "rest", `+${list.length - 2} more`));
    box.append(bars);
    return box;
  };
  const drawDays = async (c) => {
    const m = month(c);
    if (!m) return;
    const { items: found } = await releases(m.days[0][1], m.days.at(-1)[1]);
    const today = +dayOf(new Date());
    const out = (d) => d.getMonth() !== m.first.getMonth();
    m.days.forEach(([b, d], i) => {
      const week = m.days.slice(i - (i % 7), i - (i % 7) + 7);
      const titles = new Map(); // a title once a day; with several episodes it counts as downloaded when all of them are
      for (const x of found) if (+dayOf(x.at) === +d) titles.set(x.id, { ...x, have: x.have && (titles.get(x.id)?.have ?? true) });
      const list = [...titles.values()];
      const state = [+d === today && "today", +d < today && "past", out(d) && "out", +d === +(pick?.day ?? 0) && "picked", week.every(([, w]) => out(w)) && "spare"].filter(Boolean).join(" ");
      if (b.dataset.hb !== state) b.dataset.hb = state;
      const sig = JSON.stringify([+d, list.map((x) => [x.id, x.title, x.note, x.have])]);
      const old = b.querySelector(".hb-day");
      if (old?.dataset.sig === sig) return;
      old?.remove();
      const tile = dayTile(d, list);
      tile.dataset.sig = sig;
      b.append(tile);
      b.title = list.map((x) => `${x.title} · ${x.note}${x.have ? " · downloaded" : ""}`).join("\n");
    });
  };
  const posters = () => {
    const c = calCard();
    if (!c) return;
    if (!box) {
      box = el("div"); box.id = "hb-posters";
      box.append(el("p", "", "Loading…"));
    }
    if (box.parentNode !== c) { c.append(box); pick = null; } // the tab was opened again
    drawPosters();
    drawDays(c);
  };
  document.addEventListener("click", (e) => {
    const b = e.target.closest?.("button");
    const c = calCard();
    if (!b || !c?.contains(b) || box?.contains(b)) return;
    const m = month(c); // read before Homepage redraws the month
    if (!m) return;
    const day = m.days.find(([x]) => x === b)?.[1];
    if (day) {
      pick = +day === +(pick?.day ?? 0) ? null : { day };
      e.stopPropagation(); // Homepage would pick its own date for this button, which can be another one
    }
    else if (b === m.heading) {
      // from another month: back to today. Already there: switch between coming up and the whole month
      const now = new Date(), current = new Date(now.getFullYear(), now.getMonth(), 1);
      pick = +m.first === +current && !pick ? { month: current } : null;
    }
    else {
      const next = new Date(m.first.getFullYear(), m.first.getMonth() + (b.textContent.trim() === "<" ? -1 : 1), 1);
      pick = { month: next };
    }
    setTimeout(posters, 60);
  }, true);

  /* ---------- GPU row under CPU, Power row under Temp, and the network tile left of the disks ----------
     The server's overall GPU usage, then GPU power / package power (the whole processor chip) in watts, then what
     the server's network port receives and sends (local traffic included).
     The gpu-stats container takes a reading every 3 seconds. Its address is set on the Beszel tile in services.yaml. */
  let gpuRow, powerRow, netTile;
  const placeGpu = () => {
    const boxes = [...document.querySelectorAll("#widgets-wrap .widget-container")].filter((b) => b.querySelector(".information-widget-resource"));
    [gpuRow, powerRow].forEach((row, i) => {
      const box = boxes[i]?.firstElementChild;
      if (box && row.parentNode !== box) box.append(row);
    });
    if (boxes[2] && netTile.nextSibling !== boxes[2]) boxes[2].before(netTile);
  };
  const speed = (bps) => {
    const [n, unit] = bps >= 999.5e6 ? [bps / 1e9, "Gbps"] : bps >= 999.5e3 ? [bps / 1e6, "Mbps"] : [bps / 1e3, "kbps"];
    return `${n.toFixed(unit !== "kbps" && n < 99.95 ? 1 : 0)} ${unit}`;
  };
  let gpuTime, gpuSeen = 0; // the last reading's own time, and when this page first saw it
  const readGpu = async () => {
    if (document.hidden) return;
    let use = "–", power = "–", down = "–", up = "–"; // no answer, or the readings have stopped
    try {
      const x = tile("Beszel");
      const g = await json(`/api/services/proxy?${new URLSearchParams({ group: x.group, service: x.name, index: 0 })}`);
      if (g.time !== gpuTime) { gpuTime = g.time; gpuSeen = Date.now(); }
      if (g.time && Date.now() - gpuSeen < 15000) {
        use = `${Math.round(g.usage)}%`;
        power = `${g.gpu_watts.toFixed(1)}/${g.package_watts.toFixed(1)} W`;
        down = speed(g.down_bps); up = speed(g.up_bps);
      }
    } catch (e) { /* shown as – */ }
    gpuRow.lastChild.textContent = use; powerRow.lastChild.textContent = power;
    netTile.firstChild.lastChild.textContent = down; netTile.lastChild.lastChild.textContent = up;
  };
  const startGpu = () => {
    let downRow, upRow;
    [gpuRow, powerRow, downRow, upRow] = [["gpu", "GPU"], ["power", "Power"], ["net down", "Down"], ["net up", "Up"]].map(([icon, name]) => {
      const row = el("div", `hb-stat ${icon}`);
      row.append(el("i"), el("b", "", name), el("span", "", "–"));
      return row;
    });
    powerRow.title = "GPU / whole processor chip";
    netTile = el("div", "hb-net"); netTile.title = "The server's network port"; netTile.append(downRow, upRow);
    placeGpu(); readGpu();
    setInterval(placeGpu, 2000); setInterval(readGpu, 3000);
    document.addEventListener("visibilitychange", () => { gpuSeen = Date.now(); readGpu(); });
  };

  const start = async () => {
    freshStyles().catch(() => {}); // the page works either way
    buildSky();
    try {
      tiles = (await json("/api/services")).flatMap((g) => g.services.map((s) => ({ ...s, group: g.name })));
    } catch (e) { return; }
    startGpu();
    posters();
    setInterval(posters, 2000); // attaches them when the tab is opened
    if (q.get("live") === "0") return;
    live = el("div"); live.id = "hb-live"; live.setAttribute("aria-live", "polite");
    place();
    let width = 0;
    new ResizeObserver(() => { if (live.clientWidth !== width) { width = live.clientWidth; render(); } }).observe(live);
    setInterval(place, 2000); // puts the pills back if Homepage redraws its header
    setInterval(placeAhead, 2000); // the same for the card, when its tab is opened or a stream is added
    if (q.get("live") === "demo") return draw(demo());
    poll();
    setInterval(poll, EVERY);
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) return;
      SOURCES.forEach((s) => s.again?.());
      poll();
    });
  };
  start();
})();
