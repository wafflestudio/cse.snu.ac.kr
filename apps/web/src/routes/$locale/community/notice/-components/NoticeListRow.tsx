import { Link, useSearch } from '@tanstack/react-router';
import dayjs from 'dayjs';
import type { ReactNode } from 'react';
import { ROW_LINK, ROW_LINK_TARGET } from '@/components/ui/rowLink';
import 'dayjs/locale/ko';
import { Lock, Paperclip, Pin } from 'lucide-react';
import Checkbox from '@/components/ui/Checkbox';
import { useLanguage } from '@/hooks/useLanguage';
import type { NoticePreview } from '@/types/api';

interface NoticeListRowProps {
  post: NoticePreview;
  isEditMode?: boolean;
  isSelected?: boolean;
  onToggleSelect?: () => void;
}

export default function NoticeListRow({
  post,
  isEditMode = false,
  isSelected = false,
  onToggleSelect,
}: NoticeListRowProps) {
  const search = useSearch({ strict: false });
  const { t, locale } = useLanguage({ 조회수: 'Views' });

  return (
    // 편집 중이 아니면 행 전체가 제목 링크의 누르는 영역이다(링크는 제목 하나, 영역만 넓힌다 — /design-system/list).
    <li
      className={`${ROW_LINK} flex flex-col gap-2 px-6 py-6 type-ui sm:col-span-full sm:grid sm:h-11 sm:grid-cols-subgrid sm:items-center sm:gap-0 sm:px-0 sm:py-0 ${
        post.isPinned && 'font-bold'
      } ${!isEditMode && (post.isPrivate ? 'bg-neutral-200' : 'odd:bg-neutral-50 hover:bg-neutral-100')} ${
        isSelected && 'bg-neutral-100'
      }`}
    >
      {isEditMode && (
        <span className="hidden justify-center px-3 sm:flex">
          <Checkbox checked={isSelected} onChange={() => onToggleSelect?.()} />
        </span>
      )}

      <span
        className={`${
          !(post.isPrivate || post.isPinned) && 'hidden'
        } justify-center sm:flex sm:px-3`}
      >
        {post.isPrivate ? (
          <Lock className="text-neutral-500" />
        ) : (
          post.isPinned && (
            <Pin className="text-main-orange" fill="currentColor" />
          )
        )}
      </span>

      <TitleCell
        title={post.title}
        hasAttachment={post.hasAttachment}
        id={post.id}
        isPinned={post.isPinned}
        pageNum={search.pageNum ? String(search.pageNum) : null}
        keyword={search.keyword}
        isEditMode={isEditMode}
      />

      <div className="flex gap-3 sm:contents">
        <span className="sm:pl-8 sm:pr-6">
          {dayjs(post.createdAt).locale(locale).format('YYYY/M/DD')}
        </span>

        {/* 조회 때마다 늘어 정규화가 안 된다 — E2E 가 마스킹하는 지점. */}
        <span data-testid="view-count" className="sm:pr-8">
          {/* 데스크톱은 열 머리글이 '조회'를 말해준다. */}
          <span className="sm:hidden">{t('조회수')} </span>
          {post.viewCount.toLocaleString()}
        </span>
      </div>
    </li>
  );
}

interface TitleCellProps {
  title: string;
  hasAttachment: boolean;
  id: number;
  isPinned: boolean;
  pageNum: string | null;
  keyword?: string;
  isEditMode: boolean;
}

function TitleCell({
  title,
  hasAttachment,
  id,
  isPinned,
  pageNum,
  keyword,
  isEditMode,
}: TitleCellProps) {
  const { localizedPath } = useLanguage({});
  const detailPath = pageNum
    ? localizedPath(`/community/notice/${id}?pageNum=${pageNum}`)
    : localizedPath(`/community/notice/${id}`);

  const Wrapper = isEditMode ? 'span' : Link;

  return (
    <Wrapper
      to={detailPath}
      className={`flex min-w-0 items-center gap-1 type-item sm:type-ui sm:pl-3 ${isEditMode ? '' : ROW_LINK_TARGET}`}
    >
      <span
        className={`${
          isPinned && 'font-bold text-main-orange sm:text-neutral-950'
        } overflow-hidden text-ellipsis type-item tracking-wide group-hover:text-main-orange-dark sm:type-ui sm:whitespace-nowrap`}
      >
        {highlight(title, keyword)}
      </span>
      {hasAttachment && <Paperclip className="shrink-0 text-neutral-500" />}
    </Wrapper>
  );
}

/**
 * 검색어 낱말을 제목에서 굵게. 공지 검색은 제목으로만 찾으니 걸린 이유가 제목에 있다.
 * 검색은 형태소로 하므로 글자 그대로 없으면(활용형 등) 굵게 할 곳이 없을 수 있다. 그때는 그대로 둔다.
 */
function highlight(title: string, keyword?: string): ReactNode {
  const words = keyword?.trim().split(/\s+/).filter(Boolean) ?? [];
  if (words.length === 0) return title;
  const escaped = words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const parts = title.split(new RegExp(`(${escaped.join('|')})`, 'gi'));
  return parts.map((part, i) =>
    i % 2 === 1 ? (
      <strong key={i} className="font-bold">
        {part}
      </strong>
    ) : (
      part
    ),
  );
}
