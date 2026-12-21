import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import ky from 'ky';
import sharp from 'sharp';
import { isImageProxyHost } from '@/utils/imageUrl';

/**
 * 이미지 최적화 프록시(`/img?url=...&q=...&w=...`)의 코어 로직.
 *
 * `src/routes/img.ts`(TanStack Start server route)가 호출한다. 요청 URL을 만드는 클라이언트
 * 측 짝은 `utils/imageUrl.ts`(<Image>가 사용). dev 여부는 호출부가
 * `import.meta.env.DEV`로 주입(캐시 경로·허용 도메인·prod fallback 분기).
 *
 * 참고: 현재 시스템에서 이미지 최적화(리사이즈·AVIF·디스크 캐시)는 여기 한 곳뿐이다.
 * 백엔드는 원본만 정적 서빙. 장기적으론 백엔드/CDN(imgproxy 등)으로 이관 검토(STORYBOOK 밖).
 */

const getCacheDir = (dev: boolean) =>
  dev
    ? path.join(process.cwd(), '.cache', 'images')
    : '/frontend-data/img-optimized';

/**
 * 개발 모드에서 이미지가 prod 환경에 있을 경우를 대비해 호스트를 prod로 변경
 */
function replaceHostWithProd(url: string): string {
  try {
    const parsedUrl = new URL(url);
    parsedUrl.hostname = 'cse.snu.ac.kr';
    parsedUrl.protocol = 'https:';
    return parsedUrl.toString();
  } catch {
    return url;
  }
}

function throwIfInvalidRequest(
  imageUrl: string | null,
  quality: number,
): imageUrl is string {
  if (!imageUrl) {
    // TODO: prerender에서 에러를 방지하기 위한 hack
    throw new Response('Missing URL parameter', { status: 200 });
  }
  if (quality < 1 || quality > 100) {
    throw new Response('Quality must be between 1 and 100', { status: 200 });
  }
  return true;
}

function validateDomain(imageUrl: string, dev: boolean): URL {
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(imageUrl);
  } catch {
    throw new Response('Invalid URL', { status: 400 });
  }

  if (!isImageProxyHost(parsedUrl.hostname, dev)) {
    throw new Response('Domain not allowed', { status: 403 });
  }
  // 호스트만 보면 같은 서버의 다른 포트(백엔드 8080 등)를 읽을 수 있다(SSRF). 운영은 기본 포트만.
  // 옛 본문엔 http:// 주소가 남아 있어 스킴은 둘 다 받는다(80 은 Caddy 가 https 로 넘긴다).
  if (!dev && parsedUrl.port !== '') {
    throw new Response('URL not allowed', { status: 403 });
  }

  return parsedUrl;
}

function getCachePath(
  cacheDir: string,
  imageUrl: string,
  quality: number,
  width?: number,
): string {
  const hash = crypto.createHash('sha256').update(imageUrl).digest('hex');
  const cacheKey = width
    ? `${hash}-w${width}-q${quality}.avif`
    : `${hash}-q${quality}.avif`;
  return path.join(cacheDir, cacheKey);
}

async function getCachedImage(cachePath: string): Promise<Response | null> {
  try {
    const cached = await fs.readFile(cachePath);
    return new Response(new Uint8Array(cached), {
      headers: {
        'Content-Type': 'image/avif',
        'Cache-Control': 'public, max-age=31536000, immutable',
        'X-Image-Optimized': 'true',
        'X-Cache': 'HIT',
      },
    });
  } catch {
    return null;
  }
}

/**
 * 이미지를 fetch (dev 모드에서 404 시 prod로 fallback)
 */
async function fetchImageWithProdFallback(
  imageUrl: string,
  dev: boolean,
): Promise<Response> {
  let imageResponse: Response;
  let actualImageUrl = imageUrl;

  try {
    // api 인스턴스가 아닌 기본 ky — 백엔드 API가 아니라 임의 이미지 URL(화이트리스트 검증
    // 완료)을 가져오는 자리라 prefix·쿠키 포워딩·404→notFound 정책이 모두 부적합하다.
    imageResponse = await ky.get(imageUrl, { throwHttpErrors: false });

    // dev 모드에서 404 발생 시 prod 환경으로 fallback
    if (dev && imageResponse.status === 404) {
      actualImageUrl = replaceHostWithProd(imageUrl);
      imageResponse = await ky.get(actualImageUrl, { throwHttpErrors: false });
    }
  } catch {
    throw new Response(`Failed to fetch image: ${imageUrl}`, { status: 502 });
  }

  if (!imageResponse.ok) {
    // 원본이 없거나(4xx) 막힌 것은 우리 쪽 고장(502)이 아니다 — 없는 이미지는 404 로 답한다.
    // 502 는 원본 서버가 5xx 를 낼 때만. 옛 본문엔 사라진 파일 주소가 많아 502 가 경보를 울리던 원인이었다.
    throw new Response(`Failed to fetch image: ${actualImageUrl}`, {
      status: imageResponse.status < 500 ? 404 : 502,
    });
  }

  return imageResponse;
}

async function convertToAvif(
  buffer: Buffer,
  quality: number,
  width?: number,
): Promise<Buffer> {
  let pipeline = sharp(buffer);

  if (width) {
    pipeline = pipeline.resize(width, null, {
      fit: 'inside',
      withoutEnlargement: true,
    });
  }

  return await pipeline
    .avif({ quality, chromaSubsampling: '4:2:0' })
    .toBuffer();
}

function saveToCache(
  cacheDir: string,
  cachePath: string,
  buffer: Buffer,
): void {
  fs.mkdir(cacheDir, { recursive: true })
    .then(() => fs.writeFile(cachePath, buffer))
    .catch((error) => console.error('Failed to cache image:', error));
}

export async function handleImg(
  request: Request,
  dev = false,
): Promise<Response> {
  const url = new URL(request.url);
  const imageUrlParam = url.searchParams.get('url');
  const quality = parseInt(url.searchParams.get('q') || '80', 10);
  const widthParam = url.searchParams.get('w');
  const width = widthParam ? parseInt(widthParam, 10) : undefined;

  if (!throwIfInvalidRequest(imageUrlParam, quality)) {
    return new Response(null, { status: 500 }); // unreachable
  }

  if (width !== undefined && (width < 1 || width > 5000)) {
    throw new Response('Width must be between 1 and 5000', { status: 400 });
  }

  const imageUrl = imageUrlParam;
  validateDomain(imageUrl, dev);

  // SVG/GIF는 최적화 스킵
  if (imageUrl.endsWith('.svg') || imageUrl.endsWith('.gif')) {
    const passthrough = await fetchImageWithProdFallback(imageUrl, dev);
    // 확장자는 쿼리로 꾸밀 수 있다 — 이미지가 아닌 응답은 돌려주지 않는다.
    if (!passthrough.headers.get('content-type')?.startsWith('image/')) {
      throw new Response('Not an image', { status: 415 });
    }
    return passthrough;
  }

  const cacheDir = getCacheDir(dev);
  const cachePath = getCachePath(cacheDir, imageUrl, quality, width);

  // 캐시 히트 체크
  const cached = await getCachedImage(cachePath);
  if (cached) return cached;

  // 원본 이미지 fetch
  const imageResponse = await fetchImageWithProdFallback(imageUrl, dev);

  // 이미 AVIF면 스킵
  const contentType = imageResponse.headers.get('content-type');
  if (contentType === 'image/avif') return imageResponse;

  // Sharp로 AVIF 변환
  const arrayBuffer = await imageResponse.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);

  try {
    const optimizedBuffer = await convertToAvif(buffer, quality, width);
    saveToCache(cacheDir, cachePath, optimizedBuffer);

    return new Response(new Uint8Array(optimizedBuffer), {
      headers: {
        'Content-Type': 'image/avif',
        'Cache-Control': 'public, max-age=31536000, immutable',
        'X-Image-Optimized': 'true',
        'X-Cache': 'MISS',
      },
    });
  } catch (error) {
    console.error('Image optimization failed:', error);
    // 최적화 실패 시 원본 반환 — 단, 이미지일 때만(내부 응답을 그대로 흘리지 않게).
    if (!contentType?.startsWith('image/')) {
      throw new Response('Not an image', { status: 415 });
    }
    return new Response(new Uint8Array(buffer), {
      headers: {
        'Content-Type': contentType || 'image/jpeg',
        'Cache-Control': 'public, max-age=31536000, immutable',
      },
    });
  }
}
