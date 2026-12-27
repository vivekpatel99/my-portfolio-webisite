const alwaysRequiredJobs = ['changes', 'secret-scan'];
const codeJobs = [
  'lint', 'unit-tests', 'production-build', 'passive-qa',
  'contact-qa', 'motion-qa', 'telemetry-qa', 'apache-service-qa', 'regression-qa',
];
const requiredJobs = [...alwaysRequiredJobs, ...codeJobs];
const codeJobSet = new Set(codeJobs);

try {
  const results = JSON.parse(process.env.CI_JOB_RESULTS ?? 'null');
  if (!results || typeof results !== 'object' || Array.isArray(results)) {
    throw new Error('CI_JOB_RESULTS must contain the required job results.');
  }
  const allowDocsSkip = process.env.CI_SKIPPED_BY_CHANGES === 'true'
    && results.changes?.result === 'success';
  const jobs = new Set([...requiredJobs, ...Object.keys(results)]);
  const unsuccessful = [...jobs].filter((job) => {
    const result = results[job]?.result;
    if (result === 'success') return false;
    if (allowDocsSkip && codeJobSet.has(job) && result === 'skipped') return false;
    return true;
  });
  if (unsuccessful.length) {
    throw new Error(`Required CI jobs did not succeed: ${unsuccessful.join(', ')}`);
  }
  console.log(allowDocsSkip
    ? 'Docs-only PR verified: changes and secret-scan succeeded.'
    : 'All required CI jobs succeeded.');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
