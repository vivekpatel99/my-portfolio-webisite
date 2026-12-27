function fill(template, data = {}) {
  return String(template).replace(/\{\{\s*(\w+)\s*\}\}/g, (_, key) => (
    data[key] == null ? '' : String(data[key])
  ));
}

/** Append "Use this instead" to every report from a plugin rule. */
export function hintRule(rule, hint) {
  if (!hint || typeof rule?.create !== 'function') return rule;
  return {
    ...rule,
    create(context) {
      const report = context.report.bind(context);
      // `report` is non-configurable on ESLint's context, so a Proxy cannot replace it.
      const wrapped = Object.create(context, {
        report: {
          configurable: true,
          writable: true,
          value: (descriptor, ...rest) => {
            if (!descriptor || typeof descriptor !== 'object' || (!descriptor.message && !descriptor.messageId)) {
              return report(descriptor, ...rest);
            }
            const template = descriptor.message
              || rule.meta?.messages?.[descriptor.messageId]
              || '';
            const base = fill(template, descriptor.data).trim();
            const message = `${base}${base ? ' ' : ''}Use this instead: ${hint}`;
            return report({ ...descriptor, message, messageId: undefined });
          },
        },
      });
      return rule.create(wrapped);
    },
  };
}

export function hintPlugin(plugin, prefix, hints) {
  const rules = Object.fromEntries(Object.entries(plugin.rules).map(([name, rule]) => [
    name,
    hintRule(rule, hints[`${prefix}/${name}`]),
  ]));
  return { ...plugin, rules };
}

export function assertHinted(rules, hints) {
  const missing = Object.entries(rules).flatMap(([id, setting]) => {
    const level = Array.isArray(setting) ? setting[0] : setting;
    if (level === 'off' || level === 0 || level == null) return [];
    return hints[id] ? [] : [id];
  });
  if (missing.length) {
    throw new Error(`Add a "use this instead" hint for: ${missing.join(', ')}`);
  }
}
