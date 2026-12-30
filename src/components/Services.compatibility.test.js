// @vitest-environment node
import React from 'react';
import { runInNewContext } from 'node:vm';
import { renderToStaticMarkup } from 'react-dom/server';
import * as router from 'react-router-dom';
import { StaticRouter } from 'react-router-dom';
import { expect, it } from 'vitest';
import { build } from 'vite';
import * as frames from './DetectionFrame';
import * as catalog from '@/data/serviceOffers';
import * as pricing from '@/config/pricing';
import * as locale from '@/lib/locale.js';

it('renders service offers without lookbehind support after the Safari 14 transform', async () => {
  const module = { exports: {} };
  const imports = {
    react: React,
    'react-router-dom': router,
    './DetectionFrame': frames,
    '@/data/serviceOffers': catalog,
    '@/config/pricing': pricing,
    '@/lib/locale.js': locale,
  };
  const [result] = await build({
    configFile: false,
    logLevel: 'error',
    oxc: { jsx: { runtime: 'classic' } },
    build: {
      lib: { entry: 'src/components/Services.jsx', formats: ['cjs'] },
      target: 'safari14',
      write: false,
      rolldownOptions: { external: Object.keys(imports), output: { exports: 'named' } },
    },
  });
  runInNewContext(result.output[0].code, {
    module,
    exports: module.exports,
    require: (name) => imports[name],
    RegExp: function (pattern, flags) {
      if (String(pattern).includes('(?<=') || String(pattern).includes('(?<!')) {
        throw new SyntaxError('Runtime does not support RegExp lookbehind');
      }
      return new RegExp(pattern, flags);
    },
  });
  const html = renderToStaticMarkup(React.createElement(
    StaticRouter, null, React.createElement(module.exports.default),
  ));
  for (const service of catalog.serviceOffers) {
    expect(html).toContain(service.title);
    expect(html).toContain(`href="/services/${service.id}"`);
  }
});
