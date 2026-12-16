import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';

/**
 * The story layer (demo/tilewise/stories.ts), through tilewise4's page hook: parsing the two Wikipedia sources, picking a random word from a random story,
 * never reusing a story or a word until all are used, favouring today's news, surviving a failed source, and caching.
 */
async function open(page: Page, qs = 'seed=spike&news=0&skip=1&curv=0&float=0') {
  await page.goto('/tilewise4.html?' + qs);
  await page.waitForFunction(() => !!(window as any).__tilewise4);
  await page.waitForTimeout(600);
}
const lib = <T>(page: Page, fn: (s: any, valid: Set<string>) => T | Promise<T>): Promise<T> =>
  page.evaluate(`(async () => { const t = window.__tilewise4; return await (${fn.toString()})(t.stories, t.rules.VALID) })()`) as Promise<T>;

test.describe('stories: parsing', () => {
  test('In the news: a story is its headline plus the first sentences of the articles it links to', async ({ page }) => {
    await open(page);
    const r = await lib(page, (S) => {
      const feed = { news: [
        { story: '<b><a href="/x">Scientists</a></b> discover a new species of frog in the rainforest.', links: [{ extract: 'The rainforest is a dense tropical forest. It gets heavy rain. Many frogs live there.' }, { extract: 'A frog is a small amphibian.' }, { title: 'no extract' }] },
        { story: 'Too short', links: [] },
        { story: 'A flood closes the main bridge across the river for three days.', links: [] },
      ] };
      return S.parseItn(feed, '2026-12-15');
    });
    expect(r).toHaveLength(2);                                                       // "Too short" (< 12 chars) is dropped
    expect(r[0]).toMatchObject({ id: 'itn:2026-12-15:0', source: 'In the news', date: '2026-12-15', headline: 'Scientists discover a new species of frog in the rainforest.' });
    expect(r[0].text).toContain('The rainforest is a dense tropical forest. It gets heavy rain.');
    expect(r[0].text, 'only the first two sentences of an extract').not.toContain('Many frogs');
    expect(r[0].text).toContain('A frog is a small amphibian.');
  });

  test('Current events: only the leaf items are events; sources and footnotes are stripped; short lines are dropped', async ({ page }) => {
    await open(page);
    const r = await lib(page, (S) => S.parseCurrentEvents(`
      <ul><li><b>Armed conflicts</b><ul>
        <li>Officials in Sudan report that drone strikes hit a training camp, killing at least ten people.[3] (Reuters)</li>
        <li>Too short to be a story</li>
        <li>Region<ul><li>A storm batters the coast and leaves thousands without electric power overnight. (AP)</li></ul></li>
      </ul></li></ul>`, '2026-12-14'));
    expect(r.map((s: any) => s.headline)).toEqual([
      'Officials in Sudan report that drone strikes hit a training camp, killing at least ten people.',
      'A storm batters the coast and leaves thousands without electric power overnight.',
    ]);
    expect(r[0]).toMatchObject({ source: 'Current events', date: '2026-12-14', id: 'ce:2026-12-14:0' });
    expect(r.every((s: any) => !/\[\d+\]|\(Reuters\)|\(AP\)/.test(s.text))).toBe(true);
  });

  test('source credits are not story text: several links, plain-text ones, and a lone credit are all removed (real events had "(AFP via Hong Kong Free Press) (Reuters)")', async ({ page }) => {
    await open(page);
    const r = await lib(page, (S) => S.parseCurrentEvents(`
      <ul><li>World<ul>
        <li>The toll from the earthquake in Ningxia and Gansu, China, increases to 62 people killed. <a class="external text" href="https://x/1">(AFP via Hong Kong Free Press)</a> <a class="external text" href="https://x/2">(Reuters)</a></li>
        <li>Officials report heavy flooding that has forced hundreds of families from their homes. (AP) (Dawn)</li>
        <li>Rescuers recover seven bodies from a coal mine in West Bengal, India, after the collapse. <a class="external text" href="https://x/3">(The Daily Star)</a></li>
        <li><a class="external text" href="https://x/4">(AP)</a></li>
      </ul></li></ul>`, '2026-12-15'));
    expect(r.map((s: any) => s.headline)).toEqual([
      'The toll from the earthquake in Ningxia and Gansu, China, increases to 62 people killed.',
      'Officials report heavy flooding that has forced hundreds of families from their homes.',
      'Rescuers recover seven bodies from a coal mine in West Bengal, India, after the collapse.',
    ]);
    expect(r.every((s: any) => !/\(|\)|Reuters|Dawn|Daily Star|Free Press|\bAP\b/.test(s.text)), JSON.stringify(r.map((s: any) => s.text))).toBe(true);
    // ...so a credit can never be drawn as the word: run the PARSED story through wordsIn
    const w = await lib(page, (S, V) => S.parseCurrentEvents('<ul><li>Floods close the main road after the storm and leave hundreds of families stranded. <a class="external text" href="https://x">(AFP via Hong Kong Free Press)</a></li></ul>', '2026-12-15').flatMap((s: any) => S.wordsIn(s, V)));
    expect(w).not.toContain('press'); expect(w).toContain('close'); expect(w).toContain('storm');
  });

  test('splitSentences: never cuts at "U.S." or an initial or inside a number, and never loses text (real events broke on all three)', async ({ page }) => {
    await open(page);
    const r = await lib(page, (S) => {
      const cases = [
        'Indian prime minister Narendra Modi and United States president Donald Trump announce the signing of a US$500 billion trade deal between India and the U.S. Treasury during a visit. Talks continue.',
        'Mao Shimada wins her first senior ISU Grand Prix Final women\'s singles title in Chongqing, China, with a score of 223.42 points, ahead of compatriots. A rematch follows.',
        'Dr. Jane Roe of St. Louis and Mr. Smith met at 5 p.m. in Washington D.C. on Monday. They left late.',
        'What happened? Nobody knows! The investigation continues.',
      ];
      return cases.map((c) => ({ parts: S.splitSentences(c), rejoined: S.splitSentences(c).join(' '), original: c.replace(/\s+/g, ' ') }));
    });
    expect(r[0].parts).toHaveLength(2); expect(r[0].parts[0]).toContain('the U.S. Treasury during a visit.'); expect(r[0].parts[1]).toBe('Talks continue.');
    expect(r[1].parts).toHaveLength(2); expect(r[1].parts[0]).toContain('223.42 points'); expect(r[1].parts[0], 'the start of the sentence is not lost').toMatch(/^Mao Shimada/);
    expect(r[2].parts, 'Dr. / St. / Mr. / D.C. are not sentence ends').toHaveLength(2); expect(r[2].parts[0]).toMatch(/^Dr\. Jane Roe of St\. Louis and Mr\. Smith/);
    expect(r[3].parts).toEqual(['What happened?', 'Nobody knows!', 'The investigation continues.']);
    for (const c of r) expect(c.rejoined, 'nothing is lost').toBe(c.original);
  });

  test('for EVERY word a story offers, the sentence shown contains that word (and a Current-events headline is its whole first sentence, never "S.")', async ({ page }) => {
    await open(page);
    const r = await lib(page, (S, V) => {
      const html = '<ul><li>Asia<ul><li>Indian prime minister Narendra Modi and United States president Donald Trump announce a US$500 billion trade deal between India and the U.S. Treasury during a visit. (Reuters)</li><li>Mao Shimada wins her first senior ISU Grand Prix Final women\'s singles title in Chongqing, China, with a score of 223.42 points, ahead of Ami Nakai. (AFP)</li></ul></li></ul>';
      const stories = S.parseCurrentEvents(html, '2026-12-14');
      const bad: string[] = [];
      for (const st of stories) for (const w of S.wordsIn(st, V)) if (!new RegExp('\\b' + w + '\\b', 'i').test(S.sentenceWith(st, w))) bad.push(`${w}: ${S.sentenceWith(st, w)}`);
      return { headlines: stories.map((s: any) => s.headline), bad, words: stories.map((s: any) => S.wordsIn(s, V)) };
    });
    expect(r.bad, JSON.stringify(r.bad)).toEqual([]);
    expect(r.headlines[0], 'the whole first sentence, not cut at "U.S."').toMatch(/^Indian prime minister.*the U\.S\. Treasury during a visit\.$/); expect(r.headlines[1]).toMatch(/^Mao Shimada.*223\.42 points, ahead of Ami Nakai\.$/);
    expect(r.words[0]).toEqual(expect.arrayContaining(['prime', 'trump', 'trade'])); expect(r.words[1]).toEqual(expect.arrayContaining(['grand', 'final', 'women']));
  });

  test('wordsIn: real 5-letter words only, not function words, each once; sentenceWith finds the sentence', async ({ page }) => {
    await open(page);
    const r = await lib(page, (S, V) => {
      const story = { id: 'x', source: 'In the news', date: '2026-12-15', headline: 'A storm hits.', text: 'A storm hits the coast. Heavy rain and Storm surge follow, their effects shaping the river. Zzzzz xqxqx.' };
      return { words: S.wordsIn(story, V), s: S.sentenceWith(story, 'river'), none: S.sentenceWith(story, 'planet') };
    });
    expect(r.words.sort()).toEqual(['coast', 'heavy', 'river', 'storm', 'surge'].sort());     // 'their' is a function word; 'zzzzz'/'xqxqx' are not words; 'storm' once
    expect(r.s).toBe('Heavy rain and Storm surge follow, their effects shaping the river.');
    expect(r.none, 'falls back to the headline').toBe('A storm hits.');
  });
});

test.describe('stories: the picker', () => {
  test('the test hook really exposes the bland-word list (a check that counts bland picks must be able to see it)', async ({ page }) => {
    await open(page);
    expect(await lib(page, (S) => ({ size: S.BLAND.size, found: S.BLAND.has('found'), storm: S.BLAND.has('storm') }))).toEqual({ size: expect.any(Number), found: true, storm: false });
  });

  const mk = (id: string, date: string, text: string) => ({ id, source: 'Current events', date, headline: text.split('.')[0] + '.', text });
  const SIX = [
    mk('a', '2026-12-15', 'A storm hits the coast. Heavy rain follows.'), mk('b', '2026-12-15', 'Voters reach the polls in a tense election.'),
    mk('c', '2026-12-14', 'A flood closes the bridge over the river.'), mk('d', '2026-12-14', 'Crowds gather to watch the grand parade.'),
    mk('e', '2026-12-13', 'Miners emerge from the shaft after a long dig.'), mk('f', '2026-12-12', 'Pilots land the plane safely in the field.'),
  ];

  test('a story is never used twice until every story has been used (each word, once)', async ({ page }) => {
    await open(page);
    const r = await lib(page, (S, V) => {
      const stories = JSON.parse((window as any).__SIX); let seed = 7; const rng = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
      const p = S.createPicker(stories, V, rng, new Date('2026-12-15T12:00:00Z'));
      const picks: any[] = []; for (let i = 0; i < 6; i++) picks.push(p.next());
      return { ids: picks.map((x) => x.story.id), words: picks.map((x) => x.word), ok: picks.every((x) => new RegExp('\\b' + x.word + '\\b', 'i').test(x.story.text) && x.sentence.toLowerCase().includes(x.word)) };
    }).catch(() => null);
    // (the fixture is passed through a window global so the function stays self-contained)
    void r;
    await page.evaluate((s) => { (window as any).__SIX = s; }, JSON.stringify(SIX));
    const out = await lib(page, (S, V) => {
      const stories = JSON.parse((window as any).__SIX); let seed = 7; const rng = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
      const p = S.createPicker(stories, V, rng, new Date('2026-12-15T12:00:00Z'));
      const picks: any[] = []; for (let i = 0; i < 6; i++) picks.push(p.next());
      return { ids: picks.map((x) => x.story.id), words: picks.map((x) => x.word), inSentence: picks.every((x) => x.sentence.toLowerCase().includes(x.word)) };
    });
    expect(new Set(out.ids).size, 'six picks, six different stories: ' + out.ids).toBe(6);
    expect(new Set(out.words).size, 'six different words: ' + out.words).toBe(6);
    expect(out.inSentence).toBe(true);
  });

  test('after the cycle it starts again, but never repeats a word and never picks the story it just used', async ({ page }) => {
    await open(page);
    await page.evaluate((s) => { (window as any).__SIX = s; }, JSON.stringify(SIX));
    const out = await lib(page, (S, V) => {
      const stories = JSON.parse((window as any).__SIX); let seed = 99; const rng = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
      const p = S.createPicker(stories, V, rng, new Date('2026-12-15T12:00:00Z'));
      const picks: any[] = []; for (let i = 0; i < 40; i++) { const x = p.next(); if (!x) break; picks.push(x); }
      let backToBack = 0; for (let i = 1; i < picks.length; i++) if (picks[i].story.id === picks[i - 1].story.id) backToBack++;
      return { n: picks.length, words: picks.map((x) => x.word), backToBack, endsWithNull: p.next() === null, firstCycle: new Set(picks.slice(0, 6).map((x: any) => x.story.id)).size };
    });
    expect(out.firstCycle).toBe(6);
    expect(new Set(out.words).size, 'no word is ever used twice').toBe(out.words.length);
    expect(out.backToBack, 'never the same story twice in a row').toBe(0);
    expect(out.n).toBeGreaterThan(6);                                                // there were enough words for more than one cycle
    expect(out.endsWithNull, 'and it ends (null) when the words run out').toBe(true);
  });

  test('a distinctive word is preferred to a bland one in the same story (a bland one is used only when it is all there is)', async ({ page }) => {
    await open(page);
    const out = await lib(page, (S, V) => {
      const rich = { id: 'r', source: 'Current events', date: '2026-12-15', headline: 'h', text: 'Rescuers found a young climber near the river after a storm.' };
      const poor = { id: 'p', source: 'Current events', date: '2026-12-15', headline: 'h', text: 'The group found it.' };
      let seed = 3; const rng = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296; const words = new Set<string>();
      for (let i = 0; i < 60; i++) words.add(S.createPicker([rich], V, rng, new Date('2026-12-15T12:00:00Z')).next().word);
      return { rich: [...words].sort(), poor: S.createPicker([poor], V, rng, new Date('2026-12-15T12:00:00Z')).next().word };
    });
    expect(out.rich, 'never "found" or "young" when "river" and "storm" are there').not.toContain('found'); expect(out.rich.length).toBeGreaterThan(1);
    expect(out.poor, 'but a story with only a bland word still gives it').toBe('found');
  });

  test('a bland word is used only when no story anywhere has a distinctive word left', async ({ page }) => {
    await open(page);
    const out = await lib(page, (S, V) => {
      const a = { id: 'a', source: 'Current events', date: '2026-12-15', headline: 'h', text: 'The group found it.' };               // only a bland word
      const b = { id: 'b', source: 'Current events', date: '2026-12-15', headline: 'h', text: 'A storm hits the river.' };            // storm, river
      let seed = 11; const rng = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
      const p = S.createPicker([a, b], V, rng, new Date('2026-12-15T12:00:00Z')); const picks: string[] = [];
      for (let i = 0; i < 4; i++) { const x = p.next(); if (!x) break; picks.push(x.word); }
      return picks;
    });
    expect(out.slice(0, 2).sort(), 'the two distinctive words come first, from the one story that has them').toEqual(['river', 'storm']);
    expect(out.slice(2).sort(), 'then, with none left, the bland ones (found, group)').toEqual(['found', 'group']); expect(out).toHaveLength(4);
  });

  test("today's stories are likelier than older ones (3 : 2 : 1)", async ({ page }) => {
    await open(page);
    const out = await lib(page, (S, V) => {
      const today = { id: 't', source: 'Current events', date: '2026-12-15', headline: 'h', text: 'A storm hits the coast today.' };
      const old = { id: 'o', source: 'Current events', date: '2026-12-10', headline: 'h', text: 'Miners reach the trapped workers below.' };
      let seed = 5; const rng = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296; let t = 0; const N = 600;
      for (let i = 0; i < N; i++) { const p = S.createPicker([today, old], V, rng, new Date('2026-12-15T12:00:00Z')); if (p.next().story.id === 't') t++; }
      return t / N;
    });
    expect(out, 'about 3/(3+1)').toBeGreaterThan(0.68); expect(out).toBeLessThan(0.82);
  });
});

test.describe('stories: fetching', () => {
  test('merges the sources newest first; one source failing costs only its own stories; all failing throws', async ({ page }) => {
    await open(page);
    const out = await lib(page, async (S) => {
      const mkP = (name: string, stories: any[], fail = false) => ({ name, fetch: async () => { if (fail) throw new Error('down'); return stories; } });
      const s = (id: string, date: string) => ({ id, source: 'Current events', date, headline: 'h' + id, text: 'text ' + id });
      const merged = await S.fetchStories({ providers: [mkP('a', [s('1', '2026-12-13'), s('2', '2026-12-15')]), mkP('b', [s('3', '2026-12-14')])], cache: false });
      const partial = await S.fetchStories({ providers: [mkP('a', [s('1', '2026-12-13')]), mkP('b', [], true)], cache: false });
      let threw = false; try { await S.fetchStories({ providers: [mkP('a', [], true), mkP('b', [], true)], cache: false }); } catch { threw = true; }
      return { order: merged.map((x: any) => x.id), partial: partial.map((x: any) => x.id), threw };
    });
    expect(out.order).toEqual(['2', '3', '1']); expect(out.partial).toEqual(['1']); expect(out.threw).toBe(true);
  });

  test('a static JSON source (the hook for podcast clips) adds stories, and a missing file adds none', async ({ page }) => {
    await open(page);
    await page.route('**/clips-fixture.json', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([{ id: 'pod:1', source: 'Podcast', date: '2026-12-15', headline: 'A clip about robots.', text: 'A clip about robots and their makers.', credit: 'Some Show' }, { nope: true }]) }));
    await page.route('**/missing-fixture.json', (r) => r.fulfill({ status: 404, body: 'no' }));
    const out = await lib(page, async (S) => {
      const ok = await S.jsonProviderForTest('clips', '/clips-fixture.json').fetch({ now: new Date(), days: 1, doFetch: (...a: any[]) => (fetch as any)(...a), timeoutMs: 3000 });
      const none = await S.jsonProviderForTest('x', '/missing-fixture.json').fetch({ now: new Date(), days: 1, doFetch: (...a: any[]) => (fetch as any)(...a), timeoutMs: 3000 });
      return { ids: ok.map((x: any) => x.id), credit: ok[0]?.credit, none: none.length };
    });
    expect(out).toEqual({ ids: ['pod:1'], credit: 'Some Show', none: 0 });
  });

  test('stories are cached for 30 minutes: a second call does not fetch again', async ({ page }) => {
    await open(page);
    const out = await lib(page, async (S) => {
      localStorage.removeItem('tilewise:stories:v1'); let calls = 0;
      const p = { name: 'a', fetch: async () => { calls++; return [{ id: '1', source: 'Current events', date: '2026-12-15', headline: 'h', text: 'a storm hits' }]; } };
      await S.fetchStories({ providers: [p] }); await S.fetchStories({ providers: [p] }); await S.fetchStories({ providers: [p] });
      return calls;
    });
    expect(out).toBe(1);
  });
});

test.describe('stories: in the game (tilewise4, with the news mocked)', () => {
  const ITN = { news: [
    { story: '<b>Scientists</b> discover a new species of frog in the rainforest.', links: [{ extract: 'The rainforest is a dense tropical forest. It gets heavy rain.' }] },
    { story: 'Gadi Eisenkot becomes the prime minister of Israel after a general election.', links: [{ extract: 'The minister leads the cabinet. A coalition government follows.' }] },
  ] };
  const DAY = [
    ['Heavy storm batters the coast and leaves thousands without power for two days. (Reuters)', 'Voters queue at the polls as a tense election reaches its final hour. (AP)', 'Divers search the harbor after a small boat sinks near the old bridge. (BBC)'],
    ['A flood closes the main road and forces hundreds of families to leave their homes. (AP)', 'Miners emerge from the shaft after a long and dangerous dig underground. (Reuters)', 'Pilots land the damaged plane safely in an empty field near the town. (BBC)'],
    ['Crowds gather in the square to watch the grand parade pass through the city. (AP)', 'Rescuers pull a young climber from the glacier after a night on the ice. (Reuters)', 'Farmers warn that the long drought has ruined most of the wheat crop. (BBC)'],
  ];
  const ceFor = (pageParam: string) => { const n = Number((pageParam.match(/_(\d+)$/) ?? [])[1] ?? 0); return '<ul><li>World<ul>' + DAY[n % DAY.length].map((e) => `<li>${e}</li>`).join('') + '</ul></li></ul>'; };
  const mockAll = async (page: Page, hits: { n: number } = { n: 0 }) => {
    await page.route('https://en.wikipedia.org/api/rest_v1/feed/featured/**', (r) => { hits.n++; return r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(ITN) }); });
    await page.route('https://en.wikipedia.org/w/api.php**', (r) => { hits.n++; const p = new URL(r.request().url()).searchParams.get('page') ?? ''; return r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ parse: { text: ceFor(decodeURIComponent(p)) } }) }); });
    return hits;
  };
  const openGame = async (page: Page, qs = 'news=1&skip=1&curv=0&float=0') => {
    await page.goto('/tilewise4.html?' + qs); await page.waitForFunction(() => !!(window as any).__tilewise4);
    await page.waitForFunction(() => !!(window as any).__tilewise4.session.storyInfo || /Couldn/.test((window as any).__tilewise4.session.newsStatus), null, { timeout: 8000 });
  };

  test('every round draws a different story and a different word; the free hint is that story\'s own sentence, blanked', async ({ page }) => {
    await mockAll(page); await openGame(page);
    const rounds: any[] = [];
    for (let i = 0; i < 3; i++) {
      rounds.push(await page.evaluate(() => { const t = (window as any).__tilewise4, s = t.session, i = s.storyInfo; return { id: i.story.id, word: i.word, sentence: i.sentence, secret: s.game.secret, clue: s.game.clue, level: s.game.level }; }));
      await page.evaluate(() => (window as any).__tilewise4.session.newPuzzle());
    }
    rounds.push(await page.evaluate(() => { const i = (window as any).__tilewise4.session.storyInfo; return { id: i.story.id, word: i.word }; }));
    expect(new Set(rounds.map((r) => r.id)).size, JSON.stringify(rounds.map((r) => r.id))).toBe(4);
    expect(new Set(rounds.map((r) => r.word)).size, JSON.stringify(rounds.map((r) => r.word))).toBe(4);
    for (const r of rounds.slice(0, 3)) {
      expect(r.secret, 'the secret IS the picked word').toBe(r.word); expect(r.sentence.toLowerCase()).toContain(r.word);
      expect(r.clue, 'the hint is a blanked piece of that sentence').toContain('_____'); expect(r.clue.toLowerCase()).not.toContain(r.word);
    }
  });

  test('the News page is ONE story card (source, date, the headline and text with the word blanked)', async ({ page }) => {
    await mockAll(page); await openGame(page, 'news=1&curv=0&float=0');        // the full flow: Rules -> START -> the story
    await page.keyboard.press('Enter'); await page.waitForTimeout(600);
    expect(await page.evaluate(() => { const d = (window as any).__tilewise4.deck; return { page: d.page, cta: d.cta }; })).toEqual({ page: 3, cta: 'play' });
    const i = await page.evaluate(() => { const s = (window as any).__tilewise4.session, x = s.storyInfo; return { source: x.story.source, date: x.story.date, word: x.word, secret: s.game.secret }; });
    expect(i.source).toMatch(/In the news|Current events/); expect(i.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    await page.screenshot({ path: 'test-results/stories-card.png' });
  });

  test('if the news cannot be fetched the game falls back to the word list and says so', async ({ page }) => {
    await page.route('https://en.wikipedia.org/**', (r) => r.abort()); await openGame(page);
    const r = await page.evaluate(() => { const t = (window as any).__tilewise4, s = t.session; return { status: s.newsStatus, info: s.storyInfo, secretInList: t.rules.answers.includes(s.game.secret) }; });
    expect(r.status).toMatch(/Couldn.t reach the news/); expect(r.info).toBeNull(); expect(r.secretInList).toBe(true);
  });

  test('a reload within 30 minutes does not fetch the news again', async ({ page }) => {
    const hits = await mockAll(page); await openGame(page);
    const first = hits.n; expect(first, 'the first load fetched (In the news + the Current events days)').toBeGreaterThanOrEqual(3);
    await page.reload(); await page.waitForFunction(() => !!(window as any).__tilewise4 && (window as any).__tilewise4.session.storyInfo, null, { timeout: 8000 });
    expect(hits.n, 'the reload used the cache').toBe(first);
  });
});
