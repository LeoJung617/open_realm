---
id: 01MAADAZSS6TD84GHHF0G4ZW18
title: Open Realm PROGRESS
---
# Open Realm PROGRESS

## Current status
- 완료: R-01~R-07, R-09, R-10 완성 기준 통과(증거는 아래 Verification). R-11 설계 초안(DESIGN.md). 독립 리뷰 1회(버그 9건 → 모두 수정·재검증).
- 사람 확인 대기: R-08 오디오 톤(귀로 들어봐야 함), 1-3-9 원칙·PLAN 0~2의 (inferred) 항목, R-11 가격·판매안.
- 남음: 밸런스(사람이 처음부터 엔딩까지 플레이해 시간·난이도 측정), 간헐적 테스트 로드 실패 원인(Lessons 참고).
- 시연: `npm run dev` → http://localhost:5173 (또는 `npm run build && npm run preview`).

## Item progress
| R-number | Target date | Status | Progress | Delay | PR |
| --- | --- | --- | --- | --- | --- |
| R-01 | 2026-12-21 | done | 4/4 | | |
| R-02 | 2026-12-21 | done | 3/3 | | |
| R-03 | 2026-12-21 | done | 3/3 | | |
| R-04 | 2026-12-21 | done | 3/3 | | |
| R-05 | 2026-12-21 | done | 3/3 | | |
| R-06 | 2026-12-21 | done | 3/3 | | |
| R-07 | 2026-12-21 | done | 3/3 | | |
| R-08 | 2026-12-21 | human check | 2/2 | | |
| R-09 | 2026-12-21 | done | 3/3 | | |
| R-10 | 2026-12-21 | done | 1/1 | | |
| R-11 | 2026-12-21 | human check | 1/1 | | |

## Tasks
### R-01
- [x] T-01 렌더러·루프·입력·후처리 (12-21)
- [x] T-02 지형 높이 함수 + 지역 레이아웃 + 지형 메시·물·하늘·낮밤 (12-21)
- [x] T-03 식생·구조물 (12-21)
- [x] T-04 플레이어 모델·이동·카메라, fps 측정 (12-21)
### R-02
- [x] T-05 전투 판정·피해 계산 (12-21)
- [x] T-06 적 모델·AI (12-21)
- [x] T-07 사망·부활·타격 피드백 (12-21)
### R-03
- [x] T-08 숙련·레벨·특성 로직 (12-21)
- [x] T-09 마법·활 (12-21)
- [x] T-10 숙련/레벨업 UI (12-21)
### R-04
- [x] T-11 아이템 생성 (12-21)
- [x] T-12 인벤토리·장비 UI (12-21)
- [x] T-13 상인 (12-21)
### R-05
- [x] T-14 마을·NPC (12-21)
- [x] T-15 대화·판정 (12-21)
- [x] T-16 퀘스트·일지·나침반·지도 (12-21)
### R-06
- [x] T-17 조각 3 지역·보스 (12-21)
- [x] T-18 비전투 해법 (12-21)
- [x] T-19 왕성·최종 보스·엔딩 (12-21)
### R-07
- [x] T-20 불 번짐 (12-21)
- [x] T-21 날씨 (12-21)
- [x] T-22 밤 생물·은신 (12-21)
### R-08
- [x] T-23 오디오 엔진·환경음·음악 (12-21)
- [x] T-24 효과음 연결 (12-21)
### R-09
- [x] T-25 타이틀·오프닝 (12-21)
- [x] T-26 저장/불러오기 (12-21)
- [x] T-27 설정 (12-21)
### R-10
- [x] T-28 터치 조작 (12-21)
### R-11
- [x] T-29 수익화·출시 설계서 (12-21) — 초안, 사람 확인 필요

## Next / blocked
- 사용자 확인 대기: 1-3-9 원칙, PLAN 0~2의 (inferred) 항목, R-08 소리 톤, R-11 가격·판매안.
- 다음 작업 후보: 실제 플레이 시간·난이도 측정(처음부터 엔딩까지 사람 플레이), 여성 체형·애니메이션 다듬기, 공개 배포(R-12, 승인 필요).

## Decisions
| Date | Decision | Options not taken | Reason |
| --- | --- | --- | --- |
| 2026-12-21 | 브라우저 3D(three.js + TypeScript + Vite) | Godot(설치돼 있음), 2D 픽셀(Pixelcore) | 시연이 가장 쉽고(URL/로컬), 헤드리스 테스트·브라우저 자동화로 AI가 검증 가능, 이후 Electron/Tauri로 Steam 래핑 가능. 3D가 '스카이림/디아블로' 몰입 기대에 더 가까움 |
| 2026-12-21 | 모든 자산을 코드로 생성 (로우폴리 + 절차 오디오) | 외부 무료 자산 | 라이선스 위험 없음, 고유한 톤(W1.3) |
| 2026-12-21 | 플레이북 Full 적용, 문서는 압축형 | Custom | 사용자가 계획·프로세스 수립을 명시적으로 요청 |
| 2026-12-21 | 한국어 UI 우선, 문자열은 데이터로 분리 | 영어 우선 | 시연 대상이 한국어 사용자 |
| 2026-12-21 | 병렬 작업: 모델·순수 로직/콘텐츠·오디오를 서브에이전트 3개에 폴더 단위로 분리, 리드가 엔진·세계·게임 결합·UI | 혼자 순차 작업 | 무인 시간 안에 범위를 끝내기 위해; 폴더 경계로 충돌 방지 |
| 2026-12-21 | 브라우저 검증은 `vite preview`(빌드본)로 | dev 서버 | dev 서버는 다른 작업자의 파일 수정마다 HMR 새로고침이 일어나 테스트가 중간에 끊김 |

## Lessons
- 2026-12-21 setup: claude CLI가 PATH에 없음(VSCode 확장) → `~/.vscode/extensions/anthropic.claude-code-*/resources/native-binary` 를 PATH에 추가하면 agent_toolkit 설치기가 동작.
- 2026-12-21 build: 환경광(PMREM)을 고정 세기로 두면 밤이 낮처럼 밝아진다 → 낮 비율로 세기 조절.
- 2026-12-21 build: `npm run check`의 vitest가 5번 중 2번 "Cannot read properties of undefined (reading 'config')"로 전 스위트 로드 실패. 둘 다 소스 수정 직후(dev 서버 HMR·의존성 최적화가 같은 순간에 돎)였고, 수정 없이 재실행하면 매번 통과(`npx vitest run` 3회, `npm run check` 2회 연속 통과). 원인 미확정 — 관찰 계속. 실패한 check는 build를 건너뛰므로 브라우저 검증 전 빌드본이 최신인지 확인할 것.
- 2026-12-21 build: 터치 테스트가 실제 버그 발견 — 오프닝 이야기 화면이 클릭·탭을 받지 않음(#ui pointer-events:none). 키보드로만 넘어가서 데스크톱 테스트로는 안 보였음.
- 2026-12-21 build: 테스트 실패 2건은 게임이 아니라 테스트 쪽 원인(웅크림 상태가 다음 단계로 이어짐, 스폰은 35 m 밖에서만) — 스크린샷과 단독 재현으로 먼저 원인 확인.

## Verification
| R-number | Result (matches / differs) | Evidence link (test, PR) | Review (independent / self-review / human) | Date |
| --- | --- | --- | --- | --- |
| R-01 | matches (fps는 1600×900 기준 56~60, 1080p 미측정) | `node scripts/e2e.mjs` "player moves with W 10.8 m", "fps 57"; `tests/world.test.ts` 9개(지형 높이 = 렌더 높이, 왕성 길 통행 가능); 스크린샷 `shots/scene-*.png`(마을·늪·숲·서리봉·밤) | self-review + independent (게임 결합 코드 리뷰, 9건 수정) | 2026-12-21 |
| R-02 | matches | `scripts/systems.mjs` "enemies detect and chase 32.9→22.6 m", "enemies attack the player", "respawn at campfire with full health"; `tests/combat.test.ts`, `tests/enemies.test.ts` | self-review + independent (게임 결합 코드 리뷰, 9건 수정) | 2026-12-21 |
| R-03 | matches | `tests/progression*`·`tests/perks.test.ts`(특성이 동작 변경), `tests/spells*` — vitest 145 passed | self-review + independent (게임 결합 코드 리뷰, 9건 수정) | 2026-12-21 |
| R-04 | matches | `tests/items.test.ts`, `tests/inventory.test.ts`; `scripts/systems.mjs` "buy an item at the smith 500→426", "sell an item 426→451" | self-review + independent (게임 결합 코드 리뷰, 9건 수정) | 2026-12-21 |
| R-05 | matches | `tests/dialogue.test.ts`(설득 판정), `tests/quests*`(상태 전이); `scripts/flow.mjs` "dialogue opens", "Elda gives the shard quest"; "main quest tracked for the compass" | self-review + independent (게임 결합 코드 리뷰, 9건 수정) | 2026-12-21 |
| R-06 | matches | `scripts/flow.mjs` 16/16: 은신으로 조각1, 모르가·말렉 대화 후 조각, 결계 해제, 성문 통과, 왕 대화, 엔딩 화면. 비전투 해법: 조각1 은신(E2E), 조각2 설득/뇌물/위협·조각3 편지(대화 데이터·`tests/dialogue.test.ts`) | self-review + independent (게임 결합 코드 리뷰, 9건 수정) | 2026-12-21 |
| R-07 | matches | `scripts/systems.mjs` "fire ignites and spreads 389 cells", "rain puts the fire out 389→0", "undead rise at night 2 skeletons"; `tests/fire.test.ts`, `tests/stealth*` | self-review + independent (게임 결합 코드 리뷰, 9건 수정) | 2026-12-21 |
| R-08 | 사람 확인 필요 | 오디오 에이전트: 55개 효과음·8개 분위기 브라우저 재생 오류 없음, 피크 레벨 측정. `audio-test.html`에서 청취 필요 | human (대기) | 2026-12-21 |
| R-10 | matches | `scripts/touch.mjs` 4/4(915×412 터치 에뮬레이션): 터치 버튼 표시, 스틱 이동 8 m, 공격 버튼 휘두르기 | self-review | 2026-12-21 |
| R-09 | matches | `scripts/e2e.mjs` 9/9(오프닝 중 저장 후 이어하기 포함): 타이틀→새 게임→이동→저장→새로고침→이어하기 위치·금화 유지; `scripts/systems.mjs` "settings change graphics quality"; `tests/save*`(손상 데이터 거부) | self-review + independent (게임 결합 코드 리뷰, 9건 수정) | 2026-12-21 |

## Security check
| # | Criterion (pass/fail) | Result | Evidence link | Date |
| --- | --- | --- | --- | --- |
| S1 | No secrets or personal data in the repository, deliverables or logs | pass | `npm run security` → "secret-scan: 111 files clean" | 2026-12-21 |
| S2 | New dependencies exist, are maintained, no known vulnerabilities | pass | `npm audit --audit-level=high --omit=dev` → "found 0 vulnerabilities"; 런타임 의존성 three·@fontsource 2종뿐 | 2026-12-21 |
| S3 | External input validated (저장 데이터 불러오기 검증) | pass | `src/logic/save.ts` parseSave 깊은 검증·예외 없음 + 테스트; 대화·이름 텍스트는 esc() 처리 | 2026-12-21 |
| S4 | Agent permission combinations | pass | `.claude/settings.json` deny(비밀 파일 읽기)·ask(push·배포); 외부 전송 없음 | 2026-12-21 |
| S5 | Way back (git 롤백) | pass | 로컬 git 커밋 단위 | 2026-12-21 |
| S6 | Laws and terms recheck | 사람 확인 | 게임 등급 분류·스토어 약관은 출시 전 사람 확인 (STUDY 법규 표) | 2026-12-21 |

## Done
- R-01, R-02, R-03, R-04, R-05, R-06, R-07, R-09, R-10 (2026-12-21)
- 독립 리뷰(2026-12-21): 대화 종료 키가 주문 시전·메뉴 열기로 새는 문제, 말렉 동료가 불러오기 후 사라짐, 공허왕 약화가 불러오기 때만 적용, 오프닝 중 저장 시 습격 사라짐, 보스 전리품 유실, 동료 말렉이 화상으로 죽음, 대화 중 화염 사망, 편지 의뢰 미완료 — 모두 수정, 브라우저 검증 재통과.
