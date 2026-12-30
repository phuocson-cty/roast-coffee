// Layout check of the web roast screen in a real browser. Not a vitest test (vitest only takes *.test.ts).
//
// It drives one batch through idle, roasting, a question, development and after Drop on tablet, desktop and phone sizes,
// short phones (320x480, 375x548, 390x600) and sideways phones (844x390, 667x375), and prints PASS or FAIL per line: the mark
// bar never moves and is always whole; nothing overlaps or is cut; target sizes, text size, contrast and one accent; the
// chart's height; banners, editors, the note field, the menu, the toast and dialogs.
//
// Run it (bash, from the repo root; Google Chrome must be installed):
//   1. npm run build
//   2. Write <tmp>/config.yaml for a throwaway simulator (it has a roastery, so no setup banner is up):
//        locale: vi
//        machine: { profile: simulator, port: sim }
//        roastery: { name: Walk Roastery, prefix: PS }
//        paths:
//          dataDir: <tmp>/data
//          logsDir: <tmp>/logs
//          backupsDir: <tmp>/backups
//          socket: <socket>
//      <socket> is <tmp>/roastd.sock; on Windows a pipe, '\\.\pipe\roastd-walk'.
//   3. In two terminals:
//        ROASTD_CONFIG=<tmp>/config.yaml ROASTD_SOCKET='<socket>' node apps/roastd/dist/cli.js run
//        ROASTD_SOCKET='<socket>' ROAST_WEB_HOST=127.0.0.1 ROAST_WEB_PORT=18231 ROAST_WEB_PIN_FILE=<tmp>/pin.json node apps/roast-web/dist/cli.js
//   4. Hand this file to the Playwright MCP tool browser_run_code_unsafe (parameter `filename`). With any other Playwright
//      install, call the function below with a page. It launches its own headless Chrome, so the CSS viewport is exactly the
//      size asked for. It takes a few minutes, needs a simulator with no batch running, and leaves it that way.
async (page) => {
  const BASE = 'http://127.0.0.1:18231/';
  const SHOTS = ''; // an absolute folder to keep a screenshot of every state; '' takes none
  const VIEWPORTS = [
    { w: 820, h: 1100, kind: 'ipad' },
    { w: 768, h: 950, kind: 'ipad' },
    { w: 1180, h: 740, kind: 'ipad' },
    { w: 1024, h: 690, kind: 'ipad' },
    { w: 390, h: 844, kind: 'phone' },
    { w: 390, h: 664, kind: 'phone' },
    { w: 1920, h: 1080, kind: 'desk' },
  ];
  // Screens smaller than the designed ones. The marks must be whole there; what is above them may scroll.
  const SHORT = [
    { w: 375, h: 548, kind: 'phone' },
    { w: 390, h: 600, kind: 'phone' },
    { w: 320, h: 480, kind: 'phone' },
  ];
  const THEMES = ['light', 'dark', 'warm'];
  const SHOT_THEMES = ['light', 'dark'];
  const name = (v) => `${v.w}x${v.h}`;

  const browser = await page.context().browser().browserType().launch({ channel: 'chrome', headless: true });
  const context = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1, hasTouch: true });
  const p = await context.newPage();
  const sent = [];
  const errors = [];
  p.on('websocket', (ws) => ws.on('framesent', (f) => sent.push(String(f.payload))));
  p.on('pageerror', (e) => errors.push(String(e)));
  p.on('console', (m) => m.type() === 'error' && !m.text().includes('favicon') && !m.text().includes('404') && errors.push(m.text()));

  const lines = new Map(); // acceptance line -> list of failures
  const counts = new Map();
  const check = (line, ok, detail) => {
    if (!lines.has(line)) lines.set(line, []);
    counts.set(line, (counts.get(line) ?? 0) + 1);
    if (!ok) lines.get(line).push(detail);
  };
  const L = {
    marks: '1 mark bar rectangle identical in IDLE, ROASTING, question, DEVELOPMENT, SUMMARY',
    slot: '2 strip height equals phase-bar height',
    dock: '3 dock height identical with and without a question',
    scroll: '4 the roast tab does not scroll, nothing is cut off',
    hit: '5a every mark button is hit by elementFromPoint at its centre',
    size: '5b marks >= 64 px (phone) / 80 px (iPad), other targets >= 44 px',
    accent: '6 at most one accent-filled element in each state',
    clip: '7 no clipped or overlapping text in top bar, strip, dock, mark bar',
    font: 'look: no text below 13 px',
    contrast: 'look: muted text >= 4.5:1, a mark not yet possible >= 3:1',
    chart: 'layout: the chart is at least 120 px high',
    open: 'opens over the chart: editor, note, strip edit, menu never over the mark bar, marks unmoved',
    abort: 'abort: top bar, armed state shown, the button does not move',
    banner: 'a banner takes height from the chart, never moves the mark bar',
    toast: 'toast over the chart, never over the top bar or mark bar',
    sideways: 'phone sideways 844x390 and 667x375: nothing overlaps (scrolling allowed)',
    one: 'one question at a time',
    remount: 'turning the device remounts nothing; typed note survives',
    weight: 'an unchanged roasted weight is not sent',
    esc: 'Esc on a dialog does not mute the next unsaved-changes warning',
    note: 'unsent note text survives Xả and can be sent on the next batch',
    errors: 'no page errors',
    short: '320x480, 375x548, 390x600 with no banner, one, and three warnings: every mark whole, >= 64 px, hit; no sideways scroll; the dock reachable',
    readable: 'short phones: the chart is 120 px high, and at 375x548 and 390x600 with up to one banner all of it shows',
    action: 'short and sideways phones: a banner action is whole, >= 44 px and pressable, its text not cut; several banners hide none',
    over: 'a toast shows above an open dialog, and lies on the chart again when it is closed',
    edit: 'the strip edit panel never reaches the mark bar (with and without a banner, with a validation error), its Save reachable',
    pops: 'on a short screen the editor and the note field open inside the screen',
    under: 'the toast is over the chart and under editors, note field, edit panel and menu',
    menu: 'the menu closes on an outside tap, on a turn past 600 px and on a change of state',
    wrap: 'top bar with the e-mail button: no button or status text overlaps or is cut at 600-640 px upright and on sideways phones',
    empty: 'Save on an empty weight field asks for a number and sends nothing',
  };

  const size = async (v) => {
    await p.setViewportSize({ width: v.w, height: v.h });
    await p.waitForTimeout(220);
  };
  const theme = async (t) => {
    await size(VIEWPORTS.at(-1));
    await p.locator('.theme-pick select').selectOption(t);
    await p.waitForTimeout(100);
  };

  const measure = () =>
    p.evaluate(() => {
      const round = (n) => Math.round(n * 10) / 10;
      const box = (el) => {
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return [round(r.x), round(r.y), round(r.width), round(r.height)];
      };
      const visible = (el) => {
        if (el.closest('[hidden], .sr-only, .next .lbl')) return false;
        const r = el.getBoundingClientRect();
        const s = getComputedStyle(el);
        return r.width > 1 && r.height > 1 && s.visibility !== 'hidden' && s.display !== 'none';
      };
      const label = (el) => `${el.tagName.toLowerCase()}.${String(el.className).split(' ').join('.')} "${(el.textContent || el.value || '').trim().slice(0, 30)}"`;
      const ownText = (el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim() !== '');
      const parse = (c) => {
        const nums = c.match(/[\d.]+/g)?.map(Number) ?? [0, 0, 0, 0];
        if (c.startsWith('color(')) return [nums[0] * 255, nums[1] * 255, nums[2] * 255, nums[3] ?? 1];
        return [nums[0], nums[1], nums[2], nums[3] ?? 1];
      };
      const background = (el) => {
        const chain = [];
        for (let e = el; e; e = e.parentElement) chain.unshift(parse(getComputedStyle(e).backgroundColor));
        return chain.reduce((under, over) => [0, 1, 2].map((i) => over[i] * over[3] + under[i] * (1 - over[3])), [255, 255, 255]);
      };
      const lum = (c) => {
        const [r, g, b] = c.map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const contrast = (el) => {
        const [hi, lo] = [lum(parse(getComputedStyle(el).color).slice(0, 3)), lum(background(el))].sort((a, b) => b - a);
        return round((hi + 0.05) / (lo + 0.05));
      };
      const probe = document.createElement('div');
      document.body.appendChild(probe);
      const colour = (v) => {
        probe.style.color = `var(${v})`;
        return getComputedStyle(probe).color;
      };
      const acc = colour('--acc');
      const dim = colour('--dim');
      probe.remove();

      const all = [...document.querySelectorAll('.app *')].filter(visible);
      const marks = [...document.querySelectorAll('.marks .btn')];
      const hit = marks.map((b) => {
        const r = b.getBoundingClientRect();
        const at = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        return at === b || b.contains(at);
      });
      const small = [...document.querySelectorAll('.app button, .app input, .app select')]
        .filter((el) => visible(el) && !el.closest('.marks'))
        .filter((el) => el.getBoundingClientRect().width < 43.9 || el.getBoundingClientRect().height < 43.9)
        .map((el) => `${label(el)} ${box(el).slice(2).join('x')}`);
      const accent = all.filter((el) => getComputedStyle(el).backgroundColor === acc).map(label);
      const fonts = all.filter((el) => (ownText(el) || el.matches('input, select')) && parseFloat(getComputedStyle(el).fontSize) < 12.95).map((el) => `${label(el)} ${getComputedStyle(el).fontSize}`);

      const clipped = [];
      for (const region of document.querySelectorAll('.top, .slot, .dock, .marks')) {
        const texts = [...region.querySelectorAll('*')].filter((el) => visible(el) && ownText(el) && !el.matches('.batch-line, option'));
        for (const el of texts) {
          if (el.clientWidth > 0 && (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1))
            clipped.push(`${label(el)} needs ${el.scrollWidth}x${el.scrollHeight} has ${el.clientWidth}x${el.clientHeight}`);
          const r = el.getBoundingClientRect();
          for (let a = el.parentElement; a && region.contains(a); a = a.parentElement) {
            if (getComputedStyle(a).overflow === 'visible') continue;
            const o = a.getBoundingClientRect();
            if (r.right > o.right + 1 || r.bottom > o.bottom + 1 || r.left < o.left - 1) clipped.push(`${label(el)} cut by ${label(a)}`);
          }
          if (r.right > innerWidth + 0.5 || r.left < -0.5) clipped.push(`${label(el)} off screen`);
        }
        // Nothing laid over anything else in the same row (what opens from the dock or the strip is meant to).
        const leaves = [...region.querySelectorAll('button, input, select, .top-item, .laststrip-id, .laststrip-fig')].filter(
          (el) => visible(el) && !el.closest('.chip-pop, .notebox, .laststrip-edit, .top-menu.open'),
        );
        for (let i = 0; i < leaves.length; i++)
          for (let j = i + 1; j < leaves.length; j++) {
            if (leaves[i].contains(leaves[j]) || leaves[j].contains(leaves[i])) continue;
            const a = leaves[i].getBoundingClientRect();
            const b = leaves[j].getBoundingClientRect();
            if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) clipped.push(`${label(leaves[i])} over ${label(leaves[j])}`);
          }
      }
      // The strip's figures block hides what overflows it: compare what it needs with what it has.
      const figs = document.querySelector('.laststrip-figs');
      if (figs && figs.scrollWidth > figs.clientWidth + 1) clipped.push(`strip figures need ${figs.scrollWidth} have ${figs.clientWidth}`);
      const info = document.querySelector('.top-info');
      if (info && info.scrollHeight > info.clientHeight + 1) clipped.push(`top status needs ${info.scrollHeight} high, has ${info.clientHeight}`);

      const muted = all.filter((el) => ownText(el) && getComputedStyle(el).color === dim && !el.closest('.marks')).map((el) => [contrast(el), label(el)]);
      const quiet = marks.filter((b) => b.classList.contains('dim') && !b.classList.contains('done')).map((b) => [contrast(b.querySelector('span')), label(b)]);
      const done = marks.filter((b) => b.classList.contains('done')).flatMap((b) => [...b.querySelectorAll('span, small')].map((el) => [contrast(el), label(b)]));

      const se = document.scrollingElement;
      const app = document.querySelector('.app');
      return {
        inner: [innerWidth, innerHeight],
        page: [se.scrollHeight, se.clientHeight, se.scrollWidth, se.clientWidth],
        app: [app.scrollHeight, app.clientHeight, app.scrollWidth, app.clientWidth],
        body: ((b) => (b ? [b.scrollHeight, b.clientHeight, b.scrollWidth, b.clientWidth] : [0, 0, 0, 0]))(document.querySelector('.tab-body')),
        marks: marks.map((b) => box(b).join(',')).join(' | '),
        markH: marks.length ? Math.min(...marks.map((b) => b.getBoundingClientRect().height)) : 0,
        markBottom: Math.max(...marks.map((b) => b.getBoundingClientRect().bottom)),
        marksTop: document.querySelector('.marks')?.getBoundingClientRect().top,
        hit,
        slotChild: box(document.querySelector('.slot > *')),
        dock: box(document.querySelector('.dock')),
        chart: box(document.querySelector('.chartbox')),
        top: box(document.querySelector('.top')),
        small,
        accent,
        fonts,
        clipped,
        muted: muted.sort((a, b) => a[0] - b[0])[0] ?? null,
        quiet: quiet.sort((a, b) => a[0] - b[0])[0] ?? null,
        done: done.sort((a, b) => a[0] - b[0])[0] ?? null,
        chips: document.querySelectorAll('.chip').length,
        state: document.querySelector('.tab')?.className,
      };
    });

  const base = {}; // per viewport: the IDLE rectangles
  const table = [];
  const picture = async (file, options = {}) => SHOTS && p.screenshot({ path: `${SHOTS}/${file}.png`, ...options });
  const shot = (v, state, t = 'light') => picture(`${name(v)}-${state}${t === 'light' ? '' : `-${t}`}`);

  /** Every viewport and theme of one state. */
  const state = async (id) => {
    for (const t of THEMES) {
      await theme(t);
      for (const v of VIEWPORTS) {
        await size(v);
        const m = await measure();
        const at = `${name(v)} ${id} ${t}`;
        const over = await stacked();
        check(L.clip, over.length === 0, `${at}: ${over.join('; ')}`);
        base[name(v)] ??= m;
        const b = base[name(v)];
        check(L.marks, m.marks === b.marks, `${at}: ${m.marks} != ${b.marks}`);
        check(L.slot, m.slotChild && m.slotChild[3] === 52, `${at}: ${m.slotChild}`);
        check(L.dock, m.dock[3] === b.dock[3], `${at}: ${m.dock[3]} != ${b.dock[3]}`);
        check(L.scroll, m.page[0] === m.page[1] && m.page[2] === m.page[3] && m.app[0] <= m.app[1] && m.app[2] <= m.app[3] && m.body[0] <= m.body[1] && m.body[2] <= m.body[3] && m.markBottom <= v.h - 7.5, `${at}: page ${m.page} app ${m.app} body ${m.body} marks end ${m.markBottom}`);
        check(L.hit, m.hit.length === 6 && m.hit.every(Boolean), `${at}: ${m.hit}`);
        check(L.size, m.markH >= (v.kind === 'phone' ? 64 : 80) - 0.1 && m.small.length === 0, `${at}: mark ${m.markH}; ${m.small}`);
        check(L.accent, m.accent.length <= 1, `${at}: ${m.accent}`);
        check(L.clip, m.clipped.length === 0, `${at}: ${m.clipped.slice(0, 4).join('; ')}`);
        check(L.font, m.fonts.length === 0, `${at}: ${m.fonts.slice(0, 4).join('; ')}`);
        check(L.contrast, (!m.muted || m.muted[0] >= 4.5) && (!m.quiet || m.quiet[0] >= 3) && (!m.done || m.done[0] >= 4.5), `${at}: muted ${m.muted} quiet ${m.quiet} done ${m.done}`);
        check(L.chart, m.chart[3] >= 120, `${at}: ${m.chart[3]}`);
        if (id === 'question') check(L.one, m.chips === 1, `${at}: ${m.chips} chips`);
        if (t === 'light') table.push({ v: name(v), id, marks: m.marks.split(' | ')[0], markH: m.markH, slot: m.slotChild?.[3], dock: m.dock[3], chart: m.chart[3], top: m.top[3], scroll: `${m.page[0]}/${m.page[1]}` });
        if (SHOT_THEMES.includes(t)) await shot(v, id, t);
      }
    }
    await theme('light');
  };

  const marksNow = () => p.evaluate(() => [...document.querySelectorAll('.marks .btn')].map((b) => { const r = b.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map((n) => Math.round(n * 10) / 10).join(','); }).join(' | '));

  /** What `selector` opens stays on screen, above the mark bar, and the marks do not move. */
  const overChart = async (v, what, selector) => {
    const r = await p.evaluate((sel) => {
      const el = document.querySelector(sel);
      const b = el.getBoundingClientRect();
      const inside = [...el.querySelectorAll('button, input, select')].filter((c) => c.getBoundingClientRect().width > 1);
      const lost = [...el.querySelectorAll('*')]
        .filter((c) => c.getBoundingClientRect().width > 1 && [...c.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim() !== ''))
        .filter((c) => c.clientWidth > 0 && (c.scrollWidth > c.clientWidth + 1 || c.scrollHeight > c.clientHeight + 1))
        .map((c) => c.textContent);
      return {
        lost,
        top: b.top,
        bottom: b.bottom,
        left: b.left,
        right: b.right,
        marksTop: document.querySelector('.marks').getBoundingClientRect().top,
        small: inside.filter((c) => c.getBoundingClientRect().height < 43.9 || c.getBoundingClientRect().width < 43.9).map((c) => c.textContent || c.id),
        cut: el.scrollHeight - el.clientHeight,
      };
    }, selector);
    const at = `${name(v)} ${what}`;
    check(L.open, r.top >= 0 && r.left >= -0.5 && r.right <= v.w + 0.5 && r.bottom <= r.marksTop, `${at}: ${JSON.stringify(r)}`);
    check(L.open, (await marksNow()) === base[name(v)].marks, `${at}: marks moved`);
    check(L.size, r.small.length === 0, `${at}: small ${r.small}`);
    check(L.clip, r.lost.length === 0, `${at}: cut text ${r.lost}`);
  };

  const bannerTest = async (id) => {
    for (const v of VIEWPORTS) {
      await size(v);
      await p.evaluate(() => {
        const d = document.createElement('div');
        d.className = 'banner setup-banner walk-banner';
        d.innerHTML = '<strong>Chưa hoàn tất cài đặt, nên máy rang có thể chưa được ghi lại.</strong><button type="button" class="btn set-btn">Mở cài đặt</button>';
        document.querySelector('.banners').appendChild(d);
      });
      await p.waitForTimeout(150);
      const cut = await p.evaluate(() => document.querySelector('.banners').scrollHeight - document.querySelector('.banners').clientHeight);
      check(L.banner, cut <= 1, `${name(v)} ${id}: the banner alone is cut by ${cut}`);
      const alone = await measure();
      check(L.banner, alone.marks === base[name(v)].marks && alone.body[0] <= alone.body[1] && alone.chart[3] >= 120, `${name(v)} ${id} banner alone: chart ${alone.chart[3]} body ${alone.body}`);
      // Then the most the status row can be asked to say at once, on top of it.
      await p.evaluate(() => {
        for (const text of ['Máy rang không có tín hiệu', 'Đồng hồ chưa đồng bộ', 'Email chờ gửi: 2']) {
          const s = document.createElement('span');
          s.className = 'top-item warn walk-warn';
          s.textContent = text;
          document.querySelector('.top-info').appendChild(s);
        }
      });
      await p.waitForTimeout(150);
      const m = await measure();
      const at = `${name(v)} ${id}`;
      check(L.banner, m.marks === base[name(v)].marks && m.page[0] === m.page[1] && m.app[0] <= m.app[1] && m.chart[3] >= 120, `${at} with warnings: chart ${m.chart[3]} app ${m.app} marks ${m.marks === base[name(v)].marks}`);
      check(L.clip, m.clipped.length === 0, `${at} with warnings: ${m.clipped.slice(0, 4).join('; ')}`);
      table.push({ v: name(v), id: `${id}+banner`, marks: m.marks.split(' | ')[0], markH: m.markH, slot: m.slotChild?.[3], dock: m.dock[3], chart: m.chart[3], top: m.top[3], scroll: `${m.page[0]}/${m.page[1]}` });
      await shot(v, `${id}-banner`);
      await p.evaluate(() => document.querySelectorAll('.walk-banner, .walk-warn').forEach((el) => el.remove()));
    }
  };

  const SIDEWAYS = [
    { w: 844, h: 390 },
    { w: 667, h: 375 },
  ];
  const sideways = async (id) => {
    for (const v of SIDEWAYS) {
    await size(v);
    const bad = await p.evaluate(() => {
      const parts = ['.top', '.cards', '.slot > *', '.chartwrap', '.dock', '.marks'].map((s) => [s, document.querySelector(s).getBoundingClientRect()]);
      const out = [];
      const body = document.querySelector('.tab-body').getBoundingClientRect();
      for (const b of document.querySelectorAll('.marks .btn')) {
        const r = b.getBoundingClientRect();
        if (r.top < body.bottom - 0.5 || r.bottom > innerHeight + 0.5 || r.right > innerWidth + 0.5) out.push('a mark is not whole under the scrolled part');
      }
      // Compare what is in the scrolled part by what of it shows.
      for (const p of parts) if (p[0] !== '.top' && p[0] !== '.marks') {
        const r = p[1];
        p[1] = { left: r.left, right: r.right, top: Math.max(r.top, body.top), bottom: Math.min(r.bottom, body.bottom) };
      }
      for (let i = 0; i < parts.length; i++)
        for (let j = i + 1; j < parts.length; j++) {
          const [a, b] = [parts[i][1], parts[j][1]];
          if (a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5) out.push(`${parts[i][0]} over ${parts[j][0]}`);
        }
      if (document.scrollingElement.scrollWidth > innerWidth) out.push('scrolls sideways');
      return out;
    });
    bad.push(...(await stacked()));
    check(L.sideways, bad.length === 0, `${name(v)} ${id}: ${bad}`);
    await shot(v, `${id}-sideways`);
    }
  };

  const toastTest = async (v) => {
    const r = await p.evaluate(() => {
      const t = document.querySelector('.toast');
      if (!t) return null;
      const b = t.getBoundingClientRect();
      return { top: b.top, bottom: b.bottom, topEnd: document.querySelector('.top').getBoundingClientRect().bottom, marksTop: document.querySelector('.marks').getBoundingClientRect().top, inChart: !!t.closest('.chartwrap') };
    });
    check(L.toast, r !== null && r.inChart && r.top >= r.topEnd && r.bottom <= r.marksTop, `${name(v)}: ${JSON.stringify(r)}`);
  };

  /** The parts above the mark bar keep their own height and follow each other: a squeezed row draws over the next. */
  const stacked = () =>
    p.evaluate(() => {
      const bad = [];
      const q = (s) => document.querySelector(s);
      const cards = q('.tab-body > .cards');
      const need = q('.cards-big').offsetHeight + q('.cards-small').offsetHeight;
      if (cards.getBoundingClientRect().height < need - 0.5) bad.push(`cards are ${cards.getBoundingClientRect().height} high, need ${need}`);
      const side = matchMedia('(orientation: landscape) and (min-width: 900px)').matches;
      const order = side ? ['.slot > :first-child', '.chartwrap'] : ['.tab-body > .cards', '.slot > :first-child', '.chartwrap', '.dock'];
      const drawn = order.filter((s) => q(s).getClientRects().length > 0);
      for (let i = 1; i < drawn.length; i++)
        if (q(drawn[i]).getBoundingClientRect().top < q(drawn[i - 1]).getBoundingClientRect().bottom - 0.5) bad.push(`${drawn[i]} is over ${drawn[i - 1]}`);
      return bad;
    });

  const addBanner = (warnings) =>
    p.evaluate((warn) => {
      const d = document.createElement('div');
      d.className = 'banner setup-banner walk-banner';
      d.innerHTML = '<strong>Chưa hoàn tất cài đặt, nên máy rang có thể chưa được ghi lại.</strong><button type="button" class="btn set-btn">Mở cài đặt</button>';
      document.querySelector('.banners').appendChild(d);
      if (!warn) return;
      for (const text of ['Máy rang không có tín hiệu', 'Đồng hồ chưa đồng bộ', 'Email chờ gửi: 2']) {
        const s = document.createElement('span');
        s.className = 'top-item warn walk-warn';
        s.textContent = text;
        document.querySelector('.top-info').appendChild(s);
      }
    }, warnings);
  const clearBanner = () => p.evaluate(() => document.querySelectorAll('.walk-banner, .walk-warn').forEach((el) => el.remove()));
  const toEnd = () => p.evaluate(() => { const b = document.querySelector('.tab-body'); b.scrollTop = b.scrollHeight; });
  const toTop = () => p.evaluate(() => { document.querySelector('.tab-body').scrollTop = 0; });

  /** The setup banner's button is whole on screen and nothing is over it; its text is all there. */
  const actionTest = async (at, wholeText) => {
    const r = await p.evaluate(() => {
      const button = document.querySelector('.setup-banner .btn');
      const b = button.getBoundingClientRect();
      const points = [[b.x + b.width / 2, b.y + b.height / 2], [b.x + 4, b.y + 4], [b.right - 4, b.bottom - 4], [b.x + 4, b.bottom - 4], [b.right - 4, b.y + 4]];
      const text = document.querySelector('.setup-banner strong');
      const rows = [...document.querySelectorAll('.banners > .banner')].map((el) => el.getBoundingClientRect());
      return {
        w: Math.round(b.width),
        h: Math.round(b.height),
        inside: b.top >= 0 && b.bottom <= innerHeight && b.left >= 0 && b.right <= innerWidth,
        pressable: points.every(([x, y]) => button.contains(document.elementFromPoint(x, y))),
        textCut: text.scrollHeight - text.clientHeight,
        stacked: rows.every((row, i) => i === 0 || row.top >= rows[i - 1].bottom - 0.5),
      };
    });
    check(L.action, r.w >= 44 && r.h >= 44 && r.inside && r.pressable && r.stacked && (!wholeText || r.textCut <= 1), `${at}: ${JSON.stringify(r)}`);
  };

  /** Every banner the app can show at once, in its order: the setup banner, with the only button, is the last. */
  const severalBanners = async (id) => {
    for (const v of [...SHORT, ...SIDEWAYS]) {
      await size(v);
      await toTop();
      await p.evaluate(() => {
        const add = (cls, html) => {
          const d = document.createElement('div');
          d.className = `banner walk-banner ${cls}`;
          d.innerHTML = html;
          document.querySelector('.banners').appendChild(d);
        };
        add('', '<strong>Không kết nối được roastd</strong><span>connect ENOENT /run/roastd/roastd.sock</span><span>Không có số liệu trực tiếp</span>');
        add('config', '<strong>Cảnh báo cấu hình</strong>' + '<span>config.yaml: unknown key "something.long.enough.to.wrap"</span>'.repeat(5));
        add('', '<strong>Mẻ đã chạy 31 phút: quên Xả?</strong>');
        add('setup-banner', '<strong>Chưa hoàn tất cài đặt, nên máy rang có thể chưa được ghi lại.</strong><button type="button" class="btn set-btn">Mở cài đặt</button>');
      });
      await p.waitForTimeout(150);
      const at = `${name(v)} ${id} four banners`;
      await actionTest(at, false);
      const marks = await p.evaluate(() =>
        [...document.querySelectorAll('.marks .btn')].every((b) => {
          const r = b.getBoundingClientRect();
          return r.top >= 0 && r.bottom <= innerHeight + 0.5 && r.height >= 63.9 && b.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
        }),
      );
      check(L.action, marks, `${at}: a mark is not whole`);
      await shot(v, `${id}-four-banners`);
      await clearBanner();
    }
  };

  /** Drop has just said so in a toast: a dialog opened now must not cover it. */
  const toastOverDialog = async (v) => {
    await size(v);
    await p.locator('.next-operator').click();
    await p.locator('.dialog.operator').waitFor();
    const r = await p.evaluate(() => {
      const toast = document.querySelector('.toast');
      if (!toast) return null;
      const t = toast.getBoundingClientRect();
      const dialog = document.querySelector('.dialog').getBoundingClientRect();
      return { onTop: toast.contains(document.elementFromPoint(t.x + t.width / 2, t.y + t.height / 2)), bottom: t.bottom, dialogTop: dialog.top };
    });
    check(L.over, r !== null && r.onTop, `${name(v)}: ${JSON.stringify(r)}`);
    await shot(v, 'toast-over-dialog');
    await p.locator('.dialog.operator button', { hasText: 'Hủy' }).click();
    check(L.over, (await p.locator('.chartwrap > .toast').count()) === 1, `${name(v)}: the toast did not return to the chart`);
  };

  const shortTest = async (id) => {
    for (const v of SHORT) {
      await size(v);
      for (const variant of ['plain', 'banner', 'warnings']) {
        await toTop();
        if (variant !== 'plain') await addBanner(variant === 'warnings');
        await p.waitForTimeout(150);
        const at = `${name(v)} ${id} ${variant}`;
        const look = () =>
          p.evaluate(() => {
            const marks = [...document.querySelectorAll('.marks .btn')].map((b) => {
              const r = b.getBoundingClientRect();
              const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
              return { whole: r.top >= 0 && r.bottom <= innerHeight + 0.5 && r.left >= -0.5 && r.right <= innerWidth + 0.5, h: r.height, hit: hit === b || b.contains(hit) };
            });
            const body = document.querySelector('.tab-body');
            const dock = document.querySelector('.dock').getBoundingClientRect();
            const b = body.getBoundingClientRect();
            return {
              marks,
              sideways: Math.max(document.scrollingElement.scrollWidth - innerWidth, body.scrollWidth - body.clientWidth),
              dockSeen: dock.bottom <= b.bottom + 0.5 && dock.top >= b.top - 0.5,
              marksTop: document.querySelector('.marks').getBoundingClientRect().top,
              bodyH: Math.round(b.height),
              overflow: body.scrollHeight - body.clientHeight,
              chart: Math.round(document.querySelector('.chartbox').getBoundingClientRect().height),
              chartSeen: ((c) => Math.round(Math.max(0, Math.min(c.bottom, b.bottom) - Math.max(c.top, b.top))))(document.querySelector('.chartbox').getBoundingClientRect()),
            };
          });
        const over = await stacked();
        check(L.short, over.length === 0, `${at}: ${over.join('; ')}`);
        const m = await measure();
        check(L.short, m.clipped.length === 0, `${at}: ${m.clipped.slice(0, 4).join('; ')}`);
        check(L.size, m.small.length === 0, `${at}: small ${m.small}`);
        check(L.font, m.fonts.length === 0, `${at}: ${m.fonts.slice(0, 4).join('; ')}`);
        check(L.accent, m.accent.length <= 1, `${at}: ${m.accent}`);
        const first = await look();
        check(L.short, first.marks.length === 6 && first.marks.every((m) => m.whole && m.hit && m.h >= 63.9) && first.sideways <= 0, `${at}: ${JSON.stringify(first)}`);
        await shot(v, `${id}-${variant}`);
        check(L.readable, first.chart >= 119.5 && (v.h < 548 || variant === 'warnings' || first.chartSeen >= 119.5), `${at}: chart ${first.chart}, showing ${first.chartSeen}`);
        if (variant !== 'plain') await actionTest(at, variant === 'banner');
        await toEnd();
        await p.waitForTimeout(100);
        const end = await look();
        check(L.short, end.dockSeen && end.marks.every((m) => m.whole && m.hit) && end.marksTop === first.marksTop, `${at} scrolled to the end: ${JSON.stringify(end)}`);
        table.push({ v: name(v), id: `${id} ${variant}`, marks: '', markH: Math.min(...first.marks.map((m) => m.h)), slot: '', dock: first.bodyH, chart: first.chart, top: '', scroll: `body overflow ${first.overflow}`, chartSeen: first.chartSeen });
        await clearBanner();
        await toTop();
      }
    }
  };

  /** Short screens: what the dock opens stays inside the scrolled part, which ends above the marks. */
  const shortPops = async (button, selector, close, what) => {
    for (const v of SHORT) {
      await size(v);
      await toEnd();
      await p.locator(button).first().click();
      await p.waitForTimeout(150);
      const r = await p.evaluate((sel) => {
        const el = document.querySelector(sel).getBoundingClientRect();
        const b = document.querySelector('.tab-body').getBoundingClientRect();
        return { top: el.top, bottom: el.bottom, left: el.left, right: el.right, bodyTop: b.top, marksTop: document.querySelector('.marks').getBoundingClientRect().top };
      }, selector);
      check(L.pops, r.top >= r.bodyTop - 0.5 && r.bottom <= r.marksTop && r.left >= -0.5 && r.right <= v.w + 0.5, `${name(v)} ${what}: ${JSON.stringify(r)}`);
      await shot(v, what);
      await close();
      await p.waitForTimeout(100);
      await toTop();
    }
  };

  /** The toast lies under whatever the operator opened. */
  const underToast = async (what, selector) => {
    const r = await p.evaluate((sel) => {
      const own = document.querySelector('.toast');
      const toast = own ?? document.createElement('div');
      if (!own) {
        toast.className = 'toast walk-toast';
        toast.textContent = '[00:00] Charge lúc 200,2°C và một dòng thông báo đủ dài để phủ hết bề ngang';
        document.querySelector('.chartwrap').appendChild(toast);
      }
      // A second, tall one, so there is an overlap wherever the panel is.
      const tall = document.createElement('div');
      tall.className = 'toast walk-toast';
      tall.style.height = '100%';
      tall.style.width = '100%';
      document.querySelector('.chartwrap').appendChild(tall);
      const a = tall.getBoundingClientRect();
      const el = document.querySelector(sel);
      const b = el.getBoundingClientRect();
      const x = (Math.max(a.left, b.left) + Math.min(a.right, b.right)) / 2;
      const y = (Math.max(a.top, b.top) + Math.min(a.bottom, b.bottom)) / 2;
      const overlaps = Math.max(a.left, b.left) < Math.min(a.right, b.right) && Math.max(a.top, b.top) < Math.min(a.bottom, b.bottom);
      const hit = overlaps ? document.elementFromPoint(x, y) : null;
      // Over the chart itself it shows.
      tall.style.height = '';
      tall.style.width = '';
      document.querySelectorAll('.walk-toast').forEach((n) => n.remove());
      return { overlaps, onTop: hit !== null && el.contains(hit), tag: hit?.className };
    }, selector);
    if (r.overlaps) check(L.under, r.onTop, `${what}: ${JSON.stringify(r)}`);
    return r.overlaps;
  };

  const editTest = async () => {
    let overlapped = 0;
    for (const v of [...VIEWPORTS, ...SHORT]) {
      await size(v);
      for (const banner of [false, true]) {
        await toTop();
        if (banner) await addBanner(false);
        await p.locator('.laststrip-editbtn').click();
        await p.locator('.laststrip-edit').waitFor();
        // A validation error on show: the material emptied, then Save.
        const lot = p.locator('.laststrip-edit input').first();
        await lot.fill('');
        await p.locator('.laststrip-edit .bfields-actions .btn').first().click();
        await p.waitForTimeout(150);
        const r = await p.evaluate(() => {
          const panel = document.querySelector('.laststrip-edit');
          const b = panel.getBoundingClientRect();
          const marks = [...document.querySelectorAll('.marks .btn')];
          return {
            top: b.top,
            bottom: b.bottom,
            height: b.height,
            bodyTop: document.querySelector('.tab-body').getBoundingClientRect().top,
            marksTop: document.querySelector('.marks').getBoundingClientRect().top,
            error: panel.querySelector('[role="alert"], .ferr')?.textContent ?? '',
            hit: marks.every((m) => { const r = m.getBoundingClientRect(); const at = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return at === m || m.contains(at); }),
          };
        });
        const at = `${name(v)}${banner ? ' banner' : ''}`;
        check(L.edit, r.bottom <= r.marksTop && r.height >= 44 && r.hit && r.error !== '', `${at}: ${JSON.stringify(r)}`);
        if (await underToast(`${at} edit panel`, '.laststrip-edit')) overlapped++;
        await shot(v, banner ? 'strip-edit-banner' : 'strip-edit');
        const save = await p.evaluate(() => {
          const panel = document.querySelector('.laststrip-edit');
          panel.scrollTop = panel.scrollHeight;
          const btn = panel.querySelector('.bfields-actions .btn').getBoundingClientRect();
          const at = document.elementFromPoint(btn.x + btn.width / 2, btn.y + btn.height / 2);
          return { reachable: panel.querySelector('.bfields-actions').contains(at), bottom: btn.bottom };
        });
        check(L.edit, save.reachable, `${at}: Save not reachable ${JSON.stringify(save)}`);
        await p.keyboard.press('Escape');
        await p.waitForTimeout(150);
        check(L.edit, (await p.locator('.laststrip-edit').count()) === 0, `${at}: Esc did not close the panel`);
        await clearBanner();
      }
    }
    check(L.under, overlapped > 0, 'the toast never overlapped the edit panel: nothing was tested');
  };

  const wrapTest = async () => {
    for (const v of [{ w: 600, h: 900 }, { w: 620, h: 900 }, { w: 640, h: 900 }, ...SIDEWAYS, { w: 640, h: 360 }]) {
      await size(v);
      const bad = await p.evaluate(() => {
        // The e-mail button, shown only once e-mail is set up.
        const actions = document.querySelector('.top-actions');
        const extra = !actions || actions.querySelector('[data-secondary="email"]') ? null : actions.firstElementChild.cloneNode(true);
        if (extra) {
          extra.textContent = 'Gửi email';
          actions.prepend(extra);
        }
        const out = [];
        const all = [...document.querySelectorAll('.top button, .top select, .top .top-item')].filter(
          (el) => el.getBoundingClientRect().width > 1 && !el.closest('.sr-only'),
        );
        for (const el of document.querySelectorAll('.top .top-item:not(.batch-line)'))
          if (el.scrollWidth > el.clientWidth + 1) out.push(`${el.textContent} runs out of its box`);
        for (const [i, el] of all.entries()) {
          const a = el.getBoundingClientRect();
          if (a.right > innerWidth - 7.5 || a.left < 7.5) out.push(`${el.textContent} off screen ${Math.round(a.left)}..${Math.round(a.right)}`);
          if (el.tagName === 'BUTTON' && el.scrollWidth > el.clientWidth + 1) out.push(`${el.textContent} cut`);
          for (const other of all.slice(i + 1)) {
            const b = other.getBoundingClientRect();
            if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) out.push(`${el.textContent} over ${other.textContent}`);
          }
        }
        if (document.scrollingElement.scrollWidth > innerWidth) out.push('scrolls sideways');
        return out;
      });
      check(L.wrap, bad.length === 0, `${name(v)}: ${bad.join('; ')}`);
      await shot(v, 'top-email');
      await p.evaluate(() => [...document.querySelectorAll('.top-actions button')].filter((b) => b.textContent === 'Gửi email').forEach((b) => b.remove()));
    }
  };

  const press = async (slot) => {
    await p.locator(`.marks [data-slot="${slot}"]`).click();
    await p.waitForTimeout(600);
  };
  const running = () => p.locator('.tab.running').waitFor({ timeout: 8000 });

  const PHONE = VIEWPORTS[5];
  const UPRIGHT = VIEWPORTS[1];
  const SIDE = VIEWPORTS[3];

  try {
    await p.goto(BASE);
    await p.evaluate(() => localStorage.clear());
    await p.reload();
    await p.locator('.marks').waitFor();
    await p.waitForTimeout(2500);

    // ---- IDLE ----
    await state('idle');
    for (const v of VIEWPORTS.filter((x) => x.kind === 'phone')) {
      await size(v);
      await p.locator('.menu-btn').click();
      await overChart(v, 'menu', '.top-menu.open');
      await shot(v, 'menu');
      await p.keyboard.press('Escape');
      check(L.open, (await p.locator('.top-menu.open').count()) === 0, `${name(v)}: Esc did not close the menu`);
    }
    await bannerTest('idle');
    await sideways('idle');
    await shortTest('idle');
    await severalBanners('idle');

    // The menu: an outside tap, a turn of the screen.
    await size(PHONE);
    const openMenu = async () => {
      await size(PHONE);
      await p.locator('.menu-btn').click();
      await p.locator('.top-menu.open').waitFor({ timeout: 2000 });
    };
    const menuShut = () => p.evaluate(() => !document.querySelector('.top-menu.open') && !document.querySelector('.top-menu[data-owns-escape]'));
    await openMenu();
    await underToast('menu', '.top-menu.open');
    await p.mouse.click(20, 300);
    await p.waitForTimeout(100);
    check(L.menu, await menuShut(), 'an outside tap left the menu open');
    await openMenu();
    await size({ w: 700, h: 900 });
    check(L.menu, await menuShut(), 'turned past 600 px, the menu is still open');
    await size(PHONE);
    check(L.menu, await menuShut(), 'turned back, the menu opened again');

    // ---- ROASTING, before TP ----
    // Charged by key with the menu open: the new state's buttons are never shown in it.
    await openMenu();
    await p.keyboard.press('1');
    await p.waitForTimeout(600);
    await running();
    check(L.menu, await menuShut(), 'the state changed and the menu is still open');
    await size(UPRIGHT);
    await state('roasting');
    for (const v of VIEWPORTS) {
      await size(v);
      const abort = p.locator('.top-abort');
      const before = await abort.boundingBox();
      await abort.click();
      await p.waitForTimeout(150);
      const after = await abort.boundingBox();
      const armed = await abort.evaluate((el) => ({ pressed: el.getAttribute('aria-pressed'), text: el.textContent, fits: el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth + 1 }));
      check(L.abort, JSON.stringify(before) === JSON.stringify(after) && armed.pressed === 'true' && armed.text.includes('Chạm lần nữa') && armed.fits && (await marksNow()) === base[name(v)].marks, `${name(v)}: ${JSON.stringify({ before, after, armed })}`);
      await shot(v, 'abort-armed');
      await p.keyboard.press('Escape');
      await p.waitForTimeout(500);
    }

    // ---- a question ----
    await size(PHONE);
    await p.waitForFunction(() => parseFloat(document.querySelector('.stat[data-tone="bt"] .num').textContent.replace(',', '.')) < 184, null, { timeout: 40000 });
    await press('tp');
    await toastTest(PHONE);
    await shot(PHONE, 'toast');
    // The mark just pressed holds the dock for 15 s, with its Undo; its correction opens over the dock.
    await p.waitForTimeout(1100); // a tap within a second of the press is the end of a double tap
    await p.locator('.marks [data-slot="tp"]').click();
    await p.locator('.mark-panel').waitFor({ timeout: 2000 });
    for (const v of VIEWPORTS) {
      await size(v);
      await overChart(v, 'mark editor', '.mark-panel');
      await shot(v, 'mark-editor');
    }
    await size(PHONE);
    await p.keyboard.press('Escape');
    await p.locator('.chip').waitFor({ timeout: 20000 });
    await state('question');
    for (const v of VIEWPORTS) {
      await size(v);
      await p.locator('.chip-btns .btn', { hasText: 'Đổi' }).click();
      await overChart(v, 'material editor', '.chip-pop');
      await underToast(`${name(v)} editor`, '.chip-pop');
      await shot(v, 'editor');
      await p.locator('.chip-pop button', { hasText: 'Hủy' }).click();
      await p.waitForTimeout(100);
    }
    await p.locator('.chip-btns .btn', { hasText: 'Đúng' }).click();
    await p.locator('.chip[data-chip="kg"]').waitFor({ timeout: 4000 });
    for (const v of VIEWPORTS) {
      await size(v);
      await p.locator('.chip-btns .btn', { hasText: 'Đổi' }).click();
      await overChart(v, 'weight editor', '.chip-pop');
      await p.locator('.chip-pop button', { hasText: 'Hủy' }).click();
      await p.waitForTimeout(100);
    }

    // ---- the note: typed, not sent ----
    await size(UPRIGHT);
    await p.locator('.note-open').click();
    check(L.open, await p.evaluate(() => document.activeElement?.closest('.notebox') !== null), 'the note field did not take focus when asked for');
    await p.keyboard.type('fs1q xanh deu');
    await p.evaluate(() => (document.querySelector('.notebox input').walkMark = 1));
    for (const v of VIEWPORTS) {
      await size(v);
      await overChart(v, 'note', '.notebox');
      await shot(v, 'note');
      check(L.remount, await p.evaluate(() => document.querySelector('.notebox input').walkMark === 1 && document.querySelector('.notebox input').value === 'fs1q xanh deu' && !document.querySelector('.notebox').hidden), `${name(v)}: the note box was remounted or closed`);
    }
    for (const v of VIEWPORTS) {
      await size(v);
      await underToast(`${name(v)} note`, '.notebox');
    }
    await size(UPRIGHT);
    await p.locator('.chartbox').click({ position: { x: 100, y: 60 }, force: true });
    await p.waitForTimeout(100);
    check(L.remount, (await p.locator('.notebox[hidden]').count()) === 1 && (await p.locator('.note-dot').count()) === 1, 'a press elsewhere did not close the note box with its dot');
    await bannerTest('question');
    await sideways('question');
    await shortTest('question');
    await severalBanners('question');
    await shortPops('.chip-btns .btn:has-text("Đổi")', '.chip-pop', () => p.locator('.chip-pop button', { hasText: 'Hủy' }).click(), 'editor');
    await shortPops('.note-open', '.notebox', () => p.locator('.note-open').click(), 'note');

    // ---- DEVELOPMENT ----
    await size(SIDE);
    await press('fc');
    await toastTest(SIDE);
    await state('development');

    // ---- SUMMARY ----
    await size(UPRIGHT);
    await press('drop');
    await press('drop');
    await p.locator('.laststrip').waitFor({ timeout: 8000 });
    await toastOverDialog(UPRIGHT);
    await state('summary');
    await sideways('summary');
    await shortTest('summary');
    await wrapTest();

    const weights = () => sent.filter((f) => f.includes('set_roasted_weight')).length;
    await size(UPRIGHT);
    const save = p.locator('.laststrip .inrow button');
    await save.click();
    await p.waitForTimeout(600);
    check(L.weight, weights() === 0, `empty field: ${weights()} sent`);
    const asked = await p.locator('.laststrip .ferr').textContent({ timeout: 1000 }).catch(() => '');
    check(L.empty, asked.includes('Nhập một số') && weights() === 0, `empty field: "${asked}", ${weights()} sent`);
    await shot(UPRIGHT, 'weight-empty');
    await p.locator('#weight-kg').fill('12,5');
    await save.click();
    await p.waitForTimeout(1200);
    check(L.weight, weights() === 1, `after typing: ${weights()} sent`);
    await save.click();
    await p.waitForTimeout(600);
    check(L.weight, weights() === 1, `saving again unchanged: ${weights()} sent`);
    for (const v of VIEWPORTS) {
      await size(v);
      const m = await measure();
      check(L.clip, m.clipped.length === 0, `${name(v)} summary weighed (with the loss figure): ${m.clipped.slice(0, 4).join('; ')}`);
      check(L.slot, m.slotChild[3] === 52, `${name(v)} summary weighed: ${m.slotChild}`);
      await shot(v, 'summary-weighed');
      await p.locator('.laststrip-editbtn').click();
      await overChart(v, 'strip edit', '.laststrip-edit');
      await shot(v, 'strip-edit');
      await p.keyboard.press('Escape');
      await p.waitForTimeout(100);
    }

    await editTest();

    // The strip at every width it can be given: no clipped figure at any step of its container queries.
    await size(VIEWPORTS.at(-1));
    const sweep = await p.evaluate(async () => {
      const strip = document.querySelector('.laststrip');
      const bad = [];
      for (let w = 302; w <= 1300; w += 3) {
        strip.style.width = `${w}px`;
        await new Promise(requestAnimationFrame);
        const figs = strip.querySelector('.laststrip-figs');
        const end = [...strip.children].filter((c) => !c.classList.contains('laststrip-edit')).map((c) => c.getBoundingClientRect().right);
        if (figs.scrollWidth > figs.clientWidth + 1 || Math.max(...end) > strip.getBoundingClientRect().right + 0.5) bad.push(`${w}:${figs.scrollWidth}/${figs.clientWidth}`);
      }
      strip.style.width = '';
      return bad;
    });
    check(L.clip, sweep.length === 0, `strip width sweep 302-1300: ${sweep.length} widths clip: ${sweep.slice(0, 20).join(' ')}`);

    // ---- Esc with a dialog open dismisses nothing, so it mutes nothing ----
    await size(UPRIGHT);
    await p.locator('#weight-kg').fill('11');
    await p.locator('.next-operator').click();
    await p.locator('.dialog.operator').waitFor();
    await p.locator('.overlay').click({ position: { x: 5, y: 5 } });
    await p.keyboard.press('Escape');
    await p.locator('.dialog.operator button', { hasText: 'Hủy' }).click();
    await press('start');
    await running();
    const warned = await p.locator('.toast').textContent().catch(() => '');
    check(L.esc, warned.includes('Chưa lưu thay đổi'), `toast: ${warned}`);

    // ---- the note waited for this batch ----
    const kept = await p.evaluate(() => document.querySelector('.notebox input').value);
    check(L.note, kept === 'fs1q xanh deu', `after Xả and Nạp the field holds "${kept}"`);
    await p.locator('.note-open').click();
    await p.locator('.notebox .log').click();
    await p.waitForTimeout(1200);
    check(L.note, sent.some((f) => f.includes('"note"') && f.includes('fs1q xanh deu')), 'the note was not sent');
    check(L.note, (await p.evaluate(() => document.querySelector('.notebox input').value)) === '' && (await p.locator('.notebox[hidden]').count()) === 1, 'sent, the field is not empty and closed');

    // Leave the simulator idle for a re-run.
    await p.locator('.top-abort').click();
    await p.waitForTimeout(700);
    await p.locator('.top-abort').click();
    await p.waitForTimeout(1200);
    check(L.abort, (await p.locator('.tab.running').count()) === 0, 'two presses did not abort');
  } catch (e) {
    check('walk completed', false, String(e).slice(0, 900));
    await picture('failed').catch(() => {});
  }
  check(L.errors, errors.length === 0, errors.slice(0, 5).join(' | '));
  await browser.close();

  const report = [...lines.keys()].sort().map((line) => {
    const f = lines.get(line);
    return `${f.length === 0 ? 'PASS' : 'FAIL'}  ${line}  (${counts.get(line) - f.length}/${counts.get(line)})${f.slice(0, 6).map((d) => `\n        ${d}`).join('')}`;
  });
  const rows = table.map((r) => `| ${r.v} | ${r.id} | ${r.marks} | ${r.markH} | ${r.slot} | ${r.dock} | ${r.chart} | ${r.top} | ${r.scroll} |${r.chartSeen === undefined ? '' : ` shows ${r.chartSeen} |`}`);
  return `${report.join('\n')}\nTABLE\n${rows.join('\n')}`;
}
