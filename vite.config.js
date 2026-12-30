import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import caseStudyPublicationPlugin from './plugins/vite-plugin-case-study-publication.js';
import pricingHtmlPlugin from './plugins/vite-plugin-pricing-html.js';

const publication = caseStudyPublicationPlugin();

export default defineConfig({
	plugins: [
		pricingHtmlPlugin(),
		publication,
		react(),
		tailwindcss(),
	],
	optimizeDeps: {
		// Avoid a dev-server reload when consent first enables lazy telemetry.
		include: ['@sentry/react'],
		// Rolldown's separate dependency scan must also see only public stories.
		rolldownOptions: {
			plugins: [{ name: publication.name, load: publication.load }],
		},
	},
	server: {
		host: '127.0.0.1',
		cors: {
			origin: /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/,
		},
		headers: {
			'Cross-Origin-Embedder-Policy': 'credentialless',
		},
		allowedHosts: ['localhost', '127.0.0.1', '::1'],
	},
	resolve: {
		extensions: ['.jsx', '.js', '.tsx', '.ts', '.json', ],
		alias: {
			'@': path.resolve(import.meta.dirname, './src'),
			'@convex': path.resolve(import.meta.dirname, './convex/_generated'),
		},
	},
	build: {
		minify: 'terser',
		copyPublicDir: false,
	},
});
