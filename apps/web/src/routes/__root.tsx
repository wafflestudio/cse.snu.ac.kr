import {
  createRootRoute,
  HeadContent,
  Outlet,
  redirect,
  Scripts,
} from '@tanstack/react-router';
import clsx from 'clsx';
import { useEffect } from 'react';
import '@/app.css';
import '@/components/ui/sonner/styles.css';
import Footer from '@/components/layout/Footer';
import LNB from '@/components/layout/LeftNav';
import MobileNav from '@/components/layout/MobileNav';
import NotFound from '@/components/layout/NotFound';
import RootErrorBoundary from '@/components/layout/RootErrorBoundary';
import { TOAST_ICONS, Toaster } from '@/components/ui/sonner';
import { useLanguage } from '@/hooks/useLanguage';
import useIsMobile from '@/hooks/useResponsive';
import { type Role, useStore } from '@/store';
import { fetchSessionRoles } from '@/utils/auth';
import { detectLangFromHeaders } from '@/utils/lang';
import { getSiteOrigin, isStatsEnabled, readLangHeaders } from '@/utils/ssr';

// 로케일 프리픽스를 부여하지 않는 최상위(비로케일) 라우트. 정적 에셋은 SSR 전에 서빙돼 여기 도달 안 함.
const NON_LOCALE_SEGMENTS = new Set([
  'admin',
  'design-system',
  '.internal',
  'img',
  'sitemap.xml',
  'sitemap',
  'assets',
]);

export const Route = createRootRoute({
  beforeLoad: ({ location }) => {
    const pathname = location.pathname;
    const search = location.searchStr ?? '';
    const firstSeg = pathname.split('/')[1] ?? '';

    // 이미 로케일 프리픽스가 있으면 통과($locale route가 검증·렌더).
    if (firstSeg === 'ko' || firstSeg === 'en') return;
    // 비로케일 최상위 라우트는 프리픽스 부여 대상이 아님.
    if (NON_LOCALE_SEGMENTS.has(firstSeg)) return;

    // 프리픽스 없는 bare 경로 → /{lang} 부여(로케일-프리픽스 불변식을 서버·클라 양쪽에서 보장).
    // - 서버: 쿠키/Accept-Language로 감지(사용자별로 갈리므로 캐시 금지, 302).
    // - 클라 네비: readLangHeaders=null → 네비 전 현재 URL의 로케일을 유지. 대부분의 링크는
    //   localizedPath로 이미 프리픽스되지만, bare로 새는 navigate(예: mutation 후 상세 이동)도
    //   여기서 일관되게 보정된다(개별 호출부 땜질 대신 라우터 차원 보장).
    const langHeaders = readLangHeaders();
    const lang = langHeaders
      ? detectLangFromHeaders(langHeaders)
      : typeof window !== 'undefined' &&
          window.location.pathname.startsWith('/en')
        ? 'en'
        : 'ko';

    // OAuth 콜백은 로케일 홈으로.
    if (pathname === '/login/success') {
      throw redirect({ href: `/${lang}` });
    }
    // 옛 주소(`/lab/시각-및-학습-연구실`)처럼 경로에 한글·공백이 있으면 그대로 Location 헤더에 넣을 수 없어
    // 리다이렉트가 500 이 된다. ASCII 밖 글자만 퍼센트 인코딩한다(이미 인코딩된 %XX 는 그대로 둔다).
    const base = (pathname === '/' ? '' : pathname).replace(
      /[^\x21-\x7e]/gu,
      (c) => encodeURIComponent(c),
    );
    throw redirect({ href: `/${lang}${base}${search}` });
  },
  // my-role: 세션 역할(전 라우트 공통). 세션 내 안정적이라 staleTime으로 네비게이션마다 재요청 방지.
  loader: async (): Promise<{
    roles: Role[];
    origin: string;
    statsEnabled: boolean;
  }> => ({
    roles: await fetchSessionRoles(),
    origin: getSiteOrigin(),
    // 조회 통계(GoatCounter)는 /stats 가 있는 배포 환경에서만. 없으면 404 콘솔 에러만 난다.
    statsEnabled: isStatsEnabled(),
  }),
  staleTime: 5 * 60_000,
  head: ({ loaderData }) => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
    ],
    scripts: loaderData?.statsEnabled
      ? [
          {
            src: '/stats/count.js',
            async: true,
            'data-goatcounter': '/stats/count',
            // 자동 카운트(no_onload)는 끄고 첫 로드·클라 네비 모두 router.tsx 가 센다.
            'data-goatcounter-settings': '{"no_onload":true}',
          },
        ]
      : [],
    links: [{ rel: 'icon', href: '/favicon.ico' }],
  }),
  component: RootDocument,
  notFoundComponent: NotFound,
  errorComponent: RootErrorBoundary,
});

function RootDocument() {
  const { roles, origin } = Route.useLoaderData();
  useEffect(() => {
    useStore.setState({ roles: roles ?? [] });
  }, [roles]);

  const { locale, pathWithoutLocale } = useLanguage();
  const altPath = pathWithoutLocale === '/' ? '' : pathWithoutLocale;
  const isMain = pathWithoutLocale === '/';
  const paddingLeft = isMain ? 'sm:pl-[11rem]' : 'sm:pl-[6.25rem]';

  const isMobile = useIsMobile();
  const isOpen = useStore((s) => s.navbarState.type !== 'closed');
  const isScrollBlocked = isMobile && isOpen;

  return (
    <html lang={locale}>
      <head>
        <HeadContent />
        {/* 로케일 대체 링크(SEO). 모든 페이지가 ko/en 프리픽스로 대칭, x-default=ko. */}
        <link rel="alternate" hrefLang="ko" href={`${origin}/ko${altPath}`} />
        <link rel="alternate" hrefLang="en" href={`${origin}/en${altPath}`} />
        <link
          rel="alternate"
          hrefLang="x-default"
          href={`${origin}/ko${altPath}`}
        />
      </head>
      <body className="font-normal text-neutral-950">
        <LNB />
        <MobileNav />
        <main
          className={clsx(
            'relative flex min-h-full min-w-full flex-col',
            paddingLeft,
            isScrollBlocked ? 'overflow-hidden h-full' : '',
          )}
        >
          {/* 사이트의 어두운 바탕. body 에 칠하면 문서 바탕이 어두워져 스크롤 막대가 흰 본문 위에서 안 보인다(app.css).
              문서 길이만큼 깔리도록 main 에 붙이고(고정 층은 전체 페이지 캡처에서 첫 화면만 덮는다), 메인 배경 무늬(-z-50)보다 뒤에 둔다. */}
          <div aria-hidden className="absolute inset-0 -z-60 bg-neutral-900" />
          <Outlet />
          <Footer />
          <Toaster icons={TOAST_ICONS} />
        </main>
        <Scripts />
      </body>
    </html>
  );
}
