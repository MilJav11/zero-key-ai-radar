// Unit tests for the pure ranking rules. No browser and no network.
// Every repository and story here is invented.
import { test, expect } from '@playwright/test';

const R = require('../ranking.js');

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse('2026-06-15T08:00:00Z');
const daysAgo = (n: number) => NOW - n * DAY;

const repo = (over: Record<string, unknown> = {}) => ({
  name: 'octo/tool', url: 'https://github.com/octo/tool', description: 'A small tool',
  language: 'Rust', license: 'MIT', createdAt: daysAgo(10), pushedAt: daysAgo(1),
  stars: 1000, forks: 80, topics: [] as string[], fork: false, archived: false, ...over,
});

const names = (repos: { name: string }[]) => repos.map(r => r.name);

test('toRepo keeps the fields the rules need from a GitHub search item', () => {
  const item = {
    full_name: 'octo/tool', html_url: 'https://github.com/octo/tool', description: null,
    language: null, license: { spdx_id: 'NOASSERTION' }, created_at: '2026-06-05T08:00:00Z',
    pushed_at: '2026-06-14T08:00:00Z', stargazers_count: 500, forks_count: 25,
    topics: ['cli'], fork: false, archived: false,
  };
  expect(R.toRepo(item)).toEqual(repo({
    description: '', language: null, license: 'NOASSERTION', stars: 500, forks: 25, topics: ['cli'],
  }));
  expect(R.toRepo({ ...item, license: null }).license).toBeNull();
});

for (const [kind, over, reason] of [
  ['a fork', { fork: true }, 'fork'],
  ['archived', { archived: true }, 'archived'],
  ['only a license text, no code', { language: null, license: 'NOASSERTION' }, 'no detected language'],
  ['without a license', { license: null }, 'no license'],
  ['older than 90 days', { createdAt: daysAgo(91) }, 'older than 90 days'],
  ['not pushed for a week', { pushedAt: daysAgo(8) }, 'no push in 7 days'],
  ['below the star minimum', { stars: 99 }, 'under 100 stars'],
  ['an app signing bypass', { description: 'Permasign delisted apps with borrowed FairPlay keys' }, 'piracy or DRM bypass'],
  ['a DRM remover', { description: 'DRM removal for your e-books' }, 'piracy or DRM bypass'],
  ['a paid-software crack', { description: 'Keygen and activator for popular editors' }, 'piracy or DRM bypass'],
  ['a shadow library client', { description: "Download books from Anna's Archive" }, 'piracy or DRM bypass'],
  ['an airdrop farmer', { description: 'Automatic airdrop claimer' }, 'spam'],
  ['a game cheat', { description: 'Undetected aimbot' }, 'spam'],
  ['an adult generator', { name: 'octo/AI-Waifu-Generator' }, 'spam'],
  // In a small topic even a low-ranked repo is visible, so two signs are enough to drop it.
  ['a prompt list with farmed stars', { description: 'Jailbreak prompts', stars: 2000, forks: 10 }, 'two warning signs'],
] as const) {
  test(`dropped: ${kind}`, () => {
    expect(R.dropReason(repo(over), NOW)).toBe(reason);
  });
}

for (const [kind, over] of [
  ['an ordinary project', {}],
  ['a project without a description', { description: '' }],
  ['a custom license', { license: 'NOASSERTION' }],
  ['a Linux DRM (graphics) driver', { description: 'Kernel driver with DRM/KMS support', topics: ['drm', 'gpu-driver'] }],
  ['an activation function library', { description: 'Fast neural network activation functions' }],
  ['a DRM-free book organiser', { description: 'Organise your DRM-free e-books' }],
  ['a file sharing app like AirDrop', { description: 'An open-source AirDrop alternative' }],
  ['a tool that needs Node 18+', { description: 'Requires Node 18+' }],
  ['a content safety classifier', { description: 'NSFW image classifier for moderation' }],
  ['a solved research problem', { description: 'We cracked fast matrix multiplication' }],
  ['a key generator for SSH', { description: 'A friendlier ssh-keygen' }],
  ['a shell environment activator', { description: 'A virtualenv activator for fish' }],
] as const) {
  test(`stays: ${kind}`, () => {
    expect(R.dropReason(repo(over), NOW)).toBeNull();
  });
}

for (const [kind, over, penalty] of [
  ['stars without forks', { stars: 2000, forks: 10 }, 'very few forks for its stars'],
  ['an awesome list', { name: 'octo/awesome-things' }, 'list or prompt collection'],
  ['a prompt collection', { description: 'A curated collection of prompts' }, 'list or prompt collection'],
  ['a crypto trading project', { topics: ['cryptocurrency', 'defi'] }, 'crypto'],
] as const) {
  test(`ranked down: ${kind}`, () => {
    expect(R.penalties(repo(over))).toEqual([penalty]);
    expect(R.dropReason(repo(over), NOW)).toBeNull();
  });
}

for (const [kind, over] of [
  ['cryptography', { description: 'Post-quantum cryptography library', topics: ['crypto', 'cryptography'] }],
  ['a todo list app', { description: 'A todo list for your terminal' }],
  ['a prompt injection scanner', { description: 'Scanner for prompt injection and auth bypass bugs' }],
  ['an LLM token counter', { description: 'Count LLM tokens before you send them' }],
  ['a port monitor that keeps a list', { description: 'Keeps a list of your open ports' }],
  ['an app that calls itself awesome', { description: 'An awesome terminal' }],
] as const) {
  test(`no penalty: ${kind}`, () => {
    expect(R.penalties(repo(over))).toEqual([]);
    expect(R.dropReason(repo(over), NOW)).toBeNull();
  });
}

test('stars per day is the average since creation, over at least 3 days', () => {
  expect(R.starsPerDay(repo({ stars: 1000, createdAt: daysAgo(10) }), NOW)).toBeCloseTo(100);
  expect(R.starsPerDay(repo({ stars: 900, createdAt: daysAgo(0.5) }), NOW)).toBeCloseTo(300);
});

test('rankRepos drops junk, removes repeats and orders by stars per day', () => {
  const ranked = R.rankRepos([
    repo({ name: 'o/slow', stars: 2000, createdAt: daysAgo(80) }),
    repo({ name: 'o/fast', stars: 900, createdAt: daysAgo(3) }),
    repo({ name: 'o/fast', stars: 900, createdAt: daysAgo(3) }),
    repo({ name: 'o/license-only', stars: 90000, language: null }),
    // 400 a day, but a quarter of that after one penalty.
    repo({ name: 'o/awesome-list', stars: 4000, forks: 400 }),
    repo({ name: 'o/middle', stars: 1500 }),
  ], NOW);

  expect(names(ranked)).toEqual(['o/fast', 'o/middle', 'o/awesome-list', 'o/slow']);
  expect(ranked[0].perDay).toBeCloseTo(300);
});

test('categories come from whole words in name, description and topics', () => {
  expect(R.categories(repo({ description: 'An LLM agent' }))).toEqual(['ai']);
  expect(R.categories(repo({ description: 'A compiler and CLI' }))).toEqual(['dev']);
  expect(R.categories(repo({ topics: ['pentest'] }))).toEqual(['security']);
  expect(R.categories(repo({ description: 'End-to-end testing for your terminal' }))).toEqual(['dev', 'security']);
  expect(R.categories(repo({ description: 'Paint photos, tested on a phone' }))).toEqual([]);
});

test('selectRepos skips hidden ones and filters the whole pool before taking the top', () => {
  const pool = R.rankRepos([
    ...Array.from({ length: 12 }, (_, i) => repo({ name: `o/app${i}`, stars: 5000 - i })),
    repo({ name: 'o/scanner', description: 'Security scanner', stars: 200 }),
  ], NOW);

  expect(names(R.selectRepos(pool))).toEqual(Array.from({ length: 10 }, (_, i) => `o/app${i}`));
  expect(names(R.selectRepos(pool, { hidden: new Set(['repo:o/app0']) })))
    .toEqual(Array.from({ length: 10 }, (_, i) => `o/app${i + 1}`));
  expect(names(R.selectRepos(pool, { topic: 'security' }))).toEqual(['o/scanner']);
});

const story = (id: string, title: string, points = 100, url = `https://example.com/${id}`) =>
  ({ id, title, points, url });
const titles = (stories: { title: string }[]) => stories.map(s => s.title);

test('toStory falls back to the Hacker News page and rejects bad links', () => {
  expect(R.toStory({ objectID: '7', title: 'AI', points: 60, url: 'javascript:alert(1)' }))
    .toEqual(story('7', 'AI', 60, 'https://news.ycombinator.com/item?id=7'));
});

test('a company is recognised by its product names and its domain', () => {
  expect(R.companiesOf(story('1', 'Claude ships a thing'))).toEqual(['Anthropic']);
  expect(R.companiesOf(story('2', 'ChatGPT and Gemini compared'))).toEqual(['OpenAI', 'Google']);
  expect(R.companiesOf(story('3', 'New safety rules for AI', 100, 'https://www.anthropic.com/news/x'))).toEqual(['Anthropic']);
  expect(R.companiesOf(story('4', 'Running an LLM at home'))).toEqual([]);
});

for (const [kind, a, b] of [
  ['the same link', story('1', 'AI one', 9, 'https://www.example.com/post/'), story('2', 'AI two', 9, 'https://example.com/post')],
  ['the same title', story('1', 'Same AI news'), story('2', '  same ai   NEWS ')],
  ['two shared words', story('1', 'Agent benchmarks are broken'), story('2', 'Why broken benchmarks matter for AI')],
  ['one company and one shared word', story('1', "Anthropic's Rattle language"), story('2', 'Bugs in the Claude Rattle parser')],
  ['one company and one version', story('1', 'Mistral 5 Nano released'), story('2', 'Mistral 5 architecture notes')],
] as const) {
  test(`one topic: ${kind}`, () => {
    expect(R.sameTopic(a, b)).toBe(true);
  });
}

for (const [kind, a, b] of [
  ['one shared word, no company', story('1', 'AI page one'), story('2', 'AI page two')],
  ['one company, different subjects', story('1', 'Claude pricing changes'), story('2', 'Anthropic opens an office')],
  ['two companies, same version number', story('1', 'Mistral 5 released'), story('2', 'Claude 5 released today')],
  ['both only open source', story('1', 'An open-source AI database'), story('2', 'Open source fonts made with AI')],
  ['one product, only generic words', story('1', 'Claude Code pricing'), story('2', 'Claude Code outage')],
  ['only agents and language', story('1', 'AI agents learn a language'), story('2', 'A language for coding agents')],
  ['only a contraction', story('1', "Don't pay Claude rates"), story('2', "I hope Anthropic don't stop")],
  ['only filler words', story('1', 'Claude shows them the company view'), story('2', 'Anthropic gives them a company discount')],
] as const) {
  test(`separate topics: ${kind}`, () => {
    expect(R.sameTopic(a, b)).toBe(false);
  });
}

test('rankStories keeps AI news by score, without discussion threads or repeats', () => {
  const ranked = R.rankStories([
    story('1', 'Gardening in winter', 900),
    story('2', 'Ask HN: which LLM do you use?', 800),
    story('3', 'Tell HN: my AI broke', 700),
    story('4', 'Show HN: a local LLM runner', 100),
    story('5', 'Mistral 5 Nano released', 500),
    story('6', 'Mistral 5 architecture notes', 300),
  ]);
  expect(titles(ranked)).toEqual(['Mistral 5 Nano released', 'Show HN: a local LLM runner']);
});

test('selectStories allows 2 per company and 5 in total', () => {
  const pool = R.rankStories([
    story('1', 'Claude pricing changes', 900),
    story('2', 'Anthropic opens an office', 800),
    story('3', 'Anthropic sued over scraping', 700),
    story('4', 'Claude and ChatGPT outage', 600),
    story('5', 'OpenAI buys a browser', 500),
    story('6', 'Local LLM on a laptop', 400),
    story('7', 'AI beats a chess record', 300),
    story('8', 'Gemini gets memory', 200),
    story('9', 'DeepSeek lowers prices', 100),
  ]);
  expect(titles(R.selectStories(pool))).toEqual([
    'Claude pricing changes', 'Anthropic opens an office',
    // Both Anthropic places are taken, so the story naming two companies is skipped too.
    'OpenAI buys a browser', 'Local LLM on a laptop', 'AI beats a chess record',
  ]);
});

test('hiding a story lets the next one of that company in', () => {
  const pool = R.rankStories([
    story('1', 'Claude pricing changes', 900),
    story('2', 'Anthropic opens an office', 800),
    story('3', 'Anthropic sued over scraping', 700),
  ]);
  expect(titles(R.selectStories(pool, { hidden: new Set(['news:1']) })))
    .toEqual(['Anthropic opens an office', 'Anthropic sued over scraping']);
});
