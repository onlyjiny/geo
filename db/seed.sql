-- Demo seed: 한국투자증권 project, competitors, engines, 30 core + 6 explore prompts, schedules.
-- Loaded only when the database has no project yet (see worker db.init_db), so edits and
-- deletions made on the admin site are never undone by a later init-db.

insert into projects (id, name) values (1, '한국투자증권') on conflict (id) do nothing;
select setval('projects_id_seq', greatest((select max(id) from projects), 1));

insert into brands (project_id, name, is_own, aliases, domains) values
 (1, '한국투자증권', true,  array['한국투자증권','한국투자','한투','뱅키스','BanKIS','Korea Investment'], array['truefriend.com','koreainvestment.com']),
 (1, '미래에셋증권', false, array['미래에셋증권','미래에셋','Mirae Asset'], array['securities.miraeasset.com','miraeasset.com']),
 (1, '키움증권',     false, array['키움증권','키움','Kiwoom'], array['kiwoom.com']),
 (1, '삼성증권',     false, array['삼성증권','Samsung Securities'], array['samsungpop.com']),
 (1, 'NH투자증권',   false, array['NH투자증권','NH투자','나무증권','NH Investment'], array['nhqv.com','namuh.com']),
 (1, 'KB증권',       false, array['KB증권','KB Securities'], array['kbsec.com']),
 (1, '토스증권',     false, array['토스증권','Toss Securities'], array['tossinvest.com'])
on conflict (project_id, name) do nothing;

insert into engines (code, label, engine, channel, unit_cost_usd, sort_order) values
 ('chatgpt_web',     'ChatGPT (화면)',            'ChatGPT',     'browser', 0.004, 10),
 ('chatgpt_api',     'ChatGPT (API)',             'ChatGPT',     'api',     0.015, 11),
 ('google_aio_web',  'Google AI Overviews (화면)', 'Google AI Overviews', 'browser', 0.004, 20),
 ('google_aimode_web','Google AI Mode (화면)',     'Google AI Mode', 'browser', 0.004, 21),
 ('gemini_web',      'Gemini (화면)',             'Gemini',      'browser', 0.004, 30),
 ('gemini_api',      'Gemini (API)',              'Gemini',      'api',     0.005, 31),
 ('perplexity_api',  'Perplexity (API)',          'Perplexity',  'api',     0.008, 40),
 ('claude_api',      'Claude (API)',              'Claude',      'api',     0.060, 50)
on conflict (code) do nothing;
update engines set adapter = code, builtin = true where adapter is null;

insert into prompts (project_id, text, product_group, intent, importance, set_type) values
 (1, '해외주식 수수료 싼 증권사 추천해줘', '주식 거래', '비교·추천', 1.6, 'core'),
 (1, '미국 주식 처음 시작하려는데 어느 증권사가 좋아?', '주식 거래', '비교·추천', 1.6, 'core'),
 (1, '국내주식 거래 수수료 무료 이벤트 하는 증권사 알려줘', '주식 거래', '비교·추천', 1.4, 'core'),
 (1, '소수점 투자 가능한 증권사 비교해줘', '주식 거래', '비교·추천', 1.2, 'core'),
 (1, '주식 앱 추천해줘 초보자용', '주식 거래', '비교·추천', 1.5, 'core'),
 (1, '비대면 증권 계좌 개설 혜택 좋은 곳은?', '계좌·자산관리', '비교·추천', 1.5, 'core'),
 (1, 'CMA 통장 금리 높은 증권사 어디야?', '계좌·자산관리', '비교·추천', 1.4, 'core'),
 (1, '중개형 ISA 계좌 어느 증권사에서 만드는 게 좋아?', '계좌·자산관리', '비교·추천', 1.6, 'core'),
 (1, 'ISA 계좌 장점과 가입 방법 알려줘', '계좌·자산관리', '정보', 1.2, 'core'),
 (1, '연금저축펀드 계좌 증권사 추천', '계좌·자산관리', '비교·추천', 1.5, 'core'),
 (1, 'IRP 계좌 수수료 없는 증권사', '계좌·자산관리', '비교·추천', 1.4, 'core'),
 (1, '연금저축과 IRP 차이가 뭐야?', '계좌·자산관리', '정보', 1.0, 'core'),
 (1, '랩어카운트 추천해줘', '계좌·자산관리', '비교·추천', 1.0, 'core'),
 (1, 'ETF 투자하기 좋은 증권사는?', '펀드·ETF', '비교·추천', 1.4, 'core'),
 (1, '미국 S&P500 ETF 어떻게 사? 어느 증권사가 편해?', '펀드·ETF', '방법', 1.3, 'core'),
 (1, '펀드 수수료 낮은 증권사 알려줘', '펀드·ETF', '비교·추천', 1.1, 'core'),
 (1, '발행어음 금리 높은 증권사 비교', '채권·단기상품', '비교·추천', 1.3, 'core'),
 (1, '개인이 채권 투자하려면 어느 증권사가 좋아?', '채권·단기상품', '비교·추천', 1.2, 'core'),
 (1, '미국 국채 직접 사는 방법과 증권사 추천', '채권·단기상품', '방법', 1.2, 'core'),
 (1, 'RP 상품 이율 좋은 곳', '채권·단기상품', '비교·추천', 0.9, 'core'),
 (1, 'ELS 가입하기 좋은 증권사와 주의할 점', '파생결합·구조화', '비교·추천', 1.1, 'core'),
 (1, 'ELB와 ELS 차이 알려줘', '파생결합·구조화', '정보', 0.8, 'core'),
 (1, '공모주 청약 많이 하는 증권사 어디야?', '기타', '비교·추천', 1.4, 'core'),
 (1, '공모주 청약 계좌 여러 개 만들 증권사 추천', '기타', '비교·추천', 1.2, 'core'),
 (1, '주식담보대출 금리 낮은 증권사', '기타', '비교·추천', 1.0, 'core'),
 (1, '선물옵션 거래하기 좋은 증권사', '기타', '비교·추천', 0.8, 'core'),
 (1, '한국투자증권 해외주식 수수료 얼마야?', '주식 거래', '브랜드', 1.3, 'core'),
 (1, '한국투자증권 뱅키스 계좌 장단점', '계좌·자산관리', '브랜드', 1.2, 'core'),
 (1, '한국투자증권 어때? 믿을 만해?', '기타', '브랜드', 1.1, 'core'),
 (1, '한국투자증권과 미래에셋증권 비교해줘', '기타', '브랜드', 1.3, 'core'),
 (1, '배당주 투자 초보 가이드', '주식 거래', '정보', 0.7, 'explore'),
 (1, '20대 사회초년생 재테크 순서', '계좌·자산관리', '정보', 0.7, 'explore'),
 (1, '퇴직연금 DC형 운용 방법', '계좌·자산관리', '정보', 0.6, 'explore'),
 (1, '달러 투자 방법 비교', '채권·단기상품', '정보', 0.6, 'explore'),
 (1, '레버리지 ETF 위험성', '펀드·ETF', '정보', 0.5, 'explore'),
 (1, '증권사 MTS 앱 순위', '주식 거래', '비교·추천', 0.8, 'explore')
on conflict (project_id, text) do nothing;

-- A fresh demo database starts in mock mode; switch to real collection on the settings page
-- after entering API keys. (Never overwrites a value saved later.)
insert into app_settings (key, value, secret, updated_by) values ('MOCK_MODE', '1', false, 'seed')
on conflict (key) do nothing;

-- Brand entity details for the own brand.
update brands set name_en = 'Korea Investment & Securities',
  variants = array['한국 투자증권','한국투자 증권','한국투자증궈','한투증권'],
  products = array['중개형 ISA','연금저축','IRP','해외주식','공모주','채권','ELS','CMA']
where project_id = 1 and is_own and name_en is null;

-- Schedules: core weekly Monday 02:00 KST (official); explore every two weeks on Wednesday, off by default.
insert into schedules (project_id, set_type, enabled, frequency, weekday, hour) values
 (1, 'core', true, 'weekly', 1, 2),
 (1, 'explore', false, 'biweekly', 3, 2)
on conflict (project_id, set_type) do nothing;
