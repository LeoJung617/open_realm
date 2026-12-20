---
id: 01MAADAZSS6TD84GHHF0G4ZW18
title: Open Realm PROGRESS
---
# Open Realm PROGRESS

## Current status
- 완료: 1-3-9 원칙, playbook setup·define·study·design 문서, 스택 결정, 도구 설치.
- 다음: R-01 세계 슬라이스부터 차례로 빌드.
- 주의: 사용자 부재 — 모든 (inferred) 항목은 사용자 복귀 후 확인 필요. 장시간 무인 실행 종료 조건: M3 시연 빌드 완료 또는 사용자 복귀.
- 일정: 2026-12-21 진행 중.

## Item progress
| R-number | Target date | Status | Progress | Delay | PR |
| --- | --- | --- | --- | --- | --- |
| R-01 | 2026-12-21 | waiting | 0/4 | | |
| R-02 | 2026-12-21 | waiting | 0/3 | | |
| R-03 | 2026-12-21 | waiting | 0/3 | | |
| R-04 | 2026-12-21 | waiting | 0/3 | | |
| R-05 | 2026-12-21 | waiting | 0/3 | | |
| R-06 | 2026-12-21 | waiting | 0/3 | | |
| R-07 | 2026-12-21 | waiting | 0/3 | | |
| R-08 | 2026-12-21 | waiting | 0/2 | | |
| R-09 | 2026-12-21 | waiting | 0/3 | | |
| R-10 | 2026-12-21 | waiting | 0/1 | | |
| R-11 | 2026-12-21 | waiting | 0/1 | | |

## Tasks
### R-01
- [ ] T-01 렌더러·루프·입력·후처리 (12-21)
- [ ] T-02 지형 높이 함수 + 지역 레이아웃 + 지형 메시·물·하늘·낮밤 (12-21)
- [ ] T-03 식생·구조물 (12-21)
- [ ] T-04 플레이어 모델·이동·카메라, fps 측정 (12-21)
### R-02
- [ ] T-05 전투 판정·피해 계산 (12-21)
- [ ] T-06 적 모델·AI (12-21)
- [ ] T-07 사망·부활·타격 피드백 (12-21)
### R-03
- [ ] T-08 숙련·레벨·특성 로직 (12-21)
- [ ] T-09 마법·활 (12-21)
- [ ] T-10 숙련/레벨업 UI (12-21)
### R-04
- [ ] T-11 아이템 생성 (12-21)
- [ ] T-12 인벤토리·장비 UI (12-21)
- [ ] T-13 상인 (12-21)
### R-05
- [ ] T-14 마을·NPC (12-21)
- [ ] T-15 대화·판정 (12-21)
- [ ] T-16 퀘스트·일지·나침반·지도 (12-21)
### R-06
- [ ] T-17 조각 3 지역·보스 (12-21)
- [ ] T-18 비전투 해법 (12-21)
- [ ] T-19 왕성·최종 보스·엔딩 (12-21)
### R-07
- [ ] T-20 불 번짐 (12-21)
- [ ] T-21 날씨 (12-21)
- [ ] T-22 밤 생물·은신 (12-21)
### R-08
- [ ] T-23 오디오 엔진·환경음·음악 (12-21)
- [ ] T-24 효과음 연결 (12-21)
### R-09
- [ ] T-25 타이틀·오프닝 (12-21)
- [ ] T-26 저장/불러오기 (12-21)
- [ ] T-27 설정 (12-21)
### R-10
- [ ] T-28 터치 조작 (12-21)
### R-11
- [ ] T-29 수익화·출시 설계서 (12-21)

## Next / blocked
- 사용자 확인 대기: 1-3-9 원칙, PLAN 0~2의 (inferred) 항목.

## Decisions
| Date | Decision | Options not taken | Reason |
| --- | --- | --- | --- |
| 2026-12-21 | 브라우저 3D(three.js + TypeScript + Vite) | Godot(설치돼 있음), 2D 픽셀(Pixelcore) | 시연이 가장 쉽고(URL/로컬), 헤드리스 테스트·브라우저 자동화로 AI가 검증 가능, 이후 Electron/Tauri로 Steam 래핑 가능. 3D가 '스카이림/디아블로' 몰입 기대에 더 가까움 |
| 2026-12-21 | 모든 자산을 코드로 생성 (로우폴리 + 절차 오디오) | 외부 무료 자산 | 라이선스 위험 없음, 고유한 톤(W1.3) |
| 2026-12-21 | 플레이북 Full 적용, 문서는 압축형 | Custom | 사용자가 계획·프로세스 수립을 명시적으로 요청 |
| 2026-12-21 | 한국어 UI 우선, 문자열은 데이터로 분리 | 영어 우선 | 시연 대상이 한국어 사용자 |

## Lessons
- 2026-12-21 setup: claude CLI가 PATH에 없음(VSCode 확장) → `~/.vscode/extensions/anthropic.claude-code-*/resources/native-binary` 를 PATH에 추가하면 agent_toolkit 설치기가 동작.

## Verification
| R-number | Result (matches / differs) | Evidence link (test, PR) | Review (independent / self-review / human) | Date |
| --- | --- | --- | --- | --- |

## Security check
| # | Criterion (pass/fail) | Result | Evidence link | Date |
| --- | --- | --- | --- | --- |
| S1 | No secrets or personal data in the repository, deliverables or logs | | | |
| S2 | New dependencies exist, are maintained, no known vulnerabilities | | | |
| S3 | External input validated (저장 데이터 불러오기 검증) | | | |
| S4 | Agent permission combinations | | | |
| S5 | Way back (git 롤백) | | | |
| S6 | Laws and terms recheck | | | |

## Done
-
