# GEO 평가 관리자 사이트 — 데모 운영 환경과 비용 (v0.1)

> 작성일: 2026-12-13 · 대상: 개인 계정으로 운영하는 **데모(임시 운영)**
> 전제: 데모이므로 금융 규제·망분리 확인은 하지 않음. 운영 환경 전체안은 [02_implementation_environment.md](02_implementation_environment.md) 참고
> 금액은 2026년 11–12월 공개 가격 기준 추정치(USD)입니다. 가입 전에 각 서비스 가격 페이지에서 다시 확인하세요.

---

## 0. 결론

1. **서버 비용보다 수집·분석 API 비용이 더 큽니다.** 서버를 무료로 해도 AI 엔진 API, 수집 대행, 분석 LLM 비용은 남습니다. 데모 규모에서 **월 약 $30–100**.
2. **서버는 무료로 충분합니다.** 아래 무료 구성으로 운영하면 서버 비용은 **$0**입니다. AWS 개인 계정으로 최소 구성하면 **월 약 $20–30**이고, 신규 계정 크레딧(최대 $200, 6개월)으로 덮을 수 있습니다.
3. **권장 순서:** 로컬에서 먼저 확인 → 무료 호스팅에 올려 데모 운영 → 필요해지면 AWS로 이전.

---

## 1. 데모 규모 가정

| 항목 | 데모 | (참고) 정식 운영 |
|---|---|---|
| 핵심 프롬프트 | **30개** | 약 250개 |
| 수집 주기 | 주 1회(월 약 4.3회) + 가끔 수동 실행 | 주 1회 + 탐색 세트 격주 |
| 샘플 수 | 엔진별 3회 | 3–5회 |
| 브라우저 결과 | ChatGPT, AI Overviews, AI Mode, Gemini, Perplexity, Copilot (6곳, 수집 대행) | 7곳 |
| 공식 API | OpenAI, Gemini, Perplexity, Claude (4곳) | 4곳 |
| 스크린샷 | 저장 안 함(텍스트·인용 링크만) | 저장 |
| 월 응답 수 | 브라우저 약 2,300건 + API 약 1,550건 = **약 3,900건** | 약 3만 건 |

Claude 앱(claude.ai) 화면 결과는 수집 대행 지원이 불확실해서 데모에서는 API만 씁니다.

---

## 2. 월 비용 추정 (데모 규모)

### 2.1 수집·분석 (호스팅과 무관하게 발생)

| 항목 | 단가(공개 자료) | 데모 사용량 | 월 비용 |
|---|---|---|---|
| 브라우저 결과 수집 대행 (DataForSEO, Bright Data 등) | 결과당 약 $0.0012–0.004 | 약 2,300건 | **약 $5–15** (DataForSEO는 최소 $50 충전, 크레딧 만료 없음) |
| OpenAI API + 웹 검색 | 웹 검색 1,000회당 $10 + 토큰 | 약 390회 | **약 $5–8** |
| Gemini API + Google 검색 그라운딩 | Gemini 3 계열 월 5,000회 무료, 이후 1,000회당 $14 | 약 390회 | **약 $0–2** |
| Perplexity Sonar API | 요청 1,000회당 약 $5 + 토큰 | 약 390회 | **약 $2–4** |
| Claude API + 웹 검색 | 검색 1,000회당 $10 + 토큰 (Sonnet 5.5: 입력 $2·출력 $10 / 1M 토큰) | 약 390회 | **약 $15–30** |
| 응답 분석 LLM (Claude) | 아래 표 | 약 3,900건 | **약 $1–45** |
| **합계** | | | **약 $30–100** |

**응답 분석 모델별 비용** (응답당 입력 약 3천·출력 약 5백 토큰 가정)

| 모델 | 단가 (입력/출력, 1M 토큰) | 일반 처리 | 배치 처리(50% 할인) |
|---|---|---|---|
| Claude Opus 5.5 (기본 권장) | $4 / $20 | 약 $86 | **약 $43** |
| Claude Sonnet 5.5 | $2 / $10 | 약 $43 | 약 $22 |
| Claude Haiku 5.5 | $0.10 / $0.50 | 약 $2 | 약 $1 |

- 수집이 끝난 뒤 분석은 기다려도 되므로 배치 처리를 쓰면 됩니다.
- 모델은 PoC에서 사람 검수 결과와 비교해 정합니다. 규제 위험 판정처럼 판단이 어려운 항목만 상위 모델로 보내는 방법도 있습니다.

**비용을 더 줄이려면:** 프롬프트를 20개로, 샘플을 2회로 줄이면 수집·API 비용이 약 절반으로 줄어듭니다.

### 2.2 호스팅

| 구성 | 월 비용 | 비고 |
|---|---|---|
| **A. 무료 호스팅 조합 (권장)** | **$0** | §3 참고 |
| B. AWS 최소 구성: EC2 1대(t4g.small)에 웹·API·DB·큐를 Docker로 함께 | 약 $20–30 | 인스턴스 약 $12–15 + 디스크·공인 IP 약 $5 + 기타. 서울 리전은 미국보다 조금 비쌈 |
| C. AWS 관리형 구성: EC2 + RDS(db.t4g.micro) + S3 | 약 $40–60 | DB 관리 부담이 줄어듦 |
| D. 운영 문서(02)의 정식 구성: 컨테이너 서비스 + RDS + Redis + NAT 게이트웨이 | 약 $120 이상 | NAT 게이트웨이만 월 $40 안팎. 데모에는 과함 |

**AWS 신규 계정 혜택:** 가입 시 $100, 주요 서비스를 써 보면 최대 $100을 더 받아 **최대 $200 크레딧**을 6개월 동안 쓸 수 있습니다(2025년 7월 15일 이후 가입 계정). 예전에 AWS 계정을 만든 적이 있으면 받을 수 없습니다. B안이면 6개월 대부분을 크레딧으로 덮을 수 있습니다. **개인 계정이라면 결제 알림(Budgets)을 $10·$30 단위로 꼭 걸어 두세요.**

---

## 3. 무료 호스팅 구성 (권장)

데모에서는 수집을 **수집 대행 API와 공식 API 호출**로만 하면, 서버에서 브라우저를 직접 띄울 필요가 없습니다. 그러면 항상 켜져 있는 서버 없이 아래 조합으로 운영할 수 있습니다.

| 역할 | 서비스 | 무료 한도 | 주의 |
|---|---|---|---|
| 관리자 화면 + 조회 API | **Vercel Hobby** (Next.js) | 데이터 전송 약 100GB, 함수 호출 100만 회/월 | 개인·비상업용. 한도를 넘으면 30일 정지 |
| DB | **Neon Free** (PostgreSQL) | 프로젝트당 0.5–1GB | 5분 동안 쓰지 않으면 잠들었다가 다시 깨어남 |
| 정기·수동 수집, 분석 | **GitHub Actions** (예약 실행 + 수동 실행) | 비공개 저장소 월 2,000분 | 데모 1회 수집이 30–60분이면 월 4–5회 충분 |
| 로그인 | Auth.js + Google/GitHub 로그인, 허용 이메일 목록 | 무료 | |
| 알림 | Slack 웹훅 또는 이메일 무료 플랜 | 무료 | |

**동작 방식**
- 정기 수집: GitHub Actions 예약 실행(예: 매주 월 02:00 KST) → 수집 → 분석 → 집계 → Neon에 저장
- 수동 실행: 관리자 화면의 "지금 수집 실행" 버튼 → GitHub API로 같은 작업을 즉시 실행 → 진행 상태를 DB에 기록해 화면에 표시
- 화면: Vercel의 Next.js가 Neon에서 결과를 읽어 대시보드 표시

**피해야 할 무료 선택지**
- Render 무료 PostgreSQL: 만든 지 30일 뒤 만료됩니다.
- Supabase 무료: 1주일 동안 쓰지 않으면 프로젝트가 멈춥니다(주 1회 수집이면 경계선).
- Oracle Cloud Always Free VM: 항상 켜진 서버가 필요할 때 대안입니다. 다만 2026년 무료 사양이 줄었고, 사용률이 낮으면 회수될 수 있습니다.

---

## 4. 로컬 개발 환경

이 Mac에서 바로 시작할 수 있게 구성합니다. Docker 없이도 됩니다.

| 항목 | 방법 |
|---|---|
| 화면·API | Node 22(설치됨)로 Next.js 실행 |
| 수집·분석 스크립트 | uv로 Python 3.12 환경 구성(uv 설치됨) |
| DB | Neon 무료 DB에 개발용 브랜치를 만들어 로컬에서 접속 (로컬 설치 불필요) |
| 비밀값 | `.env.local`에 각 API 키 보관, 저장소에는 올리지 않음 |

나중에 AWS로 옮길 때를 대비해, 수집 코드는 엔진별 어댑터로 나누고 DB는 표준 PostgreSQL만 씁니다.

---

## 5. 준비할 계정·키

| 계정 | 용도 | 비용 |
|---|---|---|
| GitHub | 코드 저장소, 예약·수동 수집 실행 | 무료 |
| Vercel | 관리자 화면 호스팅 | 무료 |
| Neon | DB | 무료 |
| OpenAI API | ChatGPT 공식 API 수집 | 사용량 과금 |
| Google AI Studio (Gemini API) | Gemini 공식 API 수집 | 무료 한도 후 과금 |
| Perplexity API | Sonar 수집 | 사용량 과금 |
| Anthropic API | Claude 수집 + 응답 분석 | 사용량 과금 |
| 수집 대행 1곳 (예: DataForSEO 또는 SerpApi) | AI Overviews·AI Mode·ChatGPT·Gemini·Perplexity·Copilot 화면 결과 | 선불 충전 또는 월정액 |

모든 유료 API에는 **월 사용 한도(하드 리밋)**를 설정해 둡니다. 키는 직접 발급해 `.env.local`에 넣어 주세요.

---

## 6. 다음 단계

1. 위 무료 계정 3개(GitHub·Vercel·Neon)와 AI API 키 준비
2. 로컬에 프로젝트 뼈대 생성: Next.js 화면 + Python 수집 스크립트 + DB 스키마
3. 프롬프트 5개 × 엔진 전체로 수집이 되는지 먼저 확인 (비용 $1 미만)
4. 30개로 늘려 1회 정식 수집 → 실제 비용 측정 → §2 추정치 보정
5. Vercel·GitHub Actions에 올려 데모 운영 시작

---

### 참고 자료
- AWS Free Tier 크레딧 $200·6개월 — https://aws.amazon.com/about-aws/whats-new/2025/07/aws-free-tier-credits-month-free-plan
- OpenAI 웹 검색 도구 가격 정리 — https://websearchapi.space/blog/openai-web-search-api
- Gemini API 가격(그라운딩) — https://ai.google.dev/gemini-api/docs/pricing
- Perplexity API 가격 — https://docs.perplexity.ai/getting-started/pricing
- DataForSEO LLM Scraper 가격 — https://dataforseo.com/pricing/ai-optimization/llm-scraper
- LLM 답변 수집 API 단가 비교 — https://dev.to/cloro/which-llm-scraping-api-is-cheapest-per-answer-3dgp
- SerpApi 가격 정리 — https://websearchapi.space/blog/serpapi-pricing
- 무료 호스팅 한도 비교(2026) — https://dev.to/octave_nkurunziza_afb0512/free-tier-hosting-for-side-projects-in-2026-real-limits-6ab
- Claude API 모델 가격(Anthropic 공개 가격, 2026-11 기준)
