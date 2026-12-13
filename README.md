# GEO Admin (데모)

AI 검색·답변 엔진(ChatGPT, Google AI Overviews·AI Mode, Gemini, Perplexity, Claude)이 **한국투자증권**을 얼마나 언급·인용·추천하는지 수집하고 점수로 보여 주는 내부 관리자 사이트의 데모입니다.

- 요구사항: [docs/01_functional_requirements.md](docs/01_functional_requirements.md)
- 운영 환경(정식): [docs/02_implementation_environment.md](docs/02_implementation_environment.md)
- 데모 비용·호스팅: [docs/03_demo_hosting_and_cost.md](docs/03_demo_hosting_and_cost.md)

## 구성

```
web/       관리자 화면 (Next.js) ─ Vercel 무료 플랜
worker/    수집 → 분석 → 점수 계산 (Python, uv) ─ GitHub Actions
db/        PostgreSQL 스키마·초기 데이터 ─ Neon 무료 플랜
.github/   collect.yml (주 1회 정기 + 수동 실행), ci.yml
```

```
[관리자 화면] ──"지금 수집 실행"──▶ runs 테이블에 대기 등록 ─▶ GitHub Actions(collect.yml) 실행
      ▲                                                          │
      └──────────── 결과·진행 상태 조회 ◀── Neon PostgreSQL ◀────┘ 엔진 수집 → Claude 분석 → 점수
```

### 데모에 들어 있는 기능
| 화면 | 내용 |
|---|---|
| 대시보드 | GEO Score·등급, 언급률·인용률·SOV, 점수 구성, 공식 수집 추이, 엔진별 표, 경쟁사 SOV, 지금 수집 실행 |
| 프롬프트 | 핵심/탐색 세트, 프롬프트 × 엔진 언급률 표 |
| 프롬프트 상세 | 엔진·샘플별 응답 원문, 언급 순서, 자사 인용, 규제 위험 표현 판정, 이 프롬프트만 수집 |
| 경쟁 분석 | 브랜드별 SOV·언급률·평균 순위, 엔진별 첫 언급 브랜드 |
| 수집 실행·이력 | 수동 실행(범위·예상 비용·월 한도 확인), 진행률·엔진별 진행·취소, 이력(유형·공식/참고·실행자), 감사 로그 |
| 설정 | 엔진 상태(키 유무), 브랜드·경쟁사, 실행 방식 (읽기 전용) |

GEO Score는 요구사항 §4.10의 가중치를 쓰되, 데모에 없는 **AI 준비도(20%)를 빼고 나머지 80점을 100점으로 환산**합니다. 핵심 세트 전체를 공식 실행한 결과만 점수·추이에 들어가고, 일부만 실행한 것은 '참고 실행'으로 저장됩니다.

### 엔진별 수집 경로
| 코드 | 엔진 | 경로 | 필요한 값 |
|---|---|---|---|
| chatgpt_web | ChatGPT 화면 | DataForSEO LLM Scraper | DATAFORSEO_LOGIN/PASSWORD |
| google_aio_web | Google AI Overviews | DataForSEO SERP (organic, `ai_overview`) | 〃 |
| google_aimode_web | Google AI Mode | DataForSEO SERP (AI Mode) | 〃 |
| gemini_web | Gemini 화면 | DataForSEO LLM Scraper | 〃 |
| chatgpt_api | ChatGPT API | OpenAI Responses API + 웹 검색 | OPENAI_API_KEY |
| gemini_api | Gemini API | Gemini API + Google 검색 그라운딩 | GEMINI_API_KEY |
| perplexity_api | Perplexity | Sonar API | PERPLEXITY_API_KEY |
| claude_api | Claude | Messages API + 웹 검색 | ANTHROPIC_API_KEY |

키가 있는 엔진만 자동으로 켜집니다. Perplexity·Copilot 화면 결과는 DataForSEO가 제공하지 않아 데모에서 빠졌습니다. DataForSEO에서 한국(`location_code=2410`, `ko`) 지원 여부, 특히 AI Mode는 처음 실행할 때 확인하세요. 안 되면 `DISABLED_ENGINES=google_aimode_web`.

응답 분석은 `ANTHROPIC_API_KEY`가 있으면 Claude(기본 `claude-opus-5-5`, effort `low`)가 언급 순서·감성·규제 위험 표현(R1–R4, C1–C3)을 판정하고, 없으면 규칙(별칭 매칭·키워드)으로 판정합니다. Claude 호출에는 거절 시 다른 모델로 넘기는 서버측 fallback(`fallbacks: "default"`)이 켜져 있습니다. 비용을 줄이려면 `ANALYSIS_MODEL=claude-sonnet-5-5` 또는 `claude-haiku-5-5`로 바꾸세요 (비용 비교는 docs/03).

---

## 1. 로컬에서 실행

필요: Node 22, [uv](https://docs.astral.sh/uv/). DB는 저장소 안의 `localdb/`가 로컬 PostgreSQL을 띄워 주므로 따로 설치하지 않아도 됩니다(데이터는 `.localdb/`, 커밋 안 됨).

```bash
cp .env.example .env
```

`.env`는 기본값으로 로컬 DB(`127.0.0.1:54329`)와 `MOCK_MODE=1`(API 키 없이 가짜 답변)을 씁니다.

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

실제 수집으로 바꾸려면 `MOCK_MODE=0`으로 두고 쓸 엔진의 키를 넣습니다. 비용 확인용으로 먼저 프롬프트 1개만 실행해 보세요 (프롬프트 상세 → 수동 실행).

### 워커 명령
| 명령 | 설명 |
|---|---|
| `uv run geo-worker init-db` | 테이블 생성 + 초기 데이터 (여러 번 실행해도 안전) |
| `uv run geo-worker run` | 핵심 세트 수동 실행 (공식) |
| `uv run geo-worker run --scope explore` | 탐색 세트 실행 (참고) |
| `uv run geo-worker run --scheduled` | 정기 실행과 동일 |
| `uv run geo-worker run --run-id N` | 화면에서 대기 등록한 실행 처리 |
| `uv run geo-worker sync-engines` | 키 유무로 엔진 켜짐 상태 갱신 |

## 2. 무료 호스팅에 배포

### Neon (DB)
1. https://neon.tech 에서 프로젝트 생성 (리전: AWS Asia Pacific Singapore 등 가까운 곳)
2. **Pooled** connection string을 복사해 `DATABASE_URL`로 사용
3. 로컬에서 `uv run geo-worker init-db` 한 번 실행

### GitHub Actions (수집 워커)
저장소 Settings → Secrets and variables → Actions

- **Secrets:** `DATABASE_URL`, `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY`, `PERPLEXITY_API_KEY`, `DATAFORSEO_LOGIN`, `DATAFORSEO_PASSWORD` (쓰는 것만)
- **Variables (선택):** `MOCK_MODE`, `SAMPLES`, `DISABLED_ENGINES`, `ANALYSIS_MODEL`, `CLAUDE_ENGINE_MODEL`

정기 실행은 매주 월요일 02:00(KST)입니다(`collect.yml`의 cron). Actions 탭에서 `collect` → Run workflow로 직접 실행할 수도 있습니다.

### Vercel (관리자 화면)
1. Vercel에서 이 저장소를 Import, **Root Directory = `web`**
2. Environment Variables:
   - `DATABASE_URL`
   - `ADMIN_USERS`=`이름:비밀번호` (**필수**: 없으면 누구나 접속 가능)
   - `GITHUB_TOKEN`: fine-grained token, 이 저장소만, 권한 **Actions: Read and write**
   - `GITHUB_REPO`=`onlyjiny/geo`
   - `MONTHLY_BUDGET_USD`, `SAMPLES` (선택)
   - `LOCAL_WORKER`는 넣지 않습니다.
3. Deploy

## 3. 비용 관리
- 각 API 콘솔에서 **월 사용 한도**를 꼭 설정하세요. 화면의 `MONTHLY_BUDGET_USD`는 이 앱의 추정치로만 막습니다.
- 실행 전 화면에 예상 호출 수·비용이 표시되고, 실행 후 실제 비용 추정치가 이력에 남습니다.
- 데모 규모(프롬프트 30개 × 엔진 8개 × 3회 ≈ 720건/회) 예상 비용은 docs/03을 참고하세요.

## 데모에서 빠진 것
사이트 AI 준비도 진단, 인용 소스·AI 트래픽·리포트·알림·인사이트 화면, 설정 편집 UI, 역할별 권한(RBAC), 프롬프트 추천은 Figma 목업과 요구사항 문서에만 있고 코드에는 아직 없습니다.
