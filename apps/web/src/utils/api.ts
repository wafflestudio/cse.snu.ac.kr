import { notFound } from '@tanstack/react-router';
import ky, { HTTPError } from 'ky';
import { BASE_URL } from '@/constants/api';
import { forwardAuthHeaders } from './ssr';

/** 백엔드 API 클라이언트 단일 출처. 비-2xx는 HTTPError로 throw. */
export const api = ky.create({
  prefix: BASE_URL, // 절대 URL — SSR에서도 동작. 입력의 앞 슬래시는 경계에서 정규화됨.
  hooks: {
    beforeError: [
      ({ error }) => {
        if (!(error instanceof HTTPError)) return error;
        if (error.response.status === 404) throw notFound();
        // 화면을 그리는 조회(GET)에서 주소가 틀렸거나(SYS-04: 숫자 자리에 `file-0.png`·`7.md`) 비공개 글(SYS-11)이면
        // 404 로 답한다. HTTPError 는 SSR 에서 직렬화되지 않아 그대로 던지면 사용자에게 500 이 간다.
        if (error.request.method === 'GET') {
          const code = (error.data as { code?: string } | undefined)?.code;
          if (code === 'SYS-04') throw notFound();
          if (code === 'SYS-11') throw notFound({ data: { code } });
        }
        return error;
      },
    ],
    beforeRequest: [
      ({ request }) => {
        // SSR loader의 세션 쿠키를 백엔드로 전역 포워딩(클라는 빈 객체라 no-op)
        for (const [key, value] of Object.entries(forwardAuthHeaders())) {
          request.headers.set(key, value);
        }
      },
    ],
  },
});
