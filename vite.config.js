import path from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import caseStudyPublicationPlugin from './plugins/vite-plugin-case-study-publication.js';
import pricingHtmlPlugin from './plugins/vite-plugin-pricing-html.js';

export default defineConfig({
	plugins: [
		pricingHtmlPlugin(),
		caseStudyPublicationPlugin(),
		react(),
	],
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
			'@': path.resolve(__dirname, './src'),
			'@convex': path.resolve(__dirname, './convex/_generated'),
		},
	},
	build: {
		minify: 'terser',
		copyPublicDir: false,
	},
});
