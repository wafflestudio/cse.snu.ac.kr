import { useLocation, useNavigate } from '@tanstack/react-router';
import Header from '@/components/layout/Header';
import ErrorState from '@/components/ui/ErrorState';
import { useLanguage } from '@/hooks/useLanguage';

/**
 * 404 화면. `__root`와 `$locale` 두 라우트의 notFoundComponent가 공유한다.
 *
 * HTTP 404 상태는 **TanStack Start가 붙인다** — 여기서 setResponseStatus를 부르지 않는다.
 * 프레임워크 동작에 기대는 셈이므로 `tests/security.spec.ts`가 상태 코드를 직접 지킨다.
 *
 * `<title>`·`noindex`가 없으면 제목 없는 문서가 탭·검색결과에 URL로 노출되고, robots.txt가
 * 크롤링을 허용하므로 크롤러가 soft 404로 색인한다.
 *
 * 비공개 글(백엔드 SYS-11)도 여기로 온다(`utils/api.ts` 가 `notFound({ data: { code } })` 로 던진다).
 * 있는 글을 없다고 하지 않도록 문구만 바꾼다. 상태는 404 그대로 — 남에게 글의 존재를 알릴 이유가 없다.
 */
export default function NotFound({ data }: { data?: unknown }) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { localizedPath, t } = useLanguage({
    '페이지를 찾을 수 없습니다': 'Page not found',
    '메인으로 이동': 'Go to home',
    '비공개 글입니다': 'This post is private',
    '교직원만 볼 수 있습니다. 로그인해 주세요.':
      'Only staff can see it. Please sign in.',
  });
  const isPrivate = (data as { code?: string } | undefined)?.code === 'SYS-11';
  const title = isPrivate
    ? t('비공개 글입니다')
    : t('페이지를 찾을 수 없습니다');

  return (
    <>
      <title>{title}</title>
      <meta name="robots" content="noindex" />
      <Header />
      <ErrorState
        code="404"
        title={title}
        detail={
          isPrivate ? t('교직원만 볼 수 있습니다. 로그인해 주세요.') : pathname
        }
        actions={[
          {
            label: t('메인으로 이동'),
            variant: 'primary',
            onClick: () => navigate({ to: localizedPath('/') }),
          },
        ]}
      />
    </>
  );
}
