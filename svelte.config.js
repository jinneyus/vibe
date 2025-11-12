// SvelteKit 배포 어댑터 설정
// - @sveltejs/adapter-vercel: Vercel에 최적화된 빌드 산출물을 생성
import adapter from '@sveltejs/adapter-vercel';

/** @type {import('@sveltejs/kit').Config} */
// kit.adapter: 빌드시 어떤 플랫폼용 산출물을 만들지 지정
const config = { kit: { adapter: adapter() } };

export default config;
