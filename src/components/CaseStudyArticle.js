import React from 'react';
import RelatedWork from './RelatedWork.js';
import { localizedPath } from '../lib/localizedRoutes.js';
import { storyRelatedWork } from '../data/relatedWork.js';
import { Link, useInRouterContext } from 'react-router-dom';
import { DetectionLabel } from './DetectionFrame.js';
import { ArrowRight } from 'lucide-react';
import CaseStudyGallery, { collectGalleryImages } from './CaseStudyGallery.js';

const hasVisibleInlineContent = (nodes = []) => nodes.some((node) => {
  if (node.type === 'text') return node.value.trim().length > 0;
  if (node.type === 'code') return node.value.length > 0;
  if (node.type === 'break') return false;
  if (node.children) return hasVisibleInlineContent(node.children);
  return false;
});

const pruneOrphanHeadings = (nodes) => {
  const retained = [];
  for (let index = nodes.length - 1; index >= 0; index -= 1) {
    const node = nodes[index];
    if (node.type === 'heading') {
      const next = retained[retained.length - 1];
      if (!next || (next.type === 'heading' && next.level <= node.level)) continue;
    }
    retained.push(node);
  }
  return retained.reverse();
};

const withoutInlineImages = (nodes) => nodes.flatMap((node) => {
  if (node.type === 'image') return [];
  const copy = { ...node };
  if (node.children) {
    copy.children = withoutInlineImages(node.children);
    if (!copy.children.length || !hasVisibleInlineContent(copy.children)) return [];
  }
  return [copy];
});

// Images belong to the top gallery; prune their now-empty containers and orphaned headings.
const withoutImages = (nodes) => pruneOrphanHeadings(nodes.flatMap((node) => {
  if (node.type === 'image') return [];
  const copy = { ...node };
  if (node.type === 'paragraph' || node.type === 'heading') {
    if (node.children) {
      copy.children = withoutInlineImages(node.children);
      if (!copy.children.length || !hasVisibleInlineContent(copy.children)) return [];
    }
    return [copy];
  }
  if (node.children) {
    copy.children = withoutImages(node.children);
    if (!copy.children.length) return [];
  }
  if (node.items) {
    copy.items = withoutImages(node.items);
    if (!copy.items.length) return [];
  }
  return [copy];
}));

const renderInline = (nodes, keyPrefix) => nodes.map((node, index) => {
  const key = `${keyPrefix}-inline-${index}`;
  switch (node.type) {
    case 'text': return node.value;
    case 'code': return React.createElement('code', { key }, node.value);
    case 'strong': return React.createElement('strong', { key }, renderInline(node.children, key));
    case 'emphasis': return React.createElement('em', { key }, renderInline(node.children, key));
    case 'delete': return React.createElement('del', { key }, renderInline(node.children, key));
    case 'break': return React.createElement('br', { key });
    case 'link': return React.createElement('a', { key, href: node.href }, renderInline(node.children, key));
    default: return null;
  }
});

const renderBlocks = (nodes, keyPrefix) => nodes.map((node, index) => {
  const key = `${keyPrefix}-block-${index}`;
  const children = node.children ? renderInline(node.children, key) : null;
  switch (node.type) {
    case 'paragraph': return React.createElement('p', { key }, children);
    case 'heading': return React.createElement(`h${Math.min(Math.max(node.level, 3), 6)}`, { key }, children);
    case 'codeBlock': return React.createElement('pre', { key }, React.createElement('code', { className: node.language ? `language-${node.language}` : undefined }, node.value));
    case 'blockquote': return React.createElement('blockquote', { key }, renderBlocks(node.children, key));
    case 'list': {
      const tag = node.ordered ? 'ol' : 'ul';
      const props = { key };
      if (node.ordered && node.start !== 1 && node.start !== '') props.start = node.start;
      return React.createElement(tag, props, node.items.map((item, itemIndex) => React.createElement('li', { key: `${key}-item-${itemIndex}` }, renderBlocks(item.children, `${key}-item-${itemIndex}`))));
    }
    default: return null;
  }
});

export const CaseStudyArticle = ({
  story,
  backHref = '/#portfolio',
  backState,
  germanCollectionHref = localizedPath('/case-studies/', 'de'),
  germanCollectionState,
}) => {
  const inRouter = useInRouterContext();
  const NavigationLink = inRouter ? Link : 'a';
  const destination = inRouter ? 'to' : 'href';
  const routerState = (state) => (inRouter && state !== undefined ? { state } : {});
  return React.createElement(
    'article', { className: 'case-study-article' },
    React.createElement('nav', { className: 'case-study-navigation', 'aria-label': 'Case study navigation' },
      React.createElement(NavigationLink, {
        className: 'case-study-back detection-panel detection-action detection-action--compact inline-flex',
        [destination]: backHref,
        ...routerState(backState),
      }, '← View case studies'),
      React.createElement(NavigationLink, {
        className: 'detection-panel detection-action detection-action--compact inline-flex',
        [destination]: germanCollectionHref,
        ...routerState(germanCollectionState),
        lang: 'de',
        hrefLang: 'de',
      }, 'Fallstudien auf Deutsch'),
      React.createElement(NavigationLink, { className: 'case-study-home detection-panel detection-action detection-action--compact inline-flex', [destination]: '/' }, 'Back to home'),
    ),
    story.category ? React.createElement('p', { className: 'case-study-category' }, story.category) : null,
    React.createElement('h1', null, story.title),
    story.projectStatus === 'ongoing'
      ? React.createElement('p', { className: 'case-study-status' }, 'In progress')
      : null,
    React.createElement('p', { className: 'case-study-summary' }, story.summary),
    React.createElement(CaseStudyGallery, { key: story.slug || story.id, images: collectGalleryImages(story), overviewSrc: story.image?.src }),
    React.createElement('div', { className: 'case-study-sections' }, story.sections.map((section) => ({ ...section, nodes: withoutImages(section.nodes) })).map((section) => React.createElement(
      'section', { key: section.key },
      React.createElement('h2', null, section.heading),
      renderBlocks(section.nodes, section.key),
    ))),
    React.createElement(RelatedWork, { slugs: storyRelatedWork[story.slug] }),
    React.createElement('div', { className: 'case-study-cta' },
      React.createElement('p', null, 'Working on something similar?'),
      React.createElement(NavigationLink, {
        className: 'detection-panel detection-action detection-action--labeled detection-action--primary inline-flex',
        [destination]: '/contact/',
      }, React.createElement(DetectionLabel, { 'aria-hidden': true }, 'PROJECT INQUIRY'), 'Discuss a similar project', React.createElement(ArrowRight, { size: 16, className: 'shrink-0', 'aria-hidden': true })),
    ),
  );
};

export default CaseStudyArticle;
