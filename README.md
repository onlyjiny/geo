# GEO Admin (데모)

AI 검색·답변 엔진(ChatGPT, Google AI Overviews·AI Mode, Gemini, Perplexity, Claude, Copilot, 네이버 AI)이 **한국투자증권**을 얼마나 언급·인용·추천하는지 수집하고 점수로 보여 주는 내부 관리자 사이트의 데모입니다.

- 요구사항: [docs/01_functional_requirements.md](docs/01_functional_requirements.md)
- 운영 환경(정식): [docs/02_implementation_environment.md](docs/02_implementation_environment.md)
- 데모 비용·호스팅: [docs/03_demo_hosting_and_cost.md](docs/03_demo_hosting_and_cost.md)

## 구성

```
web/       관리자 화면 (Next.js) ─ Vercel 무료 플랜
worker/    수집 → 분석 → 점수 계산 (Python, uv) ─ GitHub Actions
db/        PostgreSQL 스키마·초기 데이터 ─ Neon 무료 플랜
.github/   collect.yml (주 1회 정기 + 수동 실행), audit.yml (사이트 진단: 주 1회 + 수동), ci.yml
```

```
[관리자 화면] ──"지금 수집 실행"──▶ runs 테이블에 대기 등록 ─▶ GitHub Actions(collect.yml) 실행
      ▲                                                          │
      └──────────── 결과·진행 상태 조회 ◀── Neon PostgreSQL ◀────┘ 엔진 수집 → Claude 분석 → 점수
```

### 데모에 들어 있는 기능
| 화면 | 내용 |
|---|---|
| 대시보드 | 기간(최근 회차/7·30·90일)·엔진·채널·상품 필터, GEO Score·등급·신뢰도, 언급률·인용률·SOV와 이전 기간 대비 증감, 점수 구성, 공식 수집 추이, 기회 프롬프트 상위 5개, 엔진별 표, 경쟁사 SOV, 지금 수집 실행 |
| 프롬프트 | 핵심/탐색 세트, 상품군·질문 유형 필터, 프롬프트 × 엔진 언급률 표. 상품군 10개·유형 6개 중에서 고르고(`web/lib/taxonomy.ts`), 자사 이름이 들어간 문장은 자동으로 '브랜드 직접 질의' |
| 프롬프트 상세 | 엔진 × 수집 회차 매트릭스(최근 8회), 엔진·채널 탭, 샘플 비교표, 원문 안 자사·경쟁사·자사 상품·링크·위험 근거 강조, 인용 도메인 표시, 이 프롬프트만 수집 |
| 분석 결과 › GEO 점수 | 영역별 점수·가중치·기여·산식과 입력값, 직전 기간 대비 변화, 변동 원인 Top 5(엔진·상품별 영향 추정), 신뢰도(응답 30건 미만·실패 20% 초과 시 낮음) |
| 분석 결과 › 기회 프롬프트 | 경쟁사만 언급되는 프롬프트(경쟁사만 나온 엔진 표시), 언급되지만 자사 도메인이 인용되지 않는 프롬프트 |
| 분석 결과 › 경쟁 분석 | 대시보드와 같은 필터. 자사 SOV·순위·1위와 격차·먼저 언급 비율 KPI, SOV 리더보드(위치 가중·언급·인용 기준 전환, 이전 기간 대비 변화와 순위 이동, 언급률·평균 순위·인용 답변·긍정 감성), 주요 변화(1위 교체, 상품별 자사 SOV·순위 변화, 새로 등장한 경쟁사, 엔진별 자사 인용 변화), 상품 × 브랜드 SOV 히트맵, 엔진별 첫 언급 브랜드, 브랜드·히트맵 칸을 누르면 언급된 프롬프트(언급 횟수·1순위·평균 순위·자사 동반 여부) |
| 분석 결과 › 인용 소스 | 인용 도메인 순위, 소스 유형 분포(자사·경쟁사·언론·커뮤니티·위키·영상·공공·금융 포털), 외부 권위 갭, 자사 페이지별 인용 (대시보드와 같은 필터) |
| 분석 결과 › 사이트 진단 | 자사 사이트를 AI 크롤러 입장에서 규칙으로 점검(LLM·비용 없음): robots.txt의 AI 크롤러 허용, AI 크롤러 이름으로 실제 접속, JS 없이 보이는 본문, title·description·canonical·lang, noindex, llms.txt, 사이트맵, Schema.org 구조화 데이터. 홈·AI가 인용한 자사 페이지·사이트맵에서 최대 30쪽. 개선 과제(심각도·준비도 영향), 크롤러별 상태, 페이지별 결과, 이력 |
| 수집 실행·이력 | 수동 실행(범위·예상 비용·월 한도 확인), 진행률·엔진별 진행·취소, 이력(유형·공식/참고·실행자), 감사 로그 |
| 설정 › 브랜드 엔터티 | 공식 브랜드명(국문·영문)·별칭·오타 변형·상품명·도메인 편집, 예문으로 매칭 시험 |
| 설정 › 경쟁사 | 경쟁사 추가·편집·삭제, 추적 켜기/끄기, 최근 공식 수집의 언급률·SOV |
| 설정 › AI 엔진·채널 | 엔진 추가(엔진 + API/웹 화면 선택, 모델·샘플 수·단가), 사용 켜기/끄기, 수집 때 기록된 모델 버전 |
| 설정 › 수집 스케줄 | 핵심·탐색 세트 주기(매일/매주/격주/매월·요일·시각), 샘플 수·동시 실행·재시도, 다음 실행 예정, 수동 실행, 최근 이력 |
| 설정 › 사용량 | 이번 달 응답 수·비용·소요 시간·저장 용량, 엔진별 수집량, 월 한도(80% 경고), 월별 추이 |
| 수집 실행·이력 › 실패 원인 | 최근 수집의 실패를 이유별로 묶어 표시하고 조치 방법 안내 |
| 설정 › API 키·수집 설정 | 모든 키를 한 표에서 관리(API 수집·웹 화면 수집 업체·GitHub, 암호화 저장), 웹 화면 수집 업체 선택과 지원 화면·단가 비교, 목업/실제 수집 전환 |
| 설정 › 사용자 관리 | 슈퍼 어드민만: 계정 만들기(임시 비밀번호), 이름·권한·사용 여부 변경, 비밀번호 초기화(잠금 해제). 권한: 슈퍼 어드민(전체) · 수집 실행자(수집 실행·취소, 프롬프트 관리, 브랜드·경쟁사 추가·편집) · 일반 사용자(보기만) |
| 로그인·비밀번호 변경 | 아이디·비밀번호 로그인(5회 실패 시 10분 잠금, 세션 7일), 임시 비밀번호는 첫 로그인 때 변경 강제, 왼쪽 아래에서 본인 비밀번호 변경·로그아웃 |

브랜드 엔터티의 모든 표기(국문·영문·별칭·변형)가 답변 속 언급 매칭에 쓰이고, 상품명은 자사가 언급된 답변에서 함께 나온 상품으로 기록됩니다. 한 표기는 한 브랜드에만 둘 수 있습니다. 바꾼 값은 다음 수집부터 적용되고 지난 답변은 다시 분석하지 않습니다.

GEO Score는 요구사항 §4.10의 가중치를 쓰고, API와 화면 답변을 모두 같은 비중으로 반영합니다. 엔진 커버리지는 API와 화면을 한 엔진으로 셉니다. **브랜드 직접 질의**(자사 이름이 들어간 질문)는 자사가 당연히 언급되므로 가시성·인용·경쟁력과 SOV에서 빼고 인식(감성·위험 표현)에만 넣으며, GEO 점수 화면에 별도 지표로 보여 줍니다. **AI 준비도(20점)**는 수집 결과를 채점할 때의 최신 사이트 진단 점수를 쓰고, 진단 결과가 없던 수집은 준비도를 빼고 나머지 80점을 100점으로 환산합니다. 준비도는 지금은 기술 접근성(30%)과 구조화 데이터(15%)만으로 계산합니다(콘텐츠 적합성·신뢰 신호는 LLM 평가가 필요해 다음 단계). 핵심 세트 전체를 공식 실행한 결과만 점수·추이에 들어가고, 일부만 실행한 것은 '참고 실행'으로 저장됩니다.

### 엔진별 수집 경로
| 코드 | 엔진 | 경로 | 필요한 값 |
|---|---|---|---|
| *_web | 웹 화면 (ChatGPT, Gemini, Perplexity, Google AI Overviews·AI Mode, Copilot, 네이버 AI 브리핑·AI 모드) | 관리자가 고른 **화면 수집 업체** (아래 표) | 고른 업체의 키 |
| chatgpt_api | ChatGPT API | OpenAI Responses API + 웹 검색 | OPENAI_API_KEY |
| gemini_api | Gemini API | Gemini API + Google 검색 그라운딩 | GEMINI_API_KEY |
| perplexity_api | Perplexity | Sonar API | PERPLEXITY_API_KEY |
| claude_api | Claude | Messages API + 웹 검색 | ANTHROPIC_API_KEY |

**화면 수집 업체** — 설정 › API 키·수집 설정에서 기본 업체를 고르고 키를 넣습니다. 엔진 편집에서 엔진별로 다른 업체를 고를 수도 있습니다. 한 업체에 장애가 나면 업체만 바꾸면 되고, 자동으로 넘어가지는 않습니다.

| 업체 (`WEB_PROVIDER`) | 지원 화면 | 필요한 값 |
|---|---|---|
| Honeyb (`honeyb`, 기본) | 위 화면 전부. 한국 지정 | HONEYB_API_KEY |
| DataForSEO (`dataforseo`) | ChatGPT, Gemini, AI Overviews, AI Mode. 한국 지정 | DATAFORSEO_LOGIN/PASSWORD |
| ScraperAPI (`scraperapi`) | ChatGPT, Gemini, Perplexity, AI Mode. 국가 지정은 AI Mode만 | SCRAPERAPI_KEY |

Honeyb에는 **질문을 하나씩** 보냅니다. 한 작업에 여러 질문을 넣으면 질문끼리 영향을 주지 않는지 Honeyb 문서로 확인되지 않기 때문입니다. 같은 질문을 묻는 여러 엔진은 서로 다른 서비스라 한 작업에 담아 호출 수를 줄입니다(자사 브랜드 이름·도메인도 필수 값이라 함께 전송). 모든 요청은 1.5초 이상 간격을 두어(시간당 최대 2,400건, 제한은 3,000건) 보내고, 제한에 걸리거나 Honeyb가 요청을 받지 않는 시간(매일 11:00–11:15 KST 무렵)이면 안내받은 시간만큼 기다렸다 다시 보냅니다. 핵심 세트 30개 × 3회에 2–3시간쯤 걸리며, 한 엔진이 질문 3개에서 연달아 실패하면(재시도 포함) 그 수집에서는 그 엔진만 건너뜁니다(네이버 AI 브리핑은 브리핑이 없는 질문일 수 있어 제외). 320분을 넘기면 남은 화면 수집은 실패로 남기고 그때까지의 답변으로 채점합니다. 무료 크레딧은 작업을 하나씩만 처리해 다 끝나지 않을 수 있으니 전체 수집 전에 충전하세요. 어느 업체로 수집했는지는 응답의 `raw.provider`에 남습니다. 업체를 추가하려면 `worker/geo_worker/engines/`에 수집기를 만들어 `WEB_PROVIDERS`에, 같은 내용을 `web/lib/engines.ts`의 `PROVIDERS`에 등록합니다.

표의 코드는 수집기(adapter)입니다. **설정 › AI 엔진·채널**에서 같은 수집기로 모델만 다른 엔진을 더 추가할 수 있습니다(예: Claude Opus와 Sonnet 비교). 사용이 켜져 있고 키가 있는 엔진만 수집합니다. Claude 화면은 로그인이 필요하고 약관상 자동 접근이 제한되어 API로만 수집합니다. Copilot과 네이버 AI 브리핑·AI 모드는 지금은 Honeyb만 지원합니다. 네이버 AI 브리핑이 뜨지 않은 질문은 수집 실패로 남고 점수 계산에서 빠집니다. DataForSEO에서 한국(`location_code=2410`, `ko`) 지원 여부, 특히 AI Mode는 처음 실행할 때 확인하세요. 안 되면 그 엔진의 사용을 끄세요.

API 수집기 4개는 모두 웹 검색을 켜 두고 호출합니다. 실제 서비스처럼 검색할지는 엔진이 스스로 정하며, 검색 여부와 엔진이 쓴 검색어는 응답의 `raw.searched`·`raw.queries`에 남고 프롬프트 상세 화면에 표시됩니다(Perplexity는 검색어를 제공하지 않아 여부만 기록). 검색 없이 모델만 호출하면 학습 시점의 지식만 반영되고 인용 출처가 없어 GEO의 핵심 지표(자사 도메인 인용)를 잴 수 없기 때문입니다.

응답 분석은 `ANTHROPIC_API_KEY`가 있으면 Claude(기본 `claude-opus-5-5`, effort `low`)가 언급 순서·감성·규제 위험 표현(R1–R4, C1–C3)을 판정하고, 없으면 규칙(별칭 매칭·키워드)으로 판정합니다. Claude 호출에는 거절 시 다른 모델로 넘기는 서버측 fallback(`fallbacks: "default"`)이 켜져 있습니다. 비용을 줄이려면 `ANALYSIS_MODEL=claude-sonnet-5-5` 또는 `claude-haiku-5-5`로 바꾸세요 (비용 비교는 docs/03).

---

## 1. 로컬에서 실행

필요: Node 22, [uv](https://docs.astral.sh/uv/). DB는 저장소 안의 `localdb/`가 로컬 PostgreSQL을 띄워 주므로 따로 설치하지 않아도 됩니다(데이터는 `.localdb/`, 커밋 안 됨).

```bash
cp .env.example .env
```

`.env`는 기본값으로 로컬 DB(`127.0.0.1:54329`)와 `MOCK_MODE=1`(API 키 없이 가짜 답변)을 씁니다. 화면에서 API 키를 저장하려면 `SETTINGS_SECRET=`에 `openssl rand -base64 32` 결과를 넣으세요.

터미널 1 — DB (켜 둔 채로 둡니다):

```bash
npm --prefix localdb install && npm --prefix localdb start
```

터미널 2 — 테이블 생성 후 데모 데이터 1회 수집:

```bash
cd worker && uv sync && uv run geo-worker init-db && uv run geo-worker run
```

터미널 3 — 관리자 화면:

```bash
cd web && npm install && npm run dev -- -p 3100
```

http://localhost:3100 을 엽니다. `.env`의 `LOCAL_WORKER=1`이면 화면의 "지금 수집 실행"이 이 컴퓨터에서 워커를 띄웁니다. DB를 처음부터 다시 만들려면 DB를 끄고 `.localdb/` 폴더를 지운 뒤 다시 시작합니다.

Neon DB를 쓰려면 `.env`의 `DATABASE_URL`만 Neon의 pooled 연결 문자열로 바꾸면 됩니다.

실제 수집으로 바꾸려면 화면의 **설정**에서 API 키를 입력하고 수집 모드를 '실제 수집'으로 저장합니다(`.env`의 `SETTINGS_SECRET`이 있어야 키를 저장할 수 있습니다). 비용 확인용으로 먼저 프롬프트 1개만 실행해 보세요 (프롬프트 상세 → 수동 실행). 프롬프트는 **프롬프트** 화면에서 추가·수정·삭제(복원 가능)·수집 제외·세트 이동을 할 수 있습니다.

### 워커 명령
| 명령 | 설명 |
|---|---|
| `uv run geo-worker init-db` | 테이블 생성 + 초기 데이터 (여러 번 실행해도 안전) |
| `uv run geo-worker run` | 핵심 세트 수동 실행 (공식) |
| `uv run geo-worker run --scope explore` | 탐색 세트 실행 (참고) |
| `uv run geo-worker tick` | 예정 시각이 지난 수집 스케줄 실행 (GitHub Actions가 매시 호출) |
| `uv run geo-worker run --run-id N` | 화면에서 대기 등록한 실행 처리 |
| `uv run geo-worker audit` | 사이트 진단 (자사 브랜드의 첫 도메인) |
| `uv run geo-worker audit --site https://staging.example.com` | 다른 주소를 진단 (점수에는 최신 진단이 반영되므로 시험용으로만) |
| `uv run geo-worker audit --audit-id N` | 화면에서 대기 등록한 진단 처리 |
| `uv run geo-worker sync-engines` | 키 유무로 엔진 켜짐 상태 갱신 |
| `uv run geo-worker rescore` | 끝난 수집의 저장 지표를 현재 규칙으로 다시 계산 (각 수집의 준비도 값은 유지). v0.11 규칙은 `init-db` 때 한 번 자동 적용 |

## 2. 무료 호스팅에 배포

API 키는 배포 후 관리자 화면의 **설정 → API 키**에서 입력합니다. 키는 `SETTINGS_SECRET`으로 암호화되어 DB에 저장되고, 수집 워커(GitHub Actions)가 같은 값으로 풀어 씁니다. 그래서 배포할 때 넣는 비밀값은 아래 두 가지뿐입니다.

| 값 | 어디에 | 만드는 법 |
|---|---|---|
| `DATABASE_URL` | GitHub Secrets, Vercel | Neon의 **Pooled** connection string |
| `SETTINGS_SECRET` | GitHub Secrets, Vercel (**같은 값**) | 터미널에서 `openssl rand -base64 32` |

### ① Neon (DB)
1. https://neon.tech 가입 → 프로젝트 생성 (리전: AWS Asia Pacific (Singapore) 등 가까운 곳)
2. Connect → **Pooled connection** 문자열 복사 → `DATABASE_URL`

테이블은 ②의 첫 수집 실행 때 자동으로 만들어집니다(`init-db`는 여러 번 실행해도 안전).

### ② GitHub Actions (수집 워커)
1. 저장소 Settings → Secrets and variables → Actions → **New repository secret**: `DATABASE_URL`, `SETTINGS_SECRET`
2. Actions 탭 → `collect` → **Run workflow** (입력 비워 두기) → DB 생성 + 목업 수집 1회

`collect.yml`은 매시 한 번 `geo-worker tick`을 돌려, **설정 › 수집 스케줄**에서 정한 예정 시각이 지난 세트를 수집합니다(기본: 핵심 세트 매주 월요일 02:00 KST). 그래서 실제 시작은 예정 시각보다 최대 1시간 늦을 수 있습니다. 공개 저장소의 GitHub Actions는 무료입니다.

### ③ Vercel (관리자 화면)
1. https://vercel.com 가입(GitHub 계정으로) → Add New → Project → 이 저장소 Import
2. **Root Directory = `web`** (Framework는 Next.js 자동 인식)
3. Environment Variables: `DATABASE_URL`, `SETTINGS_SECRET`
   - `LOCAL_WORKER`는 넣지 않습니다.
4. Deploy → 발급된 주소(`https://<프로젝트>.vercel.app`)로 접속해 **`admin` / `admin12#$`**로 로그인 → 바로 새 비밀번호로 변경(첫 로그인 때 강제)
5. 설정 › **사용자 관리**에서 다른 사람의 계정을 만듭니다(가입 화면 없음)

### ④ 화면에서 설정
설정 › **API 키·수집 설정**에서:
1. **GitHub 토큰** 입력 — '지금 실행' 버튼이 GitHub Actions 수집을 시작할 때 씁니다.
   GitHub → Settings → Developer settings → Fine-grained tokens → 저장소 `onlyjiny/geo`만, 권한 **Actions: Read and write**
2. 쓸 엔진의 **API 키** 입력 (Anthropic·OpenAI·Gemini·Perplexity 중 필요한 것). 웹 화면은 같은 화면에서 **수집 업체**를 고르고 그 업체의 키 입력
3. **수집 모드**를 '실제 수집'으로 바꾸고 저장
4. 프롬프트 상세에서 프롬프트 1개만 먼저 실행해 비용과 응답을 확인

키를 GitHub Secrets(`ANTHROPIC_API_KEY` 등)에 넣어도 동작하지만, 화면에서 저장한 값이 우선합니다.

## 3. 비용 관리
- 각 API 콘솔에서 **월 사용 한도**를 꼭 설정하세요. **설정 › 사용량**의 월 한도는 이 앱의 추정치로만 막습니다(80%를 넘으면 화면에 경고).
- 실행 전 화면에 예상 호출 수·비용이 표시되고, 실행 후 실제 비용 추정치가 이력에 남습니다.
- 데모 규모(프롬프트 30개 × 엔진 8개 × 3회 ≈ 720건/회) 예상 비용은 docs/03을 참고하세요.

## 데모에서 빠진 것
사이트 진단의 콘텐츠 적합성·신뢰 신호(LLM 평가)와 상품 페이지 점검, AI 트래픽·리포트·알림·인사이트 화면, 설정의 프로젝트·가중치 프로필·연동·감사 로그 메뉴(감사 로그는 수집 실행·이력 화면에 있음), 프롬프트 추천은 Figma 목업과 요구사항 문서에만 있고 코드에는 아직 없습니다.
