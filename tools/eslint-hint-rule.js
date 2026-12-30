/** Append "Use this instead" to every report from a plugin rule. */
export function hintRule(rule, hint) {
  if (!hint || typeof rule?.create !== 'function') return rule;
  return {
    ...rule,
    create(context) {
      // Define an own method because ESLint freezes the original context.
      const wrapped = Object.create(context, {
        report: {
          value({ messageId, message, ...descriptor }) {
            const template = message ?? rule.meta.messages[messageId];
            // Let ESLint interpolate report data and process fixes and suggestions.
            context.report({ ...descriptor, message: `${template} Use this instead: ${hint}` });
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
