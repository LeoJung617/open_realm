---
id: 01MAADAZSNE5C087B8576SM15N
title: Open Realm PLAN
---
# Open Realm PLAN

> 사용자 부재 중 "멈추지 말고 끝까지" 지시에 따라 첫 요청 문장으로부터 초안을 작성함. `(inferred)` 표시는 사용자 확인 전.

## 0. Overview
- Purpose: 중세 오픈월드에서 자기 방식대로 성장하는 재미에 몰입해, 돈을 내고서라도 다시 찾게 되는 게임을 만든다.
- Final deliverable: 브라우저에서 바로 실행되는 3D 중세 오픈월드 액션 RPG 「Open Realm: 잿빛 왕관」 시연 빌드 (처음부터 엔딩까지 플레이 가능한 메인 목표 1개 포함). 이후 Steam(데스크톱 래핑)·모바일로 옮길 수 있는 구조. (inferred)
- For whom: 스카이림·디아블로류 육성/탐험을 좋아하는 PC·모바일 게이머. 1차 관객은 시연을 볼 사용자 본인. (inferred)
- Start date: 2026-12-21
- Deadline: 2026-12-21 (사용자가 "몇 시간 뒤" 돌아와 시연) (inferred)
- Must protect: 없음 — 개인정보·결제·서버 없음. 저장은 브라우저 localStorage만. (inferred)
- Security level: standard
- Laws and terms: 실제 출시 시점에 적용 — 게임물 등급분류(한국 게임산업법, Steam/구글플레이는 IARC 자율등급), Steam 배포 약관, 오픈소스 라이선스(three.js MIT). 시연 단계에선 해당 없음. (inferred, human check)
- Operations: one-off (시연 빌드). 출시를 결정하면 ongoing으로 전환.
- Glossary: 조각(Shard) = 메인 목표인 '왕관 조각' 3개 / 공허(Hollow) = 세계를 잠식하는 저주와 그 괴물 / 숙련(Skill) = 쓰는 만큼 오르는 능력치 / 특성(Perk) = 레벨업마다 고르는 플레이 변화 능력
- Cost and benefit check: not wanted (시연 단계, 지출 없음) (inferred)

| Milestone | Target date | What can be seen when done |
| --- | --- | --- |
| M1 세계 슬라이스 | 2026-12-21 | 하늘·지형·숲·물·낮밤이 있는 세계를 캐릭터로 달릴 수 있음 |
| M2 플레이 루프 | 2026-12-21 | 싸우고, 숙련이 오르고, 전리품을 줍고, 마을에서 대화·거래·퀘스트 |
| M3 시연 빌드 | 2026-12-21 | 타이틀→오프닝→조각 3개→최종 보스→엔딩까지 한 번에 플레이 가능 |

## 1. Expectations and difficulties
- Expectations (observable sentences):
  - E1 `npm run dev` 후 브라우저를 열면 10초 안에 타이틀 화면이 뜨고, '새 게임' 후 5분 안에 첫 전투·첫 숙련 상승·첫 전리품이 모두 일어난다. (inferred)
  - E2 RTX 3060 Ti 데스크톱 기준 1080p에서 평균 50fps 이상. (inferred)
  - E3 전투·마법·은신·말솜씨 중 최소 3가지 길이 메인 목표 진행에 실제로 영향을 준다. (inferred)
  - E4 낮/밤·날씨·불이 게임 규칙(적 출현, 은신, 피해)에 영향을 준다. (inferred)
  - E5 저장 후 새로고침해도 이어서 할 수 있다. (inferred)
  - E6 화면·사운드·글이 하나의 어두운 중세 판타지 톤으로 일관된다 (사람 확인).
- Quality needs: 데스크톱 Chrome/Edge 최신, WebGL2. 한국어 UI. 모바일은 터치 조작 '있으면 좋음'. (inferred)
- Current difficulties: 3D 모델·텍스처·음원 자산이 없음 → 모두 코드로 생성해야 함. 시간 몇 시간.

| Risk | Likelihood (H/M/L) | Impact (H/M/L) | Response (avoid / reduce / accept) | Signal that it is happening |
| --- | --- | --- | --- | --- |
| 절차적 자산이 싸구려처럼 보임 | M | H | reduce: 스타일라이즈드 로우폴리 + 조명·안개·포스트프로세싱에 집중 | 스크린샷이 '프로그래머 아트'로 보임 |
| 범위 과다로 엔딩까지 미완성 | H | H | reduce: 메인 루프 must 먼저, 부가 기능은 nice/later | R-06 시작 전 남은 시간 < 1/3 |
| 성능 저하(인스턴스·그림자·그림자) | M | M | reduce: 인스턴싱, 셀 단위 컬링, 그림자 범위 제한, 품질 옵션 | fps < 50 |
| 브라우저 자동화로 WebGL 검증 실패 | L | M | reduce: 시스템 Chrome+GPU 플래그, 로직은 헤드리스 테스트 | 스크린샷이 검게 나옴 |
| 저작권 유사성(기존 게임 모방) | L | H | avoid: 고유 세계관·이름·디자인만 사용 | 고유명사·디자인이 기존 IP와 겹침 |

## 2. Root needs
| N-number | The real reason and need behind the request | Human check |
| --- | --- | --- |
| N-1 | 몰입: 세계가 '살아있다'고 느껴져야 계속 머문다 (분위기 + 시스템 반응) | yes |
| N-2 | 자기 표현: 내 플레이 방식이 곧 내 캐릭터가 되는 성장 (쓰는 대로 자람, 체감되는 변화) | yes |
| N-3 | 방향: 자유 속에서도 '다음에 뭘 할지' 아는 하나의 목표와 끝 | yes |
| N-4 | 지불 의사: 짧은 시간에 재미가 보이고, 공정한 가격 정책으로 신뢰 | yes |

- Will not do: 멀티플레이·서버, 실제 결제 연동, 상점 UI(수익화는 설계 문서로만), 실사 그래픽, 외부 유료 자산, 기존 게임의 이름·캐릭터·디자인 재현.

## 3. Study conclusions
| N-number | Method found | Evidence grade | Adopt / adapt / build new | Basis (STUDY.md link) |
| --- | --- | --- | --- | --- |
| N-1 | 스타일라이즈드 로우폴리 + 대기 효과(안개·톤매핑·블룸), 시스템 상호작용(불·날씨·낮밤) | B | adapt | [STUDY N-1](STUDY.md#n-1) |
| N-2 | 사용 기반 숙련 성장 + 레벨업 특성 선택 + 등급 전리품(접사) | B | adapt | [STUDY N-2](STUDY.md#n-2) |
| N-3 | 단일 메인 목표(조각 3개, 순서 자유) + 나침반 마커 + 일지 | B | adapt | [STUDY N-3](STUDY.md#n-3) |
| N-4 | 프리미엄 판매 + 꾸미기 DLC, 힘 판매 없음; 첫 5분 훅 | B | adopt | [STUDY N-4](STUDY.md#n-4) |

## 4. Items and schedule
| R-number | What | Basis (N-number) | Completion criteria (pass/fail) | Priority | Target date | Added/changed date |
| --- | --- | --- | --- | --- | --- | --- |
| R-01 | 세계 슬라이스: 지형·하늘·낮밤·숲·풀·물·포스트FX + 3인칭 캐릭터 이동·카메라 | N-1 | 스크린샷에 지형/나무/물/하늘이 보임; 캐릭터가 WASD로 이동하고 지형 높이를 따름(테스트); 1080p 평균 ≥50fps(측정) | must | 2026-12-21 | |
| R-02 | 전투 코어: 근접 공격·회피·막기, 적 AI(늑대·도적·해골), 체력/기력, 사망·부활, 타격 피드백 | N-2, N-1 | 적이 감지→추격→공격; 플레이어 공격으로 적 사망(테스트: 피해 계산); 사망 시 부활 | must | 2026-12-21 | |
| R-03 | 성장: 사용 기반 숙련 7종, 레벨업, 특성, 마법(화염·냉기·번개·치유), 활 | N-2 | 숙련 사용 시 경험 증가·레벨업(테스트); 특성 선택이 실제 동작을 바꿈(테스트 2개 이상) | must | 2026-12-21 | |
| R-04 | 전리품·인벤토리·장비·상인 경제 | N-2, N-4 | 등급/접사 생성(테스트); 장착 시 능력치 반영(테스트); 사고 팔기 가능 | must | 2026-12-21 | |
| R-05 | 마을·NPC·대화(말솜씨 판정)·퀘스트·일지·나침반·지도 | N-3, N-1 | 대화 선택지의 설득 판정(테스트); 퀘스트 상태 전이(테스트); 나침반이 목표를 가리킴 | must | 2026-12-21 | |
| R-06 | 메인 목표: 조각 3개(보스 3, 비전투 해법 포함) → 왕성 최종 보스 → 엔딩 | N-3, N-2 | 조각 3개 획득 시 왕성 개방(테스트); 각 조각에 전투 외 해법 1개 이상; 엔딩 화면 도달(E2E 치트 경로) | must | 2026-12-21 | |
| R-07 | 살아있는 시스템: 불 번짐·비(불 끔)·밤의 언데드·은신 감지 | N-1 | 비가 오면 불이 꺼짐(테스트); 밤·웅크림이 감지 거리 감소(테스트); 밤에 언데드 출현 | must | 2026-12-21 | |
| R-08 | 오디오: 절차적 배경음·음악·효과음 | N-1 | 낮/밤 다른 환경음, 공격·피격·마법 효과음, 음악 재생 (사람 확인) | must | 2026-12-21 | |
| R-09 | 타이틀·오프닝(첫 5분)·저장/불러오기·설정·HUD 다듬기 | N-4, N-3 | 저장→새로고침→이어하기 동작(E2E); 설정에서 품질·음량 변경 | must | 2026-12-21 | |
| R-10 | 모바일 터치 조작 | N-4 | 터치 기기 에뮬레이션에서 이동·공격 가능 | nice to have | 2026-12-21 | |
| R-11 | 수익화·출시 설계서(Steam 래핑, 가격, DLC) | N-4 | 문서 존재 | nice to have | 2026-12-21 | |
| R-12 | 웹 배포(공개 URL) | N-4 | 사용자 승인 후 | later | - | |
| R-13 | 비주얼 고도화: 매끈한 형태 + 절차적 재질(공유 표면 셰이더) + 시네마틱 조명 — 캐릭터·몬스터·자연·건물·지형·물·하늘·후처리 | N-1 | (1) 공유 표면 셰이더가 모든 모델 재질에 적용(갤러리 샘플판 스크린샷) (2) 캐릭터 얼굴(눈·눈썹·코·입)·머리카락·천/가죽/금속 질감이 보임(face·chars 스크린샷) (3) 늑대 털·트롤 피부 표현(wolf·creatures 스크린샷) (4) 나무 잎 덩어리·바위 이끼·건물 석재/목재/지붕 질감(nature·house·castle 스크린샷) (5) 지형 질감(풀/흙/바위/눈)·대기 원근·구름(게임 스크린샷) (6) 1080p 상옵 평균 ≥50fps(perf.mjs 측정) (7) `npm run check`·e2e·flow·systems·touch 통과 (8) 전체 인상은 사람 확인 | must | 2026-12-21 | 2026-12-21 |

- Schedule buffer: 마지막 1시간은 통합 테스트·버그 수정·문서로 비워둠.
- Release: 로컬 파일로 인계(`npm run dev` 또는 `npm run build` 후 `npm run preview`). 비공개 아티팩트 게시는 선택. 공개 배포(R-12)는 사용자 승인 후. 되돌리기: git 커밋 단위 롤백. 출시 직후 확인: 타이틀→새 게임→이동→저장 E2E.

## 5. Links
- [STUDY.md](STUDY.md) · [DESIGN.md](DESIGN.md) · [PROGRESS.md](PROGRESS.md)
- Repository: 로컬 git (원격 없음)
- Related folders: `src/`, `tests/`, `scripts/`
