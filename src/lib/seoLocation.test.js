import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { defaultSeo } from './seoConfig.js';
import { HOURLY_RATE_LABEL } from '../config/pricing.js';
import { replacePricingTokens } from '../../plugins/vite-plugin-pricing-html.js';
import { auditSeoLocation, getMeta } from '../../tests/qa/qa-seo-location-audit.js';

const root = process.cwd();
const BOOTSTRAP_DESCRIPTION =
  `Hire Vivek Patel - Freelance AI & Computer Vision Engineer based in Linz, Austria, serving clients worldwide. Document extraction, n8n automation, and computer vision for invoices, website data, and video. Production-ready AI systems. ${HOURLY_RATE_LABEL}.`;
const TWITTER_DESCRIPTION =
  `Freelance AI Engineer based in Linz, Austria, serving clients worldwide. Document extraction, n8n automation, and computer vision for invoices, website data, and video. ${HOURLY_RATE_LABEL}.`;

const readSrc = (relativePath) => readFileSync(path.join(root, relativePath), 'utf8');

describe('public location copy', () => {
  const hero = readSrc('src/components/Hero.jsx');
  const indexHtml = replacePricingTokens(readSrc('index.html'));
  const legal = readSrc('src/pages/Legal.jsx') + readSrc('src/components/PrivacyPolicyContent.jsx') + readSrc('src/data/policyCopy.js');
  const metaDescription = getMeta(indexHtml, 'description');
  const twitterDescription = getMeta(indexHtml, 'twitter:description');

  it('keeps the Linz base and worldwide availability across sources without inventing locations', () => {
    expect(auditSeoLocation({ root })).toEqual([]);
  });

  // The audit is only useful if it fails, so break one copied source per check family.
  it.each([
    ['a second city', 'src/components/Footer.jsx', (source) => `${source}\n// Vienna`, 'src/components/Footer.jsx invents a second city'],
    ['a moved hero location', 'src/components/Hero.jsx', (source) => source.replace('Linz, Austria', 'Linz'), 'Hero.jsx must keep Linz, Austria once in the invoice location field'],
    ['a Europe-only base', 'src/lib/seoConfig.js', (source) => `${source}\n// Based in Europe`, 'src/lib/seoConfig.js still contains Europe-only base copy'],
    ['a street address', 'index.html', (source) => source.replace('"workLocation"', '"address": "x", "workLocation"'), 'index.html JSON-LD must not include streetAddress, PostalAddress, or address'],
    ['a list of served areas', 'index.html', (source) => source.replace(/"areaServed":\s*(\{[^}]*\})/, '"areaServed": [$1]'), 'ProfessionalService areaServed is not the Place Worldwide'],
    ['invalid JSON-LD', 'index.html', (source) => source.replace('"@type": "Person"', '"@type" "Person"'), 'Person name must stay Vivek Patel'],
  ])('reports %s', (_name, file, change, issue) => {
    const copy = mkdtempSync(path.join(tmpdir(), 'seo-location-audit-'));
    try {
      cpSync(path.join(root, 'index.html'), path.join(copy, 'index.html'));
      cpSync(path.join(root, 'src'), path.join(copy, 'src'), { recursive: true });
      const source = readSrc(file);
      const changed = change(source);
      expect(changed).not.toBe(source);
      writeFileSync(path.join(copy, file), changed);
      expect(auditSeoLocation({ root: copy }).map((finding) => finding.issue)).toContain(issue);
    } finally {
      rmSync(copy, { recursive: true, force: true });
    }
  });

  it('shows the shared rate once in the hero (#195, #266)', () => {
    expect(hero).not.toContain(`Starting at ${HOURLY_RATE_LABEL}`);
    expect(hero.match(/\{localizedHourlyRate\(locale\)\}/g)).toHaveLength(1);
  });

  it('puts Linz in bootstrap meta without collapsing the Top Rated Plus / Production-ready split', () => {
    expect(metaDescription).toBe(BOOTSTRAP_DESCRIPTION);
    expect(twitterDescription).toBe(TWITTER_DESCRIPTION);
    expect(defaultSeo.description).not.toBe(metaDescription);
    expect(defaultSeo.description).toContain('Top Rated Plus on Upwork');
    expect(metaDescription).toContain('Production-ready AI systems');
    expect(getMeta(indexHtml, 'og:description')).not.toContain('Linz');
  });

  it('keeps the full Legal EEA sentences', () => {
    expect(legal).toContain(
      "If you are from the European Economic Area (EEA), Vivek Patel's legal basis for collecting and using the personal information described in this Privacy Policy depends on the Personal Data I collect and the specific context in which I collect it:",
    );
    expect(legal).toContain(
      'If you are a resident of the European Economic Area (EEA), you have certain data protection rights. I aim to take reasonable steps to allow you to correct, amend, delete, or limit the use of your Personal Data.',
    );
  });

  it.skipIf(!existsSync(path.join(root, 'dist/index.html')))('carries Linz through built home and contact HTML when dist exists', () => {
    expect(auditSeoLocation({ root, includeDist: true })).toEqual([]);
  });
});
