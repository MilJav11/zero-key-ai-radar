// Pure ranking rules: no DOM, no network, no storage. index.html loads this
// file as a plain script, and tests/ranking.spec.ts loads it in Node.
const Ranking = (() => {
  const DAY = 24 * 60 * 60 * 1000;

  function safeUrl(value) {
    if (typeof value !== 'string') return null;
    try {
      const url = new URL(value);
      return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
    } catch {
      return null;
    }
  }

  // ==================== REPOSITORIES ====================
  const MIN_STARS = 100;
  const MAX_AGE_DAYS = 90;
  const ACTIVE_DAYS = 7;
  // Without a floor, a few hours of stars would count as a huge daily rate.
  const MIN_AGE_DAYS = 3;
  // Each penalty leaves a quarter of the score.
  const PENALTY = 0.25;
  const FEW_FORKS = 0.02;

  const PIRACY = /\b(?:permasign\w*|fairplay|delisted (?:ios )?apps?|drm (?:bypass\w*|remov\w*|crack\w*|strip\w*)|(?:bypass\w*|remov(?:e|es|er|ing)|crack\w*|strip\w*) drm|piracy|pirat(?:ed|ing)|warez|license bypass|keygen (?:and|&) (?:activator|crack|patch)|(?:activator|crack|patch) (?:and|&) keygen|(?:license|serial) keygen|(?:windows|office|adobe|photoshop|idm|kms) (?:activator|keygen)|cracked (?:apk|app|software|version)|anna['’]?s archive|sci hub|z library|libgen)\b|破解版/;
  const SPAM = /\b(?:airdrop (?:claimer|farmer|farming|bot|hunter)|aimbot|wallhack|free (?:nitro|robux|v bucks)|ai (?:girlfriend|boyfriend|waifu)|waifu generator|futa|nudify|nudifier|deepnude|undress ai)\b/;
  const LIST = /\b(?:curated (?:list|collection)|awesome list|(?:list|collection) of (?:\w+ )?(?:prompts|links|resources|skills|papers)|prompts? (?:collection|library|list)|jailbreak prompts?)\b|破甲/;
  // Checked on the name only: "an awesome terminal" in a description is not a list.
  const AWESOME_NAME = /(?:\/|[-_])awesome(?:[-_]|$)/i;
  const CRYPTO = /\b(?:cryptocurrency|crypto (?:trading|wallet|exchange|token|airdrop)|memecoins?|meme coin|pump ?fun|presale|token sale|trading bot|sniper bot|defi|web3|solana|nft)\b/;

  const TOPICS = {
    ai: /\b(?:ai|llms?|gpt|claude|gemini|deepseek|openai|mcp|agents?|agentic|language models?|foundation models?|diffusion|inference|machine learning|deep learning|neural)\b/,
    dev: /\b(?:cli|compiler|programming language|developers?|devtools|sdk|ide|terminal|framework|library|debugger|linter|git|docker|kubernetes|containers?|package manager|vscode|visual studio code|rest api|api (?:client|server|gateway))\b/,
    security: /\b(?:security|pentest\w*|penetration test\w*|vulnerabilit\w+|exploits?|fuzz\w*|owasp|malware|forensics?|bug bounty|testing|test (?:runner|framework|suite|coverage|automation)|unit tests?|e2e|qa)\b/,
  };

  const repoText = repo =>
    `${repo.name} ${repo.description} ${repo.topics.join(' ')}`.toLowerCase().replace(/[-_]/g, ' ');

  // Keeps only what the rules and the page need from a GitHub search result.
  function toRepo(item) {
    return {
      name: String(item.full_name),
      url: String(item.html_url),
      description: String(item.description || '').slice(0, 200),
      language: item.language ? String(item.language) : null,
      // GitHub answers NOASSERTION for a license file it cannot name.
      license: item.license ? String(item.license.spdx_id || 'NOASSERTION') : null,
      createdAt: Date.parse(item.created_at),
      pushedAt: Date.parse(item.pushed_at),
      stars: Number(item.stargazers_count) || 0,
      forks: Number(item.forks_count) || 0,
      topics: Array.isArray(item.topics) ? item.topics.slice(0, 10).map(String) : [],
      fork: Boolean(item.fork),
      archived: Boolean(item.archived),
    };
  }

  function dropReason(repo, now) {
    if (repo.fork) return 'fork';
    if (repo.archived) return 'archived';
    if (!repo.language) return 'no detected language';
    if (!repo.license) return 'no license';
    // Written as "not within the limit", so an unreadable date is dropped too.
    if (!(now - repo.createdAt <= MAX_AGE_DAYS * DAY)) return `older than ${MAX_AGE_DAYS} days`;
    if (!(now - repo.pushedAt <= ACTIVE_DAYS * DAY)) return `no push in ${ACTIVE_DAYS} days`;
    if (repo.stars < MIN_STARS) return `under ${MIN_STARS} stars`;
    const text = repoText(repo);
    if (PIRACY.test(text)) return 'piracy or DRM bypass';
    if (SPAM.test(text)) return 'spam';
    if (penalties(repo).length > 1) return 'two warning signs';
    return null;
  }

  function penalties(repo) {
    const text = repoText(repo);
    const found = [];
    if (repo.forks < repo.stars * FEW_FORKS) found.push('very few forks for its stars');
    if (LIST.test(text) || AWESOME_NAME.test(repo.name)) found.push('list or prompt collection');
    if (CRYPTO.test(text)) found.push('crypto');
    return found;
  }

  const starsPerDay = (repo, now) => repo.stars / Math.max((now - repo.createdAt) / DAY, MIN_AGE_DAYS);

  const categories = repo => Object.keys(TOPICS).filter(topic => TOPICS[topic].test(repoText(repo)));

  // The whole ranked pool, so that hiding or filtering can still fill the list.
  function rankRepos(repos, now) {
    const unique = [...new Map(repos.map(repo => [repo.name, repo])).values()];
    return unique
      .filter(repo => !dropReason(repo, now))
      .map(repo => ({ ...repo, perDay: starsPerDay(repo, now), penalties: penalties(repo), categories: categories(repo) }))
      .map(repo => [repo.perDay * PENALTY ** repo.penalties.length, repo])
      .sort(([a], [b]) => b - a)
      .map(([, repo]) => repo);
  }

  function selectRepos(pool, { hidden = new Set(), topic = 'all', limit = 10 } = {}) {
    return pool
      .filter(repo => !hidden.has('repo:' + repo.name))
      .filter(repo => topic === 'all' || repo.categories.includes(topic))
      .slice(0, limit);
  }

  // ==================== NEWS ====================
  const AI_TERMS = ['AI', 'LLM', 'LLMs', 'GPT', 'ChatGPT', 'OpenAI', 'Anthropic', 'Claude', 'Gemini', 'DeepSeek', 'Mistral'];
  const AI_TITLE = new RegExp(`\\b(?:${AI_TERMS.join('|')}|GPT\\d+|A\\.I)\\b`, 'i');
  // Questions and complaints to the forum, not news.
  const THREAD = /^(?:ask|tell) hn\b/i;

  // Product names count for the company that makes them.
  const COMPANIES = {
    Anthropic: /\b(?:anthropics?|claude)\b/i,
    OpenAI: /\b(?:openai|chatgpt|gpt\d*|codex|sora)\b/i,
    Google: /\b(?:google|gemini|deepmind|gemma)\b/i,
    Mistral: /\bmistral\b/i,
    DeepSeek: /\bdeepseek\b/i,
    Meta: /\b(?:Meta|Llama|LLaMA)\b/,
    Microsoft: /\b(?:microsoft|copilot)\b/i,
    xAI: /\b(?:xai|grok)\b/i,
  };
  const COMPANY_HOSTS = {
    'anthropic.com': 'Anthropic', 'claude.com': 'Anthropic', 'openai.com': 'OpenAI', 'blog.google': 'Google',
    'deepmind.google': 'Google', 'mistral.ai': 'Mistral', 'deepseek.com': 'DeepSeek',
  };
  // Words that say nothing about the subject of a story.
  const COMMON = new Set(('a an and are as at be by for from has have how if in is it its my no not of on or our show ask tell hn ' +
    'so that the their they this to up we what when where why will with you your now new one can could did does do just ' +
    'more than about after all any into out over own was get got ai llm llms model models ' +
    'anthropic claude openai chatgpt gpt google gemini mistral deepseek meta microsoft ' +
    'open source code coding agent agents language them him her his he she company').split(' '));

  const hostOf = url => new URL(url).hostname.replace(/^www\./, '');

  function toStory(hit) {
    return {
      id: String(hit.objectID),
      title: String(hit.title || ''),
      url: safeUrl(hit.url) || `https://news.ycombinator.com/item?id=${encodeURIComponent(hit.objectID)}`,
      points: Number(hit.points) || 0,
    };
  }

  function companiesOf(story) {
    const found = Object.keys(COMPANIES).filter(name => COMPANIES[name].test(story.title));
    const host = COMPANY_HOSTS[hostOf(story.url)];
    return host && !found.includes(host) ? [...found, host] : found;
  }

  const linkKey = url => {
    const link = new URL(url);
    return hostOf(url) + link.pathname.replace(/\/+$/, '') + link.search;
  };
  const plainTitle = title => title.toLowerCase().replace(/\s+/g, ' ').trim();

  // Words and version numbers that hint at the subject.
  const subjectWords = title => new Set(
    (title.toLowerCase().replace(/[a-z]+n['’]t\b|['’]s\b/g, '').match(/[a-z]+|\d+(?:\.\d+)?/g) ?? [])
      .filter(word => (/\d/.test(word) || word.length > 1) && !COMMON.has(word)));

  // Same link or title, two shared words, or one company with a shared word or version.
  function sameTopic(a, b) {
    if (linkKey(a.url) === linkKey(b.url) || plainTitle(a.title) === plainTitle(b.title)) return true;
    const other = subjectWords(b.title);
    const shared = [...subjectWords(a.title)].filter(word => other.has(word));
    if (shared.filter(word => !/\d/.test(word)).length >= 2) return true;
    return shared.length > 0 && companiesOf(a).some(company => companiesOf(b).includes(company));
  }

  // AI news by score, one story per topic.
  function rankStories(stories) {
    const kept = [];
    const candidates = stories
      .filter(story => AI_TITLE.test(story.title) && !THREAD.test(story.title))
      .sort((a, b) => b.points - a.points);
    for (const story of candidates) {
      if (!kept.some(other => sameTopic(story, other))) kept.push(story);
    }
    return kept;
  }

  // Hidden stories go before the company cap, so the next one can take their place.
  function selectStories(pool, { hidden = new Set(), limit = 5, perCompany = 2 } = {}) {
    const counts = new Map();
    const picked = [];
    for (const story of pool) {
      if (picked.length === limit) break;
      if (hidden.has('news:' + story.id)) continue;
      const companies = companiesOf(story);
      if (companies.some(company => counts.get(company) >= perCompany)) continue;
      companies.forEach(company => counts.set(company, (counts.get(company) ?? 0) + 1));
      picked.push(story);
    }
    return picked;
  }

  return {
    DAY, MIN_STARS, MAX_AGE_DAYS, ACTIVE_DAYS, AI_TERMS, safeUrl,
    toRepo, dropReason, penalties, starsPerDay, categories, rankRepos, selectRepos,
    toStory, companiesOf, sameTopic, rankStories, selectStories,
  };
})();

if (typeof module === 'object') module.exports = Ranking;
