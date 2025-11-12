// Vite + Vitest + SvelteKit 설정 파일
// - Vite: 번들러/개발 서버
// - Vitest: 테스트 러너
// - SvelteKit: Svelte 앱 프레임워크
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vitest/config';
import { sveltekit } from '@sveltejs/kit/vite';

export default defineConfig({
	// 플러그인 등록: TailwindCSS 통합, SvelteKit 통합
	plugins: [tailwindcss(), sveltekit()],
	// Vitest 공통 설정
	test: {
		// 모든 테스트에서 expect 호출이 반드시 존재해야 함
		expect: { requireAssertions: true },
		// 멀티 프로젝트 구성: 브라우저용(client) / 노드용(server)
		projects: [
			{
				// 기본 Vite 설정을 확장
				extends: './vite.config.js',
				// 브라우저 환경 테스트(컴포넌트 등)
				test: {
					name: 'client',
					environment: 'browser',
					browser: {
						enabled: true, // 브라우저 테스트 활성화
						provider: 'playwright', // 실행 엔진
						instances: [{ browser: 'chromium' }] // 사용할 브라우저
					},
					// Svelte 컴포넌트 테스트 파일만 포함
					include: ['src/**/*.svelte.{test,spec}.{js,ts}'],
					// 서버 전용 코드 제외
					exclude: ['src/lib/server/**'],
					// 브라우저 테스트 전 초기화 스크립트
					setupFiles: ['./vitest-setup-client.js']
				}
			},
			{
				// 기본 Vite 설정을 확장
				extends: './vite.config.js',
				// Node 환경 테스트(서버 로직 등)
				test: {
					name: 'server',
					environment: 'node',
					// 모든 일반 JS/TS 테스트 포함
					include: ['src/**/*.{test,spec}.{js,ts}'],
					// Svelte 컴포넌트 테스트는 제외(클라이언트 프로젝트에서 처리)
					exclude: ['src/**/*.svelte.{test,spec}.{js,ts}']
				}
			}
		]
	}
});
