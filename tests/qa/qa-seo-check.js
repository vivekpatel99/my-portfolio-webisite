import { execFileSync } from 'child_process';
import { readFileSync, existsSync } from 'fs';
import path from 'path';
import { pathToFileURL } from 'node:url';
import { decode } from 'he';
import { alternatePaths, localeFromPath } from '../../src/lib/localizedRoutes.js';
import { SITE_URL, absoluteUrl, defaultSeo, normalizeSitePath, routeSeo } from '../../src/lib/seoConfig.js';
import { resolveLoopbackRedirectUrl, resolveQaTargets } from './qa-local-only.js';
import { auditSeoLocation, getMeta, LEFTOVER_BASE } from './qa-seo-location-audit.js';
import { HOURLY_RATE_LABEL } from '../../src/config/pricing.js';
import { replacePricingTokens } from '../../plugins/vite-plugin-pricing-html.js';

const PREVIEW = process.env.QA_PREVIEW_URL ?? 'http://127.0.0.1:3000';
const PROD = process.env.QA_PROD_URL ?? SITE_URL;
const localOnly = process.env.QA_LOCAL_ONLY === '1';

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Every route with SEO metadata is checked, so a new route cannot be missed.
export function buildExpectedRoutes(seoByRoute = routeSeo) {
  return Object.entries(seoByRoute).map(([pathSuffix, { title }]) => {
    const [leadingTitle] = title.split(' | ');
    return {
      route: pathSuffix,
      path: pathSuffix,
      canonical: absoluteUrl(pathSuffix),
      title: new RegExp(escapeRegExp(leadingTitle), 'i'),
    };
  });
}

function fetchHead(url) {
  try {
    const html = execFileSync('curl', ['-sL', url], { encoding: 'utf8', timeout: 15000 });
    return html.match(/<head[^>]*>([\s\S]*?)<\/head>/i)?.[1] || '';
  } catch (e) {
    return '';
  }
}

function fetchLocalHead(url) {
  try {
    let currentURL = url;
    for (let redirectCount = 0; redirectCount < 10; redirectCount += 1) {
      const headers = execFileSync('curl', [
        '--silent', '--show-error', '--dump-header', '-', '--output', '/dev/null', '--max-redirs', '0', currentURL,
      ], { encoding: 'utf8', timeout: 15000 });
      const status = Number(headers.match(/^HTTP\/\S+\s+(\d{3})\b/m)?.[1]);
      const location = headers.match(/^location:\s*(.+)\s*$/im)?.[1];

      if (status >= 300 && status < 400 && location) {
        currentURL = resolveLoopbackRedirectUrl(currentURL, location);
        continue;
      }

      const html = execFileSync('curl', ['--fail', '--silent', '--show-error', currentURL], {
        encoding: 'utf8',
        timeout: 15000,
      });
      return html.match(/<head[^>]*>([\s\S]*?)<\/head>/i)?.[1] || '';
    }
  } catch (e) {
    if (e instanceof Error && e.message.startsWith('QA_LOCAL_ONLY requires')) {
      throw e;
    }
    return '';
  }

  return '';
}

function getCanonical(head) {
  return head.match(/<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']+)/i)?.[1] ?? null;
}

export function getTitle(head) {
  const title = head.match(/<title>([\s\S]*?)<\/title>/i)?.[1];
  return title === undefined ? null : decode(title);
}

function getAlternateLinks(head) {
  const alternates = [];
  for (const match of head.matchAll(/<link\b[^>]*>/gi)) {
    const tag = match[0];
    if (!/\brel=["']alternate["']/i.test(tag)) {
      continue;
    }

    const hreflang = tag.match(/\bhreflang=["']([^"']+)["']/i)?.[1];
    const href = tag.match(/\bhref=["']([^"']+)["']/i)?.[1];
    if (hreflang && href) {
      alternates.push({ hreflang, href });
    }
  }

  return alternates;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const findings = [];
  const expectedRoutes = buildExpectedRoutes();

  for (const [env, base] of resolveQaTargets({ localOnly, previewURL: PREVIEW, prodURL: PROD })) {
    for (const routeConfig of expectedRoutes) {
      const { route, path: pathSuffix, canonical: expectedCanonical, title: expectedTitle } = routeConfig;
      // This prospective check can also run against the currently released English site.
      if (env === 'prod' && localeFromPath(pathSuffix) === 'de') continue;
      const url = `${base}${normalizeSitePath(pathSuffix)}`;
      const head = localOnly ? fetchLocalHead(url) : fetchHead(url);
      if (!head) {
        findings.push({ env, route, issue: 'Failed to fetch page', severity: 'P0' });
        continue;
      }
      const canonical = getCanonical(head);
      const title = getTitle(head);
      const ogTitle = getMeta(head, 'og:title');
      const ogImage = getMeta(head, 'og:image');
      const ogUrl = getMeta(head, 'og:url');
      const description = getMeta(head, 'description');
      const alternates = getAlternateLinks(head);

      if (!title || !expectedTitle.test(title)) {
        findings.push({ env, route, issue: `Unexpected title: ${title}`, severity: 'P1' });
      }

      if (!ogTitle || !expectedTitle.test(ogTitle)) {
        findings.push({ env, route, issue: `Unexpected og:title: ${ogTitle}`, severity: 'P1' });
      }

      if (pathSuffix === '/contact' && !ogImage?.includes('og-image')) {
        findings.push({ env, route, issue: `Contact OG image unexpected: ${ogImage}`, severity: 'P2' });
      }

      if (canonical !== expectedCanonical) {
        findings.push({ env, route, issue: `Bad canonical: ${canonical}`, severity: 'P1' });
      }

      if (ogUrl !== expectedCanonical) {
        findings.push({ env, route, issue: `Bad og:url: ${ogUrl}`, severity: 'P1' });
      }

      for (const [hreflang, target] of Object.entries(alternatePaths(pathSuffix))) {
        if (env === 'prod' && hreflang === 'de') continue;
        const alternate = alternates.filter((link) => link.hreflang === hreflang);
        if (alternate.length !== 1 || alternate[0].href !== absoluteUrl(target)) {
          findings.push({
            env,
            route,
            issue: `Bad ${hreflang} alternate href: ${alternate[0]?.href ?? 'missing'}`,
            severity: 'P1',
          });
        }
      }

      if (!description) {
        findings.push({ env, route, issue: 'Missing meta description', severity: 'P1' });
      } else if (env !== 'prod' && pathSuffix === '/') {
        if (!description.includes('Linz') || !description.includes('Austria') || LEFTOVER_BASE.test(description)) {
          findings.push({
            env,
            route,
            issue: `Home description missing Linz, Austria: ${description}`,
            severity: 'P1',
          });
        }
      }
    }
  }

  const sitemapPath = path.join(process.cwd(), 'dist/sitemap.xml');

  if (existsSync(sitemapPath)) {
    const sitemap = readFileSync(sitemapPath, 'utf8');
    for (const { canonical } of expectedRoutes) {
      if (!sitemap.includes(`<loc>${canonical}</loc>`)) {
        findings.push({
          issue: `Sitemap missing ${canonical}`,
          severity: 'P3',
          ref: sitemapPath,
        });
      }
    }
  } else {
    findings.push({ issue: 'Missing dist/sitemap.xml (run npm run build first)', severity: 'P3', ref: 'tools/generate-sitemap.js' });
  }

  const indexHtml = replacePricingTokens(readFileSync(path.join(process.cwd(), 'index.html'), 'utf8'));
  const ogInIndex = indexHtml.match(/og:image[^>]+content=["']([^"']+)/i)?.[1];
  if (ogInIndex?.includes('github')) {
    findings.push({
      issue: `index.html OG image uses GitHub URL: ${ogInIndex}`,
      severity: 'P2',
      ref: 'index.html',
    });
  }
  if (indexHtml.includes('application/ld+json')) {
    findings.push({ issue: 'JSON-LD present in index.html', severity: 'OK', type: 'pass' });
  }

  const draftDescription = getMeta(indexHtml, 'description');
  const draftTwitter = getMeta(indexHtml, 'twitter:description');
  if (!draftDescription?.includes(HOURLY_RATE_LABEL)) {
    findings.push({
      issue: `index.html meta description missing ${HOURLY_RATE_LABEL}: ${draftDescription}`,
      severity: 'P1',
      ref: 'index.html',
    });
  }
  if (!draftTwitter?.includes(HOURLY_RATE_LABEL)) {
    findings.push({
      issue: `index.html twitter:description missing ${HOURLY_RATE_LABEL}: ${draftTwitter}`,
      severity: 'P1',
      ref: 'index.html',
    });
  }
  const priceRange = indexHtml.match(/"priceRange":\s*"([^"]+)"/)?.[1] ?? '';
  if (priceRange !== HOURLY_RATE_LABEL) {
    findings.push({
      issue: `ProfessionalService priceRange is not ${HOURLY_RATE_LABEL}: ${priceRange}`,
      severity: 'P1',
      ref: 'index.html',
    });
  }

  const seoConfig = readFileSync(path.join(process.cwd(), 'src/lib/seoConfig.js'), 'utf8');
  if (!defaultSeo.description.includes(HOURLY_RATE_LABEL) || !routeSeo['/contact'].description.includes(HOURLY_RATE_LABEL)) {
    findings.push({
      issue: `seoConfig.js missing ${HOURLY_RATE_LABEL}`,
      severity: 'P1',
      ref: 'src/lib/seoConfig.js',
    });
  }
  if (seoConfig.includes('94%')) {
    findings.push({
      issue: 'seoConfig.js still contains retired 94% copy',
      severity: 'P1',
      ref: 'src/lib/seoConfig.js',
    });
  }

  const hero = readFileSync(path.join(process.cwd(), 'src/components/Hero.jsx'), 'utf8');
  if ((hero.match(/\{localizedHourlyRate\(locale\)\}/g) || []).length !== 1 || hero.includes('Starting at')) {
    findings.push({
      issue: `Hero.jsx must show ${HOURLY_RATE_LABEL} exactly once, in the invoice RATE field (#195)`,
      severity: 'P1',
      ref: 'src/components/Hero.jsx',
    });
  }

  const leftoverRate = /\$\d+(?:\.\d+)?\/hour/;
  const serviceOffersSource = readFileSync(path.join(process.cwd(), 'src/data/serviceOffers.js'), 'utf8');
  if (/export const HOURLY_/.test(serviceOffersSource)) {
    findings.push({
      issue: 'serviceOffers.js must not define pricing separately from src/config/pricing.js',
      severity: 'P1',
      ref: 'src/data/serviceOffers.js',
    });
  }

  for (const [ref, source] of [['index.html', indexHtml], ['src/lib/seoConfig.js', seoConfig], ['src/components/Hero.jsx', hero], ['src/data/serviceOffers.js', serviceOffersSource]]) {
    if (leftoverRate.test(source)) {
      findings.push({
        issue: `${ref} still contains retired rate copy`,
        severity: 'P1',
        ref,
      });
    }
  }

  findings.push(...auditSeoLocation({ includeDist: existsSync(path.join(process.cwd(), 'dist/index.html')) }));

  console.log(JSON.stringify(findings, null, 2));

  const failures = findings.filter((finding) => finding.severity !== 'OK');
  if (failures.length > 0) {
    process.exit(1);
  }
}
