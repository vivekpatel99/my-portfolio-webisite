import { defineConfig } from '@playwright/test';
import { createRegressionConfig } from './qa-regression-config-factory.js';

process.env.QA_LOCAL_ONLY = '1';

export default defineConfig(createRegressionConfig(process.env.QA_REGRESSION_SUITE, process.env, process.argv));
