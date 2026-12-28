// Mark a DOM subtree once when its contents must never be sent to telemetry.
export const SENSITIVE_TELEMETRY_ATTRIBUTE = 'data-sensitive-telemetry';
export const SENSITIVE_TELEMETRY_SELECTOR = `[${SENSITIVE_TELEMETRY_ATTRIBUTE}]`;
export const SENSITIVE_TELEMETRY_TAG = 'telemetry.sensitive_region';
export const SENSITIVE_TELEMETRY_TAG_VALUE = 'true';
export const SENSITIVE_TELEMETRY_REGION_PROPS = {
  [SENSITIVE_TELEMETRY_ATTRIBUTE]: 'true',
};

// Event sources are untrusted: one throwing getter or method must not hide the others.
function attempt(read) {
  try {
    return read();
  } catch {
    return undefined;
  }
}

// Text nodes have no matches/closest, so also check from the parent.
function isInSensitiveRegion(node) {
  return [node, attempt(() => node.parentElement), attempt(() => node.parentNode)].some((candidate) => (
    attempt(() => candidate.matches(SENSITIVE_TELEMETRY_SELECTOR)) === true
      || Boolean(attempt(() => candidate.closest(SENSITIVE_TELEMETRY_SELECTOR)))
  ));
}

export function isSensitiveTelemetrySource(source) {
  return [source, attempt(() => source.target), attempt(() => source.currentTarget)].some(isInSensitiveRegion);
}

export function shouldDropSensitiveUiBreadcrumb(breadcrumb, hint) {
  return breadcrumb?.category?.startsWith('ui.') === true
    && isSensitiveTelemetrySource(attempt(() => hint.event) ?? hint);
}

export function hasSensitiveTelemetrySource(context) {
  return isSensitiveTelemetrySource(attempt(() => context.telemetrySource));
}

export function shouldDropSensitiveTelemetry(event) {
  return event?.tags?.[SENSITIVE_TELEMETRY_TAG] === SENSITIVE_TELEMETRY_TAG_VALUE;
}
