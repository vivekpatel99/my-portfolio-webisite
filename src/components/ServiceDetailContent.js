import React from 'react';
import RelatedWork from './RelatedWork.js';
import { serviceRelatedWork } from '../data/relatedWork.js';
import { DetectionLabel } from './DetectionFrame.js';
import { Link } from 'react-router-dom';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { localizedHourlyFrom } from '../config/pricing.js';
import { localizedPath } from '../lib/localizedRoutes.js';
import { getServiceOfferById, serviceOffers, serviceTimelineLabel } from '../data/serviceOffers.js';

// Plain .js (no JSX) so tools/generate-static-route-html.js can prerender the
// same service content in Node that the SPA renders in the browser.
export const SERVICES_SECTION_HREF = '/#services';

const scopeList = (heading, items, index) => React.createElement(
  'section',
  { className: 'min-w-0 px-6 py-7 sm:px-8 sm:py-9 border-divider not-first:border-t md:not-first:border-t-0 md:not-first:border-l' },
  React.createElement(
    'div',
    { className: 'mb-6 flex items-center gap-3' },
    React.createElement('span', { 'aria-hidden': true, className: 'font-mono text-xs text-[#a78bfa]' }, index),
    React.createElement('h2', { className: 'font-mono text-xs font-medium uppercase tracking-[0.16em] text-white' }, heading),
  ),
  React.createElement(
    'ul',
    { className: 'border-t border-divider' },
    items.map((item) => React.createElement(
      'li',
      { key: item, className: 'flex gap-4 [overflow-wrap:anywhere] hyphens-auto border-b border-divider py-3.5 text-sm leading-relaxed text-[#c5c6cd] sm:text-base/6' },
      React.createElement('span', { 'aria-hidden': true, className: 'mt-[0.6em] h-1.5 w-1.5 shrink-0 bg-[#8B5CF6]' }),
      item,
    )),
  ),
);

const ServiceDetailContent = ({ service, backRef, locale = 'en' }) => {
  const german = locale === 'de';
  const copy = german ? getServiceOfferById(service.id, locale) ?? service : service;
  const servicesHref = german ? localizedPath(SERVICES_SECTION_HREF, locale) : SERVICES_SECTION_HREF;
  const engagementLabel = german ? 'Auftragsdetails' : 'Engagement details';
  const offerNumber = String(serviceOffers.findIndex((offer) => offer.id === service.id) + 1).padStart(2, '0');

  return React.createElement(
    'div',
    { className: 'relative min-h-screen overflow-hidden bg-[#0C0D0D] pb-24 pt-10 text-white md:pt-14' },
    React.createElement('div', {
      'aria-hidden': true,
      className: 'pointer-events-none absolute left-1/2 top-0 h-[540px] w-[850px] -translate-x-1/2 bg-[radial-gradient(ellipse_at_center,rgba(88,49,160,0.13),transparent_68%)]',
    }),
    React.createElement(
      'div',
      { className: 'relative mx-auto max-w-[1180px] px-6 md:px-12' },
      React.createElement(
        Link,
        { ref: backRef, to: servicesHref, className: 'detection-text-action mb-12 gap-2 text-sm md:mb-16' },
        React.createElement(ArrowLeft, { size: 16, 'aria-hidden': true }),
        german ? 'Zurück zu den Leistungen' : 'Back to Services',
      ),
      React.createElement(
        'div',
        { className: 'grid gap-10 lg:grid-cols-[minmax(0,1.2fr)_minmax(330px,0.8fr)] lg:items-start lg:gap-16' },
        React.createElement(
          'header',
          { className: 'max-w-[700px]' },
          React.createElement(
            'p',
            { className: 'mb-6 font-mono text-[11px] uppercase tracking-[0.19em] text-[#a78bfa]' },
            german ? 'LEISTUNG · ANGEBOT ' : 'SERVICE · OFFER ', offerNumber,
          ),
          React.createElement('h1', { className: 'max-w-[760px] [overflow-wrap:anywhere] hyphens-auto text-[clamp(2.25rem,5.4vw,4.25rem)] font-bold uppercase leading-[1.06] tracking-[-0.035em]' }, copy.title),
          React.createElement('div', { 'aria-hidden': true, className: 'my-8 h-px w-20 bg-[#8B5CF6]' }),
          React.createElement('p', { className: 'max-w-[640px] text-base leading-[1.75] text-[#b6b8c2] sm:text-lg/7' }, copy.summary),
        ),
        React.createElement(
          'aside',
          { 'aria-label': engagementLabel, className: 'detection-panel bg-[#121116]/80 p-6 sm:p-8' },
          React.createElement(DetectionLabel, { 'aria-hidden': true }, german ? engagementLabel : 'ENGAGEMENT DETAILS'),
          React.createElement(
            'dl',
            { className: 'mb-8 border-y border-divider' },
            React.createElement(
              'div',
              { className: 'grid grid-cols-[72px_1fr] gap-4 border-b border-divider py-4 sm:grid-cols-[90px_1fr]' },
              React.createElement('dt', { className: 'font-mono text-[11px] uppercase tracking-[0.12em] text-[#8f919e]' }, german ? 'Satz' : 'Rate'),
              React.createElement('dd', { className: 'text-sm font-semibold text-white sm:text-base' }, localizedHourlyFrom(locale)),
            ),
            React.createElement(
              'div',
              { className: 'grid grid-cols-[72px_1fr] gap-4 py-4 sm:grid-cols-[90px_1fr]' },
              React.createElement('dt', { className: 'font-mono text-[11px] uppercase tracking-[0.12em] text-[#8f919e]' }, german ? 'Dauer' : 'Timeline'),
              React.createElement('dd', { className: 'text-sm font-semibold text-white sm:text-base' }, serviceTimelineLabel(copy, locale)),
            ),
          ),
          React.createElement(
            'div',
            { className: 'flex flex-col gap-3' },
            React.createElement(Link, {
              to: german ? localizedPath('/contact/', locale) : '/contact',
              className: 'detection-panel detection-action detection-action--labeled detection-action--primary inline-flex',
            }, React.createElement(DetectionLabel, { 'aria-hidden': true }, german ? 'Anfrage' : 'Inquiry'), german ? 'Kostenschätzung anfragen' : 'Request a Project Estimate', React.createElement(ArrowRight, { size: 16, className: 'shrink-0', 'aria-hidden': true })),
            React.createElement(Link, {
              to: servicesHref,
              className: 'detection-panel detection-action detection-action--labeled inline-flex',
            }, React.createElement(DetectionLabel, { 'aria-hidden': true }, german ? 'LEISTUNGEN' : 'SERVICE OFFERS'), german ? 'Alle Leistungen ansehen' : 'View All Services'),
          ),
        ),
      ),
      React.createElement(
        'div',
        { className: 'detection-panel mt-16 bg-[#101014]/70 md:mt-20' },
        React.createElement(DetectionLabel, { 'aria-hidden': true }, german ? 'LEISTUNGSUMFANG' : 'PROJECT SCOPE'),
        React.createElement('div', { className: 'grid md:grid-cols-2' },
          scopeList(german ? 'Enthalten' : 'In scope', copy.inScope, '01'),
          scopeList(german ? 'Nicht enthalten' : 'Out of scope', copy.outOfScope, '02'),
        ),
      ),
      React.createElement(RelatedWork, { slugs: serviceRelatedWork[service.id], locale }),
    ),
  );
};

export default ServiceDetailContent;
