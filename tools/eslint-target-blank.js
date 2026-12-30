import { getAttributeStaticValueByName, hasAttribute } from '@eslint-react/jsx';

// The native DOM rule checks statically known external URLs and accepts noreferrer alone.
export const safeTargetBlank = {
  meta: {
    type: 'problem',
    schema: [],
    messages: { unsafe: 'External or dynamic links opening a new tab require both rel tokens.' },
  },
  create(context) {
    return {
      'JSXElement[openingElement.name.name="a"]'(node) {
        if (!hasAttribute(node, 'target') || !hasAttribute(node, 'href')) return;
        const target = getAttributeStaticValueByName(context, node, 'target');
        // An unresolved expression (including a conditional target) can open a new tab.
        if (typeof target === 'string' && target.toLowerCase() !== '_blank') return;

        const href = getAttributeStaticValueByName(context, node, 'href');
        if (typeof href === 'string' && !/^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(href.trim())) return;

        const rel = getAttributeStaticValueByName(context, node, 'rel');
        const tokens = typeof rel === 'string' ? rel.toLowerCase().split(/[ \t\n\f\r]+/) : [];
        if (!tokens.includes('noopener') || !tokens.includes('noreferrer')) {
          context.report({ node: node.openingElement, messageId: 'unsafe' });
        }
      },
    };
  },
};
