---
id: 01MAADAZSQQ0R9X6TA9FP49G4F
title: Open Realm STUDY
---
# Open Realm STUDY

> 연구 시간: 사용자 부재로 30분 이내로 제한(사용자 지시 "멈추지 말고"를 근거로 agent가 결정). 원문을 열지 못한 것은 C.

## Study by N-number

### N-1
몰입되는 살아있는 세계 (분위기 + 시스템 반응)
- Proven method: three.js 공식 후처리 파이프라인(EffectComposer → RenderPass → UnrealBloomPass → OutputPass) — 공식 매뉴얼에 표준 구성으로 기술됨 [1][2]. grade B
- Proven method: 스타일라이즈드 로우폴리 + 안개/대기 원근감은 자산이 적은 소규모 팀이 쓰는 일반적인 미술 방향(인디 사례 다수). 원문 미확인 → grade C
- Proven method: 시스템 간 상호작용(불이 풀에 번지고 비가 끔)은 '시스템 주도 게임플레이'로 알려진 설계 방식. 이번 연구에서 원문 미확인 → grade C
- Fits our situation: 외부 3D 자산 없이 코드로 지형·나무·건물을 만들어야 하므로 로우폴리가 맞음. 블룸+인스턴싱 버그 보고(2020)가 있으나 재현 불확실 [3].
- Conclusion: adapt — three.js 표준 후처리 + 절차적 로우폴리, 시스템 규칙(불/비/낮밤/은신)은 데이터 기반으로 단순하게.
- Counter-evidence: 로우폴리가 "싸 보인다"는 인식 위험 → 조명·색 보정 품질로 상쇄 필요.

### N-2
쓰는 대로 자라는 성장
- Proven method: 사용 기반 숙련 — 숙련은 사용할수록 오르고, 캐릭터 경험치는 숙련 상승에서만 나옴(숙련 레벨만큼 캐릭터 XP). 레벨업 시 특성(Perk) 포인트 [4]. grade B (공개 위키, 운영 사례)
- Proven method: 등급(일반/마법/희귀/전설) 전리품 + 무작위 접사는 액션 RPG 장르의 표준 보상 구조. 이번 연구에서 원문 미확인 → grade C
- Fits our situation: 두 구조를 결합하면 '내 플레이 방식 = 내 캐릭터'(W2.1) + '전리품 도파민'을 동시에 얻음.
- Conclusion: adapt — 숙련 7종(검술·궁술·파괴마법·회복마법·은신·말솜씨·체력단련), 숙련 상승분 → 캐릭터 XP, 레벨업마다 특성 1개 + 체력/마나/기력 선택. 특성은 수치보다 동작을 바꾸는 것 위주(W2.2).
- Counter-evidence: 사용 기반 성장은 '반복 노가다'(점프 반복 등) 남용 위험 → 전투 중/의미 있는 행동에서만 경험 지급.

### N-3
하나의 목표와 다음 할 일
- Proven method: 열린 순서의 다중 목표(조각 N개 수집 후 최종 지역 개방)는 오픈월드에서 흔한 구조. 원문 미확인 → grade C
- Proven method: 나침반 마커 + 일지는 대형 오픈월드 RPG의 표준 길안내 UI [4 관련 위키 문서군]. grade C
- Conclusion: adapt — 조각 3개(순서 자유) → 왕성 개방 → 최종 보스. 나침반에 현재 추적 목표 표시.
- Counter-evidence: 마커가 탐험의 재미를 줄인다는 비판 → 마커는 지역 단위로만, 세부는 탐험.

### N-4
지불 의사와 첫 5분
- Proven method: Steam은 구매 14일 이내·플레이 2시간 미만이면 환불 [5]. → 첫 2시간 안에 핵심 재미가 보여야 판매가 유지됨. grade B (공식 문서)
- Fits our situation: "첫 5분 훅"(W3.2)과 정확히 맞음. 오프닝을 튜토리얼 대신 즉시 전투·성장 체험으로.
- Conclusion: adopt — 프리미엄 판매(가격 책정은 출시 시 결정) + 꾸미기 DLC, 힘 판매 없음(W3.3). 수익화는 설계서(R-11)로만.
- Counter-evidence: 모바일은 부분 유료화가 주류 → 모바일판은 '무료 체험 + 전체판 해금' 1회 구매가 원칙에 맞음.

Evidence grade: A verified / B precedent exists / C weak evidence

## Laws (only when listed in PLAN.md section 0)
| Law or terms | Obligations that affect the design (retention, consent, notice, labeling) | Effective date, latest amendment, upcoming amendments | Official text link | Date checked |
| --- | --- | --- | --- | --- |
| 게임산업진흥에 관한 법률(등급분류) | 국내 유통 시 등급분류 필요 (Steam/구글플레이는 자율등급 체계) | 원문 미확인 — 출시 전 human check | 미확인 | 2026-12-21 |
| three.js 라이선스 | MIT — 저작권 고지 포함 | 확인함(package) | node_modules/three/LICENSE | 2026-12-21 |

## Sources
1. https://threejs.org/manual/en/post-processing — EffectComposer, RenderPass, OutputPass 표준 구성
2. https://threejs.org/docs/pages/UnrealBloomPass — UnrealBloomPass(resolution, strength, radius, threshold)
3. https://discourse.threejs.org/t/there-is-a-bug-with-effect-composer-unrealbloom-and-instancedmesh/20194 — 2020 버그 보고(미확정)
4. https://en.uesp.net/wiki/Skyrim:Leveling — 사용 기반 숙련 성장, 캐릭터 XP는 숙련 상승에서만
5. https://store.steampowered.com/steam_refunds/ — 14일·2시간 환불 규정
