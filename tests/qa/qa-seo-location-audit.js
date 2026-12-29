// Node only. Checks that public copy names Linz, Austria as the work location and
// worldwide availability, without inventing other cities or a street address.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { decode } from 'he';
import { replacePricingTokens } from '../../plugins/vite-plugin-pricing-html.js';
import { HOURLY_RATE_LABEL } from '../../src/config/pricing.js';
import { defaultSeo, routeSeo } from '../../src/lib/seoConfig.js';

export const HOME_DESCRIPTION =
  `Hire Vivek Patel - Freelance AI & Computer Vision Engineer based in Linz, Austria, serving clients worldwide. Document extraction, n8n automation, and computer vision for invoices, website data, and video. Top Rated Plus on Upwork. ${HOURLY_RATE_LABEL}.`;
export const CONTACT_DESCRIPTION =
  `Hire Vivek Patel for your AI project. Freelance Computer Vision, Web Scraping & n8n Automation expert based in Linz, Austria, serving clients worldwide. Discuss your workflow and request a project estimate. ${HOURLY_RATE_LABEL}.`;
export const INVENTED_CITY =
  /Vienna|Wien|Berlin|Munich|München|Zurich|Graz|Salzburg|Innsbruck|Wels|Leonding|Prague|Praha|Budapest|Linz an der Donau|Oberösterreich|Upper Austria/;
export const LEFTOVER_BASE = /based\s*-?\s*in\s+europe/i;
export const ADDRESS_KEYS =
  /streetAddress|PostalAddress|postalCode|addressLocality|addressCountry|postOfficeBoxNumber|"geo"|latitude|longitude|"address"\s*:/;

const LINZ_WORLDWIDE = 'based in Linz, Austria, serving clients worldwide';
const keywordTokens = (keywords) => keywords.split(',').map((token) => token.trim());

export function getMeta(html, name) {
  const patterns = [
    new RegExp(`<meta[^>]+name=["']${name}["'][^>]+content=(["'])([\\s\\S]*?)\\1`, 'i'),
    new RegExp(`<meta[^>]+property=["']${name}["'][^>]+content=(["'])([\\s\\S]*?)\\1`, 'i'),
  ];
  for (const pattern of patterns) {
    const match = html.match(pattern);
    if (match) return decode(match[2], { isAttributeValue: true });
  }
  return null;
}

export function parseJsonLd(html) {
  return [...html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)]
    .map((match) => JSON.parse(match[1]));
}

/** Return one finding per failed check. `includeDist` also audits the built pages, which must exist. */
export function auditSeoLocation({ root = process.cwd(), includeDist = false } = {}) {
  const findings = [];
  const pin = (issue, ref, ok) => {
    if (!ok) findings.push({ issue, severity: 'P1', ref });
  };
  const read = (...files) => files.map((file) => readFileSync(path.join(root, file), 'utf8')).join('');

  const auditJsonLd = (html, ref) => {
    let jsonLd = [];
    try {
      jsonLd = parseJsonLd(html);
    } catch (error) {
      pin(`${ref} JSON-LD failed to parse: ${error instanceof Error ? error.message : error}`, ref, false);
    }
    const person = jsonLd.find((node) => node['@type'] === 'Person');
    const service = jsonLd.find((node) => node['@type'] === 'ProfessionalService');
    // Exactly these keys: the Place must stay a plain name, not an address or a list.
    const isPlace = (place, name) => place?.['@type'] === 'Place' && place.name === name
      && Object.keys(place).sort().join() === '@type,name';
    pin('Person name must stay Vivek Patel', ref, person?.name === 'Vivek Patel');
    pin('Person workLocation is not the Place Linz, Austria', ref, isPlace(person?.workLocation, 'Linz, Austria'));
    pin('ProfessionalService areaServed is not the Place Worldwide', ref, isPlace(service?.areaServed, 'Worldwide'));
    pin(`parsed ProfessionalService priceRange is not ${HOURLY_RATE_LABEL}`, ref, service?.priceRange === HOURLY_RATE_LABEL);
    pin(`${ref} JSON-LD must not include streetAddress, PostalAddress, or address`, ref, !ADDRESS_KEYS.test(html));
  };

  const hero = read('src/components/Hero.jsx');
  const seoConfig = read('src/lib/seoConfig.js');
  const indexHtml = replacePricingTokens(read('index.html'));
  const footer = read('src/components/Footer.jsx');
  const contact = read('src/pages/Contact.jsx', 'src/lib/contactCopy.js');
  const legal = read('src/pages/Legal.jsx', 'src/components/PrivacyPolicyContent.jsx', 'src/data/policyCopy.js');
  const dataPolicy = read('src/pages/DataPolicy.jsx', 'src/components/CookiePolicyContent.jsx');

  for (const [ref, source] of [
    ['index.html', indexHtml],
    ['src/lib/seoConfig.js', seoConfig],
    ['src/components/Hero.jsx', hero],
  ]) {
    pin(`${ref} missing Linz, Austria`, ref, source.includes('Linz') && source.includes('Austria'));
    pin(`${ref} still contains Europe-only base copy`, ref, !LEFTOVER_BASE.test(source) && !source.includes('Engineer in Europe'));
  }
  pin(
    'Hero.jsx must keep Linz, Austria once in the invoice location field',
    'src/components/Hero.jsx',
    /fieldBoxProps\('location',[\s\S]*?Linz, Austria/.test(hero) && hero.match(/Linz, Austria/g).length === 1
      && !hero.includes('Based in Linz, Austria'),
  );

  pin('defaultSeo.description is not the locked Linz sentence', 'src/lib/seoConfig.js', defaultSeo.description === HOME_DESCRIPTION);
  pin(
    'contact SEO description is not the locked Linz sentence',
    'src/lib/seoConfig.js',
    routeSeo['/contact'].description === CONTACT_DESCRIPTION,
  );
  for (const [page, keywords, required, forbidden] of [
    ['home', defaultSeo.keywords,
      ['AI Engineer Linz Austria', 'Python Developer Worldwide'], ['AI Engineer Europe', 'Hire AI Engineer Linz Austria']],
    ['contact', routeSeo['/contact'].keywords,
      ['Hire AI Engineer Linz Austria'], ['Hire AI Engineer Europe', 'AI Engineer Europe']],
  ]) {
    const tokens = keywordTokens(keywords);
    for (const token of required) pin(`${page} keywords missing ${token}`, 'src/lib/seoConfig.js', tokens.includes(token));
    for (const token of forbidden) pin(`${page} keywords must not contain ${token}`, 'src/lib/seoConfig.js', !tokens.includes(token));
  }

  auditJsonLd(indexHtml, 'index.html');

  pin(
    'Legal.jsx missing EEA GDPR sentences',
    'src/pages/Legal.jsx',
    legal.includes('European Economic Area (EEA)') && legal.includes('General Data Protection Regulation (GDPR)'),
  );
  pin('Legal.jsx must not name Linz or Austria', 'src/pages/Legal.jsx', !/Linz|Austria|Based in/.test(legal));
  pin('legal SEO description must stay city-free', 'src/lib/seoConfig.js', !/Linz|Austria/.test(routeSeo['/legal'].description));
  pin(
    'Footer.jsx must not invent an office location',
    'src/components/Footer.jsx',
    !/Linz|Austria|Europe|Headquarters|Based in|Hauptplatz|PostalAddress/.test(footer),
  );
  pin(
    'Contact.jsx body must not name a city',
    'src/pages/Contact.jsx',
    !/Linz|Austria|Europe|Based in/.test(contact) && contact.includes('within 24 hours'),
  );
  pin('DataPolicy.jsx must stay city-free', 'src/pages/DataPolicy.jsx', !/Linz|Austria|Europe/.test(dataPolicy));
  pin(
    'data-policy SEO description must stay city-free',
    'src/lib/seoConfig.js',
    !/Linz|Austria|Europe/.test(routeSeo['/data-policy'].description),
  );
  for (const ref of [
    'src/components/About.jsx',
    'src/components/CTA.jsx',
    'src/components/Header.jsx',
    'src/pages/Home.jsx',
    'src/lib/seo.js',
  ]) {
    pin(`${ref} must not name the work location`, ref, !/Linz|Austria|Based in Europe/.test(read(ref)));
  }
  for (const [ref, source] of [
    ['src/components/Hero.jsx', hero],
    ['src/lib/seoConfig.js', seoConfig],
    ['index.html', indexHtml],
    ['src/components/Footer.jsx', footer],
    ['src/pages/Contact.jsx', contact],
  ]) {
    pin(`${ref} invents a second city`, ref, !INVENTED_CITY.test(source));
  }

  if (includeDist) {
    const distHome = read('dist/index.html');
    const homeDescription = getMeta(distHome, 'description') ?? '';
    const contactDescription = getMeta(read('dist/contact/index.html'), 'description') ?? '';
    const legalDescription = getMeta(read('dist/legal/index.html'), 'description') ?? '';
    pin(
      'dist home description missing Linz serving clients worldwide',
      'dist/index.html',
      homeDescription.includes(LINZ_WORLDWIDE) && homeDescription.includes('Top Rated Plus on Upwork'),
    );
    pin(
      'dist contact description missing Linz serving clients worldwide',
      'dist/contact/index.html',
      contactDescription.includes(LINZ_WORLDWIDE) && !LEFTOVER_BASE.test(contactDescription),
    );
    pin('dist legal description must stay GDPR-only', 'dist/legal/index.html', !legalDescription.includes('Linz'));
    auditJsonLd(distHome, 'dist/index.html');
  }

  return findings;
}
