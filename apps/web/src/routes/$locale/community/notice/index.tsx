import { createFileRoute, redirect } from '@tanstack/react-router';
import clsx from 'clsx';
import { useState } from 'react';
import LoginVisible from '@/components/feature/auth/LoginVisible';
import SearchBox from '@/components/feature/SearchBox';
import PageLayout from '@/components/layout/PageLayout';
import EmptyState from '@/components/ui/EmptyState';
import Pagination from '@/components/ui/Pagination';
import { useLanguage } from '@/hooks/useLanguage';
import { useSetToggle } from '@/hooks/useSetToggle';
import { useCommunitySubNav } from '@/hooks/useSubNav';
import type { NoticePreviewList } from '@/types/api';
import { api } from '@/utils/api';
import {
  pageNumParam,
  stringArrayParam,
  stringParam,
} from '@/utils/searchSchema';
import AdminFeatures from './-components/AdminFeatures';
import NoticeListRow from './-components/NoticeListRow';
import { JOB_NOTICE_TAG, NOTICE_FILTER_TAGS, NOTICE_TAGS } from './-constants';

const POST_LIMIT = 20;

interface NoticeSearch {
  pageNum?: number;
  keyword?: string;
  tag?: string[];
}

const META = {
  ko: {
    title: '공지사항',
    description:
      '서울대학교 컴퓨터공학부의 공지사항을 확인하세요. 학사, 장학, 채용, 행사 등 학부의 주요 소식과 공지를 제공합니다.',
  },
  en: {
    title: 'Notice',
    description:
      'Check the notices from the Department of Computer Science and Engineering at Seoul National University. Find academic, scholarship, recruitment, and event announcements.',
  },
};

function NoticePage() {
  const data = Route.useLoaderData();

  const { pageNum = 1 } = Route.useSearch();
  const { t, locale } = useLanguage({
    제목: 'Title',
    조회수: 'Views',
    날짜: 'Date',
    '검색 결과가 존재하지 않습니다.': 'No search results found.',
  });
  const subNav = useCommunitySubNav();
  const meta = META[locale];

  const [isEditMode, setIsEditMode] = useState(false);
  const {
    selected: selectedIds,
    toggle: toggleSelection,
    clear,
  } = useSetToggle<number>();

  const toggleEditMode = () => {
    setIsEditMode((prev) => !prev);
    clear();
  };

  const totalPages = Math.ceil(data.total / POST_LIMIT);

  return (
    <PageLayout
      title={t('공지사항')}
      subNav={subNav}
      pageTitle={meta.title}
      pageDescription={meta.description}
    >
      <SearchBox tags={NOTICE_FILTER_TAGS} disabled={isEditMode} />

      {data.searchList.length === 0 ? (
        <div className="mt-8 mb-8">
          <EmptyState>{t('검색 결과가 존재하지 않습니다.')}</EmptyState>
        </div>
      ) : (
        // 칸 틀은 목록에 한 번만 적고 머리 행·행이 같이 쓴다(subgrid) — 칸 폭을 적지 않는다.
        <div
          className={clsx(
            'mb-8 mt-8 border-y border-neutral-200 sm:grid',
            isEditMode
              ? 'sm:grid-cols-[auto_auto_minmax(0,1fr)_auto_auto]'
              : 'sm:grid-cols-[auto_minmax(0,1fr)_auto_auto]',
          )}
        >
          <h5 className="hidden h-11 items-center whitespace-nowrap border-b border-neutral-200 type-label text-neutral-950 sm:col-span-full sm:grid sm:grid-cols-subgrid">
            {isEditMode && <span />}
            <span />
            <span className="pl-3">{t('제목')}</span>
            <span className="pl-8 pr-6">{t('날짜')}</span>
            <span className="pr-8">{t('조회수')}</span>
          </h5>
          <ul
            className={clsx(
              'sm:col-span-full sm:grid sm:grid-cols-subgrid',
              isEditMode && 'divide-y divide-dashed divide-neutral-200',
            )}
          >
            {data.searchList.map((post) => (
              <NoticeListRow
                key={post.id}
                post={post}
                isEditMode={isEditMode}
                isSelected={selectedIds.has(post.id)}
                onToggleSelect={() => toggleSelection(post.id)}
              />
            ))}
          </ul>
        </div>
      )}

      <Pagination
        page={pageNum}
        totalPages={totalPages}
        disabled={isEditMode}
      />

      <LoginVisible allow="ROLE_STAFF">
        <AdminFeatures
          selectedIds={selectedIds}
          isEditMode={isEditMode}
          toggleEditMode={toggleEditMode}
        />
      </LoginVisible>
    </PageLayout>
  );
}

export const Route = createFileRoute('/$locale/community/notice/')({
  validateSearch: (search: Record<string, unknown>): NoticeSearch => ({
    pageNum: pageNumParam(search.pageNum),
    keyword: stringParam(search.keyword),
    // 모르는 태그를 백엔드에 넘기면 404라 목록이 통째로 깨진다(이름이 바뀐 옛 링크·손으로 고친 URL).
    tag: stringArrayParam(search.tag)?.filter((t) =>
      (NOTICE_TAGS as readonly string[]).includes(t),
    ),
  }),
  // 채용 공지는 채용정보 페이지로 옮겼다. 옛 '채용정보' 태그 링크는 그리로 보낸다.
  beforeLoad: ({ params, search }) => {
    if (search.tag?.includes(JOB_NOTICE_TAG)) {
      throw redirect({
        to: '/$locale/community/jobs',
        params,
        search: { keyword: search.keyword },
      });
    }
  },
  // loader가 실제로 쓰는 것만 선언한다(전체를 넘기면 무관한 파라미터 변경에도 재실행).
  loaderDeps: ({ search }) => search,
  loader: ({ params, deps }) => {
    const locale = params.locale === 'en' ? 'en' : 'ko';
    return api
      .get('v2/notice', {
        searchParams: [
          ['pageNum', String(deps.pageNum ?? 1)],
          ['language', locale],
          ...(deps.keyword ? [['keyword', deps.keyword]] : []),
          ...(deps.tag ?? []).map((t) => ['tag', t]),
          // 회사 공지가 많아 학사 공지가 묻힌다(행정실 요청 2026-10-21). 검색에서도 뺀다.
          ['excludeTag', JOB_NOTICE_TAG],
        ] as [string, string][],
      })
      .json<NoticePreviewList>();
  },
  component: NoticePage,
});
